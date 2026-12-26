import {
  access,
  readdir,
  realpath,
} from "node:fs/promises";

import {
  homedir,
} from "node:os";

import {
  basename,
  join,
} from "node:path";

import {
  toolsDirectory,
} from "../config/tools-dir.js";

import {
  jdkHomeOf,
} from "./toolchain/tools.js";

import {
  probeCommand,
} from "./tool-probe.js";

import {
  parseJavaMajorVersion,
} from "./java-version.js";

export interface JdkCandidate {
  path: string;
  version?: string | undefined;
  majorVersion?: number | undefined;
  vendor?: string | undefined;
  isSystemDefault: boolean;
}

// Homebrew "opt" links (e.g. /opt/homebrew/opt/openjdk@21) survive
// `brew upgrade`, unlike the versioned Cellar directories they point to.
const HOMEBREW_OPT_ROOTS = [
  "/opt/homebrew/opt",
  "/usr/local/opt",
];

const VERSION_PATTERN =
  /version "([^"]+)"/;

const VENDOR_PATTERN =
  /^.*Runtime Environment[^\n]*/m;

function javaExecutableFor(
  home: string,
): string {

  return process.platform === "win32"
    ? join(home, "bin", "java.exe")
    : join(home, "bin", "java");
}

async function listGlobDirectories(
  parent: string,
  includeSymbolicLinks = false,
): Promise<string[]> {

  try {
    const entries =
      await readdir(
        parent,
        {
          withFileTypes: true,
        },
      );

    return entries
      .filter(
        (entry) =>
          entry.isDirectory() ||
          (
            includeSymbolicLinks &&
            entry.isSymbolicLink()
          ),
      )
      .map(
        (entry) =>
          join(parent, entry.name),
      );
  } catch {
    return [];
  }
}

async function candidateHomeDirectories(): Promise<string[]> {

  const home = homedir();
  const directories: string[] = [];

  if (process.platform === "darwin") {
    directories.push(
      ...(
        await listGlobDirectories(
          "/Library/Java/JavaVirtualMachines",
        )
      ).map(
        (path) =>
          join(path, "Contents", "Home"),
      ),
    );

    for (const optRoot of HOMEBREW_OPT_ROOTS) {
      for (
        const entry
        of await listGlobDirectories(
          optRoot,
          true,
        )
      ) {
        if (
          entry
            .split("/")
            .pop()
            ?.startsWith("openjdk")
        ) {
          directories.push(
            join(
              entry,
              "libexec",
              "openjdk.jdk",
              "Contents",
              "Home",
            ),
          );
        }
      }
    }
  }

  if (process.platform === "linux") {
    directories.push(
      ...(
        await listGlobDirectories(
          "/usr/lib/jvm",
        )
      ),
    );
  }

  if (process.platform === "win32") {
    for (
      const parent
      of [
        "C:\\Program Files\\Java",
        "C:\\Program Files\\Eclipse Adoptium",
        "C:\\Program Files\\Microsoft",
        "C:\\Program Files\\Zulu",
      ]
    ) {
      directories.push(
        ...(
          await listGlobDirectories(
            parent,
          )
        ),
      );
    }
  }

  directories.push(
    ...(
      await listGlobDirectories(
        toolsDirectory(),
      )
    )
      .filter((path) => basename(path).startsWith("jdk-"))
      .map(jdkHomeOf),
  );

  directories.push(
    ...(
      await listGlobDirectories(
        join(
          home,
          ".sdkman",
          "candidates",
          "java",
        ),
      )
    ),
  );

  directories.push(
    ...(
      await listGlobDirectories(
        join(
          home,
          ".jenv",
          "versions",
        ),
      )
    ),
  );

  return directories;
}

