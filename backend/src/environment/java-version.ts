/**
 * Extracts the Java major version from the many shapes it appears in:
 * "17", "21.0.13.1", "1.8", "1.8.0_402", "temurin-21.0.1+12", "VERSION_17".
 */
export function parseJavaMajorVersion(
  raw: string | undefined,
): number | undefined {

  const match =
    raw?.match(
      /(\d+)(?:[._](\d+))?/,
    );

  if (!match?.[1]) {
    return undefined;
  }

  const first =
    Number(match[1]);

  // Legacy "1.x" numbering (Java 8 and earlier).
  if (
    first === 1 &&
    match[2]
  ) {
    return Number(match[2]);
  }

  return first;
}
