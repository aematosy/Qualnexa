const CLASSPATH_ROOTS = [
  "src/test/resources/",
  "src/test/java/",
  "src/main/resources/",
  "src/main/java/",
];

export function toKarateClasspathPath(
  relativePath: string,
  line?: number | undefined,
): string {

  const normalized =
    relativePath.replace(/\\/g, "/");

  for (const root of CLASSPATH_ROOTS) {
    if (normalized.startsWith(root)) {
      const base =
        `classpath:${normalized.slice(root.length)}`;

      return line
        ? `${base}:${line}`
        : base;
    }
  }

  const base = `classpath:${normalized}`;

  return line
    ? `${base}:${line}`
    : base;
}

export function buildKarateOptions(
  options: {
    paths?: string[] | undefined;
    tagExpression?: string | undefined;
  },
): string | undefined {

  const tokens: string[] = [];

  if (options.tagExpression) {
    tokens.push(
      "--tags",
      options.tagExpression,
    );
  }

  if (options.paths && options.paths.length > 0) {
    tokens.push(
      ...mergeFeatureLines(
        options.paths,
      ),
    );
  }

  return tokens.length > 0
    ? tokens.join(" ")
    : undefined;
}

/**
 * One path per feature with every selected line (`x.feature:16:17`): Karate
 * keeps only one of several paths to the same feature, so two Examples rows
 * given as separate paths would run the same row twice.
 */
export function mergeFeatureLines(
  paths: string[],
): string[] {

  const merged = new Map<string, number[] | null>();

  for (const path of paths) {
    const match = /^(.*?\.feature)((?::\d+)*)$/.exec(path);
    const base = match?.[1] ?? path;
    const lines = (match?.[2] ?? "").split(":").filter(Boolean).map(Number);
    const current = merged.get(base);

    // A whole feature (no lines) wins over specific lines.
    if (current === null || (current !== undefined && lines.length === 0)) {
      merged.set(base, null);
    } else if (lines.length === 0) {
      merged.set(base, null);
    } else {
      merged.set(base, [...new Set([...(current ?? []), ...lines])]);
    }
  }

  return [...merged.entries()].map(([base, lines]) => (lines && lines.length > 0 ? `${base}:${lines.join(":")}` : base));
}
