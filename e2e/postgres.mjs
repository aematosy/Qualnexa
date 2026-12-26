import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * A disposable database in `directory`, with the PostgreSQL of the machine
 * (PGBIN: the folder of `initdb`). Returns its address and how to stop it.
 */
export function startPostgres(directory, port) {
  const windows = process.platform === "win32";
  const bin = process.env.PGBIN ?? readdirSync("/usr/lib/postgresql").sort().map((version) => join("/usr/lib/postgresql", version, "bin")).at(-1);
  const data = join(directory, "postgres");
  const at = (name, ...args) => {
    const { status, error } = spawnSync(join(bin, name), args, { stdio: "ignore" });
    if (status !== 0) throw new Error(`${name} failed: ${status} ${error ?? ""}`);
  };
  at("initdb", "-D", data, "-U", "qnx", "-A", "trust", "-E", "UTF8", "--no-locale");
  at("pg_ctl", "-D", data, "-l", join(directory, "postgres.log"), "-w", "-o", `-p ${port} -h 127.0.0.1${windows ? "" : " -k ''"}`, "start");
  return { url: `postgresql://qnx@127.0.0.1:${port}/postgres`, stop: () => at("pg_ctl", "-D", data, "-m", "fast", "stop") };
}
