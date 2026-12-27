export type Role = "ADMIN" | "MEMBER";
export type IdentityProvider = "google" | "github";

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** Looks after the installation: email, sign-in, access and storage. */
  owner: boolean;
  status: "ACTIVE" | "DISABLED";
  verified: boolean;
  hasPassword: boolean;
  providers: IdentityProvider[];
  createdAt: string;
  lastLoginAt?: string;
}

export interface AuthProviders {
  google: boolean;
  github: boolean;
  firstAccount: boolean;
  openSignup: boolean;
  mail: "resend" | "dev" | "unavailable";
}
