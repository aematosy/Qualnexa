/** True when `path` is `suffix` or ends with `/suffix` (both relative, `/`-separated). */
export function pathEndsWith(
  path: string,
  suffix: string,
): boolean {

  const normalized = path.replaceAll("\\", "/");

  return normalized === suffix || normalized.endsWith(`/${suffix}`);
}
