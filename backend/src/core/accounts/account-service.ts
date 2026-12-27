import {
  recordSecurityEvent,
} from "./security-events.js";

import * as bcrypt from "bcrypt";

import {
  readAccountConfig,
  type AccountConfig,
} from "./account-config.js";

import {
  AccountError,
  consumeToken,
  countUsers,
  createAccount,
  findAccountByEmail,
  findAccountByIdentity,
  getAccount,
  getTokenRecord,
  inTransaction,
  issueToken,
  linkIdentity,
  unlinkIdentities,
  listInvitations,
  markTokenUsed,
  normaliseEmail,
  passwordHashOf,
  peekToken,
  pendingInvitationFor,
  recordLogin,
  revokeUserSessions,
  updateProfile,
  cancelToken,
  type Account,
  type IdentityProvider,
  type OneTimeToken,
  type Role,
} from "./account-store.js";

import {
  INITIAL_WORKSPACE,
  newWorkspace,
  type WorkspaceId,
} from "../workspaces/workspace.js";

import {
  deliveryModeOf,
  invitationMail,
  passwordResetMail,
  sendMail,
  testMail,
  verificationMail,
  type DeliveryMode,
} from "./mailer.js";

const BCRYPT_ROUNDS = 10;
const DAY = 86_400_000;
const VERIFY_TTL = 7 * DAY;
const INVITE_TTL = 7 * DAY;
const RESET_TTL = 60 * 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Compared against when the account does not exist, so a failed login takes the same time.
const DUMMY_HASH = bcrypt.hashSync("qualnexa-timing-equaliser", BCRYPT_ROUNDS);

interface Place { workspace: WorkspaceId; role: Role; owner?: boolean | undefined }

export interface OAuthProfile {
  provider: IdentityProvider;
  subject: string;
  email: string;
  emailVerified: boolean;
  name?: string | undefined;
}

export interface InvitationView {
  id: string;
  email: string;
  role: Role;
  /** To share the space of whoever invites; otherwise, to have one of their own. */
  shares: boolean;
  invitedBy?: string | undefined;
  createdAt: string;
  expiresAt: string;
}

/** `link` lets anyone join as that person: it is shown once to who invites, never stored. */
export interface SentInvitation {
  invitation: InvitationView;
  link: string;
  delivery: DeliveryMode | "failed";
  problem?: string | undefined;
}

function validEmail(raw: unknown): string {
  const email = typeof raw === "string" ? normaliseEmail(raw) : "";
  if (!EMAIL.test(email) || email.length > 254) throw new AccountError(400, "invalid_email", "Enter a valid email address.");
  return email;
}

function validName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length < 1 || name.length > 100) throw new AccountError(400, "invalid_name", "Name is required (1-100 characters).");
  return name;
}

function validPassword(raw: unknown): string {
  if (typeof raw !== "string" || raw.length < 10 || raw.length > 200) {
    throw new AccountError(400, "weak_password", "Password must have between 10 and 200 characters.");
  }
  return raw;
}

/** Where the account of whoever accepts it goes. */
function placeOf(invitation: OneTimeToken): Place {
  return invitation.shares && invitation.workspace
    ? { workspace: invitation.workspace, role: invitation.role ?? "MEMBER" }
    : { workspace: newWorkspace(), role: "ADMIN" };
}

function domainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1);
}

/**
 * Accounts: sign-up rules, password and OAuth sign-in, email verification,
 * invitations and password reset. Configuration is read on every call so
 * changes made in Settings apply at once.
 */
