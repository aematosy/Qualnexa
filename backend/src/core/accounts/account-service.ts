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
  invitedBy?: string | undefined;
  createdAt: string;
  expiresAt: string;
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
    private readonly configOf: () => AccountConfig = () => readAccountConfig(),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  config(): AccountConfig {
    return this.configOf();
  }

  private link(config: AccountConfig, page: "verify" | "invite" | "reset", token: string): string {
    return `${config.frontendUrl}/#/auth/${page}?token=${encodeURIComponent(token)}`;
  }

  /**
   * Who may create an account (call inside the creating transaction):
   * a pending invitation → its role; nobody yet (and allowed by
   * QUALNEXA_ADMIN_EMAILS) → ADMIN; allowed domain or open sign-up → MEMBER.
   */
  private decide(email: string, config: AccountConfig): { role: Role; invitation?: OneTimeToken | undefined } {
    const invitation = pendingInvitationFor(email);
    if (invitation) return { role: invitation.role ?? "MEMBER", invitation };

    if (countUsers() === 0) {
      if (config.adminEmails.length === 0 || config.adminEmails.includes(email)) return { role: "ADMIN" };
      throw new AccountError(403, "not_invited", "This instance is reserved for its configured administrators.");
    }

    if (config.openSignup || config.allowedDomains.includes(domainOf(email))) return { role: "MEMBER" };
    throw new AccountError(403, "not_invited", "You need an invitation to join this Qualnexa workspace. Ask an administrator.");
  }

  /** Whether the next account created will be the first one (shown on the sign-up screen). */
  isFirstAccount(): boolean {
    return countUsers() === 0;
  }

  async register(input: { name?: unknown; email?: unknown; password?: unknown }): Promise<{ account: Account; delivery: DeliveryMode }> {
    const name = validName(input.name);
    const email = validEmail(input.email);
    const password = validPassword(input.password);
    const config = this.config();
    if (deliveryModeOf(config) === "unavailable") {
      throw new AccountError(503, "mail_unavailable", "Email delivery is not configured: an administrator must set it up in Settings → Email.");
    }
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const account = inTransaction(() => {
      const existing = findAccountByEmail(email);

      if (existing) {
        // An abandoned sign-up can be restarted; a real account cannot be taken over.
        if (existing.verified || existing.providers.length > 0) throw new AccountError(409, "exists", "An account with this email already exists. Sign in instead.");
        return updateProfile(existing.id, { name, passwordHash });
      }

      const decision = this.decide(email, config);
      const created = createAccount({ email, name, role: decision.role, passwordHash, verified: false });
      if (decision.invitation) markTokenUsed(decision.invitation.id);
      return created;
    });

    const { token } = issueToken({ kind: "VERIFY", email, userId: account.id, ttlMs: VERIFY_TTL });
    const delivery = await sendMail(verificationMail(email, name, this.link(config, "verify", token)), config, this.fetchImpl);
    return { account, delivery };
  }

  async login(rawEmail: unknown, rawPassword: unknown): Promise<Account> {
    const email = typeof rawEmail === "string" ? normaliseEmail(rawEmail) : "";
    const password = typeof rawPassword === "string" ? rawPassword : "";
    const account = email ? findAccountByEmail(email) : undefined;
    const hash = account ? passwordHashOf(account.id) : undefined;
    const matches = await bcrypt.compare(password, hash ?? DUMMY_HASH);

    if (!account || !hash || !matches) throw new AccountError(401, "invalid_credentials", "Invalid email or password.");
    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled. Ask an administrator.");
    if (!account.verified) throw new AccountError(403, "unverified", "Verify your email before signing in.");

    recordLogin(account.id);
    return account;
  }

  verifyEmail(token: unknown): Account {
    const record = typeof token === "string" ? consumeToken("VERIFY", token) : undefined;
    if (!record?.userId) throw new AccountError(400, "invalid_token", "This activation link is invalid or has expired. Request a new one.");
    const account = updateProfile(record.userId, { verified: true });
    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled.");
    recordLogin(account.id);
    return account;
  }

  /** Same answer whether or not the account exists. */
  async resendVerification(rawEmail: unknown): Promise<DeliveryMode | undefined> {
    const email = typeof rawEmail === "string" ? normaliseEmail(rawEmail) : "";
    const account = email ? findAccountByEmail(email) : undefined;
    if (!account || account.verified || !account.hasPassword) return undefined;
    const config = this.config();
    const { token } = issueToken({ kind: "VERIFY", email, userId: account.id, ttlMs: VERIFY_TTL });
    return sendMail(verificationMail(email, account.name, this.link(config, "verify", token)), config, this.fetchImpl);
  }

  /** Same answer whether or not the account exists; delivery errors are only logged by the caller. */
  async requestPasswordReset(rawEmail: unknown): Promise<DeliveryMode | undefined> {
    const email = typeof rawEmail === "string" ? normaliseEmail(rawEmail) : "";
    const account = email ? findAccountByEmail(email) : undefined;
    if (!account || account.status !== "ACTIVE" || !account.hasPassword) return undefined;
    const config = this.config();
    const { token } = issueToken({ kind: "RESET", email, userId: account.id, ttlMs: RESET_TTL });
    return sendMail(passwordResetMail(email, this.link(config, "reset", token)), config, this.fetchImpl);
  }

  async resetPassword(token: unknown, rawPassword: unknown): Promise<Account> {
    const password = validPassword(rawPassword);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const account = inTransaction(() => {
      const record = typeof token === "string" ? consumeToken("RESET", token) : undefined;
      if (!record?.userId) throw new AccountError(400, "invalid_token", "This reset link is invalid or has expired. Request a new one.");
      const updated = updateProfile(record.userId, { passwordHash, verified: true });
      revokeUserSessions(updated.id);
      return updated;
    });

    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled.");
    recordLogin(account.id);
    return account;
  }

  invitation(token: unknown): InvitationView {
    const record = typeof token === "string" ? peekToken("INVITE", token) : undefined;
    if (!record) throw new AccountError(404, "invalid_invitation", "This invitation is not valid anymore. Ask for a new one.");
    return this.viewOf(record);
  }

  async acceptInvitation(token: unknown, rawName: unknown, rawPassword: unknown): Promise<Account> {
    const name = validName(rawName);
    const password = validPassword(rawPassword);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const account = inTransaction(() => {
      const record = typeof token === "string" ? consumeToken("INVITE", token) : undefined;
      if (!record) throw new AccountError(404, "invalid_invitation", "This invitation is not valid anymore. Ask for a new one.");
      if (findAccountByEmail(record.email)) throw new AccountError(409, "exists", "An account with this email already exists. Sign in instead.");
      return createAccount({ email: record.email, name, role: record.role ?? "MEMBER", passwordHash, verified: true });
    });

    recordLogin(account.id);
    return account;
  }

  /**
   * Sign-in with Google or GitHub. Only a verified email is accepted. An
   * identity seen before signs in its account; otherwise an account with the
   * same email is linked (and activated, dropping an unverified password),
   * or a new one is created if the sign-up rules allow it.
   */
  signInWithProvider(profile: OAuthProfile): Account {
    if (!profile.emailVerified || !EMAIL.test(profile.email)) {
      throw new AccountError(403, "oauth_email", "Your account at the provider has no verified email.");
    }

    const email = normaliseEmail(profile.email);
    const config = this.config();

    const account = inTransaction(() => {
      const known = findAccountByIdentity(profile.provider, profile.subject) ?? findAccountByEmail(email);

      if (known) {
        linkIdentity(known.id, profile.provider, profile.subject, email);
        if (!known.verified) return updateProfile(known.id, { passwordHash: null, verified: true });
        return getAccount(known.id) as Account;
      }

      const decision = this.decide(email, config);
      const created = createAccount({ email, name: profile.name?.trim() || email.split("@")[0] || email, role: decision.role, verified: true });
      linkIdentity(created.id, profile.provider, profile.subject, email);
      if (decision.invitation) markTokenUsed(decision.invitation.id);
      return getAccount(created.id) as Account;
    });

    if (account.status !== "ACTIVE") throw new AccountError(403, "disabled", "This account is disabled. Ask an administrator.");
    recordLogin(account.id);
    return account;
  }

  // ------------------------------------------------------------ invitations (ADMIN)

  private viewOf(record: OneTimeToken): InvitationView {
    return {
      id: record.id,
      email: record.email,
      role: record.role ?? "MEMBER",
      invitedBy: record.invitedBy ? getAccount(record.invitedBy)?.name : undefined,
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
    };
  }

  listInvitations(): InvitationView[] {
    return listInvitations().map((record) => this.viewOf(record));
  }

  async invite(admin: Account, rawEmail: unknown, rawRole: unknown): Promise<{ invitation: InvitationView; delivery: DeliveryMode }> {
    const email = validEmail(rawEmail);
    const role: Role = rawRole === "ADMIN" ? "ADMIN" : "MEMBER";
    if (findAccountByEmail(email)) throw new AccountError(409, "exists", "This person already has an account.");
    return this.sendInvitation(admin, email, role);
  }

  async resendInvitation(admin: Account, id: string): Promise<{ invitation: InvitationView; delivery: DeliveryMode }> {
    const record = getTokenRecord(id);
    if (!record || record.kind !== "INVITE" || record.usedAt || record.cancelledAt) throw new AccountError(404, "invalid_invitation", "Invitation not found.");
    return this.sendInvitation(admin, record.email, record.role ?? "MEMBER");
  }

  private async sendInvitation(admin: Account, email: string, role: Role): Promise<{ invitation: InvitationView; delivery: DeliveryMode }> {
    const config = this.config();
    const { token, record } = issueToken({ kind: "INVITE", email, role, invitedBy: admin.id, ttlMs: INVITE_TTL });

    try {
      const delivery = await sendMail(invitationMail(email, admin.name, role, this.link(config, "invite", token)), config, this.fetchImpl);
      return { invitation: this.viewOf(record), delivery };
    } catch (error) {
      cancelToken(record.id);
      throw error;
    }
  }

  cancelInvitation(id: string): void {
    const record = getTokenRecord(id);
    if (!record || record.kind !== "INVITE") throw new AccountError(404, "invalid_invitation", "Invitation not found.");
    cancelToken(id);
  }

  // ------------------------------------------------------------ own profile

  async changePassword(userId: string, current: unknown, next: unknown, keepSession?: string): Promise<{ closedSessions: number }> {
    const password = validPassword(next);
    const existing = passwordHashOf(userId);

    if (existing && !(typeof current === "string" && await bcrypt.compare(current, existing))) {
      throw new AccountError(400, "wrong_password", "The current password is not correct.");
    }

    updateProfile(userId, { passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS) });
    return { closedSessions: revokeUserSessions(userId, keepSession) };
  }

  rename(userId: string, rawName: unknown): Account {
    return updateProfile(userId, { name: validName(rawName) });
  }

  async sendTestMail(to: string): Promise<DeliveryMode> {
    const config = this.config();
    return sendMail(testMail(to, config.frontendUrl), config, this.fetchImpl);
  }
}