async function isJdkHome(
  home: string,
): Promise<boolean> {

  try {
    await access(
      javaExecutableFor(home),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * The JDK that build tools pick up when Qualnexa does not override it:
 * JAVA_HOME inherited by the backend (Maven, Gradle and the macOS
 * /usr/bin/java launcher all honour it), else the `java` found on PATH.
 */
async function resolveSystemDefaultHome(): Promise<string | undefined> {

  const inheritedHome =
    process.env.JAVA_HOME?.trim();

  if (
    inheritedHome &&
    await isJdkHome(inheritedHome)
  ) {
    return inheritedHome;
  }

  if (process.platform === "darwin") {
    // /usr/bin/java is only a launcher stub; ask macOS for the real home.
    const probe =
      await probeCommand(
        "/usr/libexec/java_home",
        [],
      );

    const home =
      probe.rawOutput?.trim();

    return probe.found && home
      ? home
      : undefined;
  }

  const whichCommand =
    process.platform === "win32"
      ? "where"
      : "which";

  const probe =
    await probeCommand(
      whichCommand,
      ["java"],
    );

  if (!probe.found || !probe.rawOutput) {
    return undefined;
  }

  const javaPath =
    probe.rawOutput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0);

  if (!javaPath) {
    return undefined;
  }

  try {
    const resolved =
      await realpath(javaPath);

    const binIndex =
      resolved.lastIndexOf(
        process.platform === "win32"
          ? "\\bin\\"
          : "/bin/",
      );

    return binIndex === -1
      ? undefined
      : resolved.slice(0, binIndex);
  } catch {
    return undefined;
  }
}

async function realHome(
  home: string,
): Promise<string> {

  try {
    return await realpath(home);
  } catch {
    return home;
  }
}

/**
 * Several paths can point to the same installation (Homebrew aliases such
 * as openjdk, openjdk@25 and openjdk@27). Prefer the path whose name states
 * the version it really contains, then the shortest one.
 */
function preferredPath(
  current: JdkCandidate,
  other: JdkCandidate,
): JdkCandidate {

  const statesVersion =
    (candidate: JdkCandidate) =>
      candidate.majorVersion !== undefined &&
      candidate.path.includes(
        `@${candidate.majorVersion}/`,
      );

  if (statesVersion(current) !== statesVersion(other)) {
    return statesVersion(current)
      ? current
      : other;
  }

  return other.path.length < current.path.length
    ? other
    : current;
}

export async function discoverJdks(): Promise<JdkCandidate[]> {

  const systemDefaultHome =
    await resolveSystemDefaultHome();

  const systemDefaultRealHome =
    systemDefaultHome
      ? await realHome(systemDefaultHome)
      : undefined;

  const homeDirectories =
    new Set(
      await candidateHomeDirectories(),
    );

  if (systemDefaultHome) {
    homeDirectories.add(
      systemDefaultHome,
    );
  }

  const byInstallation =
    new Map<string, JdkCandidate>();

  for (const home of homeDirectories) {

    const probe =
      await probeCommand(
        javaExecutableFor(home),
        ["-version"],
        VERSION_PATTERN,
      );

    if (!probe.found) {
      continue;
    }

    const vendorMatch =
      probe.rawOutput?.match(
        VENDOR_PATTERN,
      );

    const installation =
      await realHome(home);

    const candidate: JdkCandidate = {
      path: home,
      version: probe.version,
      majorVersion:
        parseJavaMajorVersion(
          probe.version,
        ),
      vendor: vendorMatch?.[0]?.trim(),
      isSystemDefault:
        installation === systemDefaultRealHome,
    };

    const existing =
      byInstallation.get(
        installation,
      );

    byInstallation.set(
      installation,
      existing
        ? preferredPath(
            existing,
            candidate,
          )
        : candidate,
    );
  }

  return [
    ...byInstallation.values(),
  ].sort(
    (left, right) => {

      if (left.isSystemDefault !== right.isSystemDefault) {
        return left.isSystemDefault
          ? -1
          : 1;
      }

      return (right.majorVersion ?? 0) -
        (left.majorVersion ?? 0);
    },
  );
}