export class AccountService {
  constructor(
    private readonly configOf: () => AccountConfig | Promise<AccountConfig> = () => readAccountConfig(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async config(): Promise<AccountConfig> {
    return this.configOf();
  }

  private link(config: AccountConfig, page: "verify" | "invite" | "reset", token: string): string {
    return `${config.frontendUrl}/#/auth/${page}?token=${encodeURIComponent(token)}`;
  }

  /**
   * Who may create an account (call inside the creating transaction):
   * nobody yet (and allowed by QUALNEXA_ADMIN_EMAILS) → owner of the
   * installation; a pending invitation → the space it says; allowed domain or
   * open sign-up → a space of its own.
   */
  private async decide(email: string, config: AccountConfig): Promise<{ place: Place; invitation?: OneTimeToken | undefined; byOpenSignup?: boolean }> {
    const invitation = await pendingInvitationFor(email);
    if (invitation) return { place: placeOf(invitation), invitation };

    if (await countUsers() === 0) {
      if (config.adminEmails.length === 0 || config.adminEmails.includes(email)) return { place: { workspace: INITIAL_WORKSPACE, role: "ADMIN", owner: true } };
      throw new AccountError(403, "not_invited", "This instance is reserved for its configured administrators.");
    }

    if (config.allowedDomains.includes(domainOf(email))) return { place: { workspace: newWorkspace(), role: "ADMIN" } };
    if (config.openSignup) return { place: { workspace: newWorkspace(), role: "ADMIN" }, byOpenSignup: true };
    throw new AccountError(403, "not_invited", "You need an invitation to create an account here.");
  }

  /** Whether the next account created will be the first one (shown on the sign-up screen). */
  async isFirstAccount(): Promise<boolean> {
    return await countUsers() === 0;
  }

  async register(input: { name?: unknown; email?: unknown; password?: unknown }): Promise<{ account: Account; delivery: DeliveryMode }> {
    const name = validName(input.name);
    const email = validEmail(input.email);
    const password = validPassword(input.password);
    const config = await this.config();
    if (deliveryModeOf(config) === "unavailable") {
      throw new AccountError(503, "mail_unavailable", "Email delivery is not configured: an administrator must set it up in Settings → Email.");
    }
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const account = await inTransaction(async () => {
      const existing = await findAccountByEmail(email);

      if (existing) {
        // An abandoned sign-up can be restarted; a real account cannot be taken over.
        if (existing.verified || existing.providers.length > 0) throw new AccountError(409, "exists", "An account with this email already exists. Sign in instead.");
        return updateProfile(existing.id, { name, passwordHash });
      }

      const decision = await this.decide(email, config);
      if (decision.byOpenSignup && (config.google || config.github)) throw new AccountError(403, "use_provider", "Create your account with Google or GitHub.");
      const created = await createAccount({ email, name, ...decision.place, passwordHash, verified: false });
      await recordSecurityEvent({ kind: "ACCOUNT_CREATED", detail: "password", workspace: created.workspace, userId: created.id });
      if (decision.invitation) await markTokenUsed(decision.invitation.id);
      return created;
    });

    const { token } = await issueToken({ kind: "VERIFY", email, userId: account.id, ttlMs: VERIFY_TTL });
    const delivery = await sendMail(verificationMail(email, name, this.link(config, "verify", token)), config, this.fetchImpl);
    return { account, delivery };
  }

  async login(rawEmail: unknown, rawPassword: unknown): Promise<Account> {
    const email = typeof rawEmail === "string" ? normaliseEmail(rawEmail) : "";
    const password = typeof rawPassword === "string" ? rawPassword : "";
    const account = email ? await findAccountByEmail(email) : undefined;
    const hash = account ? await passwordHashOf(account.id) : undefined;
    const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);

    if (!account || !hash || !matches) throw new AccountError(401, "invalid_credentials", "Invalid email or password.");
    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled. Ask an administrator.");
    if (!account.verified) throw new AccountError(403, "unverified", "Verify your email before signing in.");

    await recordLogin(account.id);
    return account;
  }

  async verifyEmail(token: unknown): Promise<Account> {
    const account = await inTransaction(async () => {
      const record = typeof token === "string" ? await consumeToken("VERIFY", token) : undefined;
      if (!record?.userId) throw new AccountError(400, "invalid_token", "This activation link is invalid or has expired. Request a new one.");
      return updateProfile(record.userId, { verified: true });
    });

    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled.");
    await recordLogin(account.id);
    return account;
  }

  /** Same answer whether or not the account exists. */
  async resendVerification(rawEmail: unknown): Promise<DeliveryMode | undefined> {
    const email = typeof rawEmail === "string" ? normaliseEmail(rawEmail) : "";
    const account = email ? await findAccountByEmail(email) : undefined;
    if (!account || account.verified || !account.hasPassword) return undefined;
    const config = await this.config();
    const { token } = await issueToken({ kind: "VERIFY", email, userId: account.id, ttlMs: VERIFY_TTL });
    return sendMail(verificationMail(email, account.name, this.link(config, "verify", token)), config, this.fetchImpl);
  }

  /** Same answer whether or not the account exists; delivery errors are only logged by the caller. */
  async requestPasswordReset(rawEmail: unknown): Promise<DeliveryMode | undefined> {
    const email = typeof rawEmail === "string" ? normaliseEmail(rawEmail) : "";
    const account = email ? await findAccountByEmail(email) : undefined;
    if (!account || account.status !== "ACTIVE" || !account.hasPassword) return undefined;
    const config = await this.config();
    const { token } = await issueToken({ kind: "RESET", email, userId: account.id, ttlMs: RESET_TTL });
    return sendMail(passwordResetMail(email, this.link(config, "reset", token)), config, this.fetchImpl);
  }

  async resetPassword(token: unknown, rawPassword: unknown): Promise<Account> {
    const password = validPassword(rawPassword);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const account = await inTransaction(async () => {
      const record = typeof token === "string" ? await consumeToken("RESET", token) : undefined;
      if (!record?.userId) throw new AccountError(400, "invalid_token", "This reset link is invalid or has expired. Request a new one.");
      const updated = await updateProfile(record.userId, { passwordHash, verified: true });
      await revokeUserSessions(updated.id);
      return updated;
    });

    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled.");
    await recordLogin(account.id);
    return account;
  }

  async invitation(token: unknown): Promise<InvitationView> {
    const record = typeof token === "string" ? await peekToken("INVITE", token) : undefined;
    if (!record) throw new AccountError(404, "invalid_invitation", "This invitation is not valid anymore. Ask for a new one.");
    return this.viewOf(record);
  }

  async acceptInvitation(token: unknown, rawName: unknown, rawPassword: unknown): Promise<Account> {
    const name = validName(rawName);
    const password = validPassword(rawPassword);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const account = await inTransaction(async () => {
      const record = typeof token === "string" ? await consumeToken("INVITE", token) : undefined;
      if (!record) throw new AccountError(404, "invalid_invitation", "This invitation is not valid anymore. Ask for a new one.");
      if (await findAccountByEmail(record.email)) throw new AccountError(409, "exists", "An account with this email already exists. Sign in instead.");
      const created = await createAccount({ email: record.email, name, ...placeOf(record), passwordHash, verified: true });
      await recordSecurityEvent({ kind: "ACCOUNT_CREATED", detail: "password, invited", workspace: created.workspace, userId: created.id });
      return created;
    });

    await recordLogin(account.id);
    return account;
  }

  /**
   * Sign-in with Google or GitHub. Only a verified email is accepted. An
   * identity seen before signs in its account; otherwise a new one is created
   * if the sign-up rules, or the invitation whose link was opened, allow it.
   * An account in use with the same email is never joined by itself: its owner
   * connects the provider from inside. One that was never activated has no
   * owner yet, so it goes to who proves the email, without its password.
   */
  async signInWithProvider(profile: OAuthProfile, invitationToken?: string): Promise<Account> {
    if (!profile.emailVerified || !EMAIL.test(profile.email)) {
      throw new AccountError(403, "oauth_email", "Your account at the provider has no verified email.");
    }

    const email = normaliseEmail(profile.email);
    const config = await this.config();

    const account = await inTransaction(async () => {
      const known = await findAccountByIdentity(profile.provider, profile.subject);
      if (known) return known;

      const sameEmail = await findAccountByEmail(email);
      if (sameEmail?.verified) throw new AccountError(409, "oauth_link", "There is already an account with this email. Sign in to it and connect the provider in Settings → Profile.");
      if (sameEmail) {
        await linkIdentity(sameEmail.id, profile.provider, profile.subject, email);
        return updateProfile(sameEmail.id, { passwordHash: null, verified: true });
      }

      const invited = invitationToken ? await consumeToken("INVITE", invitationToken) : undefined;
      if (invitationToken && !invited) throw new AccountError(404, "invalid_invitation", "This invitation is not valid anymore. Ask for a new one.");
      const decision = invited ? { place: placeOf(invited), invitation: undefined } : await this.decide(email, config);
      const created = await createAccount({ email, name: profile.name?.trim() || email.split("@")[0] || email, ...decision.place, verified: true });
      await linkIdentity(created.id, profile.provider, profile.subject, email);
      await recordSecurityEvent({ kind: "ACCOUNT_CREATED", detail: `${profile.provider}${invited || decision.invitation ? ", invited" : ""}`, workspace: created.workspace, userId: created.id });
      if (decision.invitation) await markTokenUsed(decision.invitation.id);
      return await getAccount(created.id) as Account;
    });

    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled. Ask an administrator.");
    await recordLogin(account.id);
    return account;
  }

  /** Someone signed in adds another way to enter the same account. Its email at the provider can be another one. */
  async connectProvider(userId: string, profile: OAuthProfile): Promise<Account> {
    return inTransaction(async () => {
      const account = await getAccount(userId);
      if (!account) throw new AccountError(404, "not_found", "Account not found.");
      const known = await findAccountByIdentity(profile.provider, profile.subject);
      if (known && known.id !== userId) throw new AccountError(409, "oauth_taken", "That account of the provider already belongs to someone else here.");
      if (!known && account.providers.includes(profile.provider)) throw new AccountError(409, "oauth_other", "Another account of that provider is connected. Disconnect it first.");
      if (!known) await linkIdentity(userId, profile.provider, profile.subject, profile.email);
      return await getAccount(userId) as Account;
    });
  }

  /** Never the last way to enter. */
  async disconnectProvider(userId: string, provider: IdentityProvider): Promise<Account> {
    return inTransaction(async () => {
      const account = await getAccount(userId);
      if (!account?.providers.includes(provider)) throw new AccountError(404, "not_found", "That provider is not connected.");
      if (!account.hasPassword && account.providers.length === 1) throw new AccountError(409, "last_method", "It is your only way to sign in. Set a password or connect another provider first.");
      await unlinkIdentities(userId, provider);
      return await getAccount(userId) as Account;
    });
  }

  // ------------------------------------------------------------ invitations (ADMIN)

  private async viewOf(record: OneTimeToken): Promise<InvitationView> {
    return {
      id: record.id,
      email: record.email,
      role: record.role ?? "MEMBER",
      shares: record.shares,
      invitedBy: record.invitedBy ? (await getAccount(record.invitedBy))?.name : undefined,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
    };
  }

  async listInvitations(workspace: WorkspaceId): Promise<InvitationView[]> {
    return Promise.all((await listInvitations(workspace)).map((record) => this.viewOf(record)));
  }

  async invite(admin: Account, rawEmail: unknown, rawRole: unknown, rawShares: unknown): Promise<SentInvitation> {
    const email = validEmail(rawEmail);
    // Who else can have an account is a decision of the owner; the others invite to their own space.
    const shares = rawShares === true || !admin.owner;
    const role: Role = !shares || rawRole === "ADMIN" ? "ADMIN" : "MEMBER";
    if (await findAccountByEmail(email)) throw new AccountError(409, "exists", "This person already has an account.");
    return this.sendInvitation(admin, email, role, shares);
  }

  async resendInvitation(admin: Account, id: string): Promise<SentInvitation> {
    const record = await getTokenRecord(id);
    if (!record || record.kind !== "INVITE" || record.workspace !== admin.workspace || record.usedAt || record.cancelledAt) throw new AccountError(404, "invalid_invitation", "Invitation not found.");
    return this.sendInvitation(admin, record.email, record.role ?? "MEMBER", record.shares);
  }

  private async sendInvitation(admin: Account, email: string, role: Role, shares: boolean): Promise<SentInvitation> {
    const config = await this.config();
    const { token, record } = await issueToken({ kind: "INVITE", email, role, invitedBy: admin.id, workspace: admin.workspace, shares, ttlMs: INVITE_TTL });

    const link = this.link(config, "invite", token);
    const invitation = await this.viewOf(record);

    try {
      return { invitation, link, delivery: await sendMail(invitationMail(email, admin.name, shares ? role : undefined, link), config, this.fetchImpl) };
    } catch (error) {
      // The invitation stays: whoever invites can send the link another way.
      return { invitation, link, delivery: "failed", problem: error instanceof AccountError ? error.message : "The email service did not answer." };
    }
  }

  async cancelInvitation(workspace: WorkspaceId, id: string): Promise<void> {
    const record = await getTokenRecord(id);
    if (!record || record.kind !== "INVITE" || record.workspace !== workspace) throw new AccountError(404, "invalid_invitation", "Invitation not found.");
    await cancelToken(id);
  }

  // ------------------------------------------------------------ own profile

  async changePassword(userId: string, current: unknown, next: unknown, keepSession?: string): Promise<{ closedSessions: number }> {
    const password = validPassword(next);
    const existing = await passwordHashOf(userId);

    if (existing && !(typeof current === "string" && await bcrypt.compare(current, existing))) {
      throw new AccountError(400, "wrong_password", "The current password is not correct.");
    }

    await updateProfile(userId, { passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS) });
    return { closedSessions: await revokeUserSessions(userId, keepSession) };
  }

  rename(userId: string, rawName: unknown): Promise<Account> {
    return updateProfile(userId, { name: validName(rawName) });
  }

  async sendTestMail(to: string): Promise<DeliveryMode> {
    const config = await this.config();
    return sendMail(testMail(to, config.frontendUrl), config, this.fetchImpl);
  }
}
