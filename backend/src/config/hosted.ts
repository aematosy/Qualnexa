import { storageTarget } from "./storage-target.js";

/**
 * Published on the internet for a team: nothing of a project runs or is read
 * on this machine, results arrive from CI. An explicit switch, because a
 * production build may also be used locally.
 */
export function isHosted(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.QUALNEXA_HOSTED?.trim().toLowerCase() === "true";
}

/** Values the hosting already knows. Existing ones are never replaced. */
export function applyHostedDefaults(env: NodeJS.ProcessEnv = process.env): void {
  env.HOST ||= "0.0.0.0";
  if (env.RENDER_EXTERNAL_URL) env.FRONTEND_URL ||= env.RENDER_EXTERNAL_URL;
}

const MIN_SECRET_LENGTH = 32;

/** Everything that prevents publishing safely, without values. Empty when it is ready. */
export function hostedProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const set = (name: string) => Boolean(env[name]?.trim());
  const problems: string[] = [];

  if (!set("DATABASE_URL")) problems.push("DATABASE_URL is missing: the address of the PostgreSQL database.");

  if (!set("QUALNEXA_SECRET_KEY")) problems.push("QUALNEXA_SECRET_KEY is missing: a long random value that protects the saved secrets.");
  else if ((env.QUALNEXA_SECRET_KEY ?? "").trim().length < MIN_SECRET_LENGTH) problems.push(`QUALNEXA_SECRET_KEY is too short: use at least ${MIN_SECRET_LENGTH} random characters.`);

  if (!/[^\s,;@]+@[^\s,;@]+/.test(env.QUALNEXA_ADMIN_EMAILS ?? "")) problems.push("QUALNEXA_ADMIN_EMAILS is missing: the email of whoever will administer Qualnexa.");
  if (!set("RESEND_API_KEY")) problems.push("RESEND_API_KEY is missing: it sends the sign-up and invitation emails.");
  if (!set("EMAIL_FROM")) problems.push("EMAIL_FROM is missing: the sender of the emails.");

  const publicUrl = env.FRONTEND_URL?.trim() ?? "";
  if (!URL.canParse(publicUrl) || new URL(publicUrl).protocol !== "https:") problems.push("FRONTEND_URL must be the public address of Qualnexa and start with https://.");

  try {
    if (!storageTarget(env) && !set("QUALNEXA_DATA_DIR")) problems.push("The QUALNEXA_S3_* variables are missing: reports would be lost on every restart. With a permanent disk, set QUALNEXA_DATA_DIR instead.");
  } catch (error) {
    problems.push(error instanceof Error ? error.message : "The QUALNEXA_S3_* variables are not valid.");
  }

  return problems;
}
