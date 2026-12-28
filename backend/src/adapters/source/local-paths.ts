/** Addresses of the computer where the tests ran, which frameworks print inside messages and logs. */

/** `file:` or not, on macOS, Linux and Windows. Addresses of a web (`/api/orders`) are not of a computer. */
const LOCAL_PATH = /(?:file:\/\/)?(?<![\w.:/-])(?:\/(?:Users|home|root|private|var|tmp|opt|usr|mnt|srv|Volumes|builds|workspace|workspaces|github|__w)|[A-Za-z]:[\\/])(?:[\\/]?[^\s\\/:*?"'<>|(),;[\]]+[\\/])+(?=[^\s\\/])/g;
/** What is left when the folder of the person has spaces, or is the end of the text. */
const HOME = /(?<![\w.:/-])(?:\/(?:Users|home)\/|[A-Za-z]:\\Users\\)[^\s\\/:"'<>()]+/g;
const FILE_URL = /file:\/\/\/?(?:[^\s/"'<>()]+\/)+/g;

export function hideLocalPaths(text: string): string {
  return text.replace(FILE_URL, "").replace(LOCAL_PATH, "").replace(HOME, "[folder]");
}
