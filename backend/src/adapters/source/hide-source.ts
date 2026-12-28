/**
 * Code of the tests that frameworks print inside messages and logs, and
 * addresses of the computer where they ran. Whoever may read a result does
 * not always may read the code.
 */

const HIDDEN = "[code hidden]";

/** `file:` or not, on macOS, Linux and Windows. Addresses of a web (`/api/orders`) are not of a computer. */
const LOCAL_PATH = /(?:file:\/\/)?(?<![\w.:/-])(?:\/(?:Users|home|root|private|var|tmp|opt|usr|mnt|srv|Volumes|builds|workspace|workspaces|github|__w)|[A-Za-z]:[\\/])(?:[\\/]?[^\s\\/:*?"'<>|(),;[\]]+[\\/])+(?=[^\s\\/])/g;
/** What is left when the folder of the person has spaces, or is the end of the text. */
const HOME = /(?<![\w.:/-])(?:\/(?:Users|home)\/|[A-Za-z]:\\Users\\)[^\s\\/:"'<>()]+/g;
const FILE_URL = /file:\/\/\/?(?:[^\s/"'<>()]+\/)+/g;

export function hideLocalPaths(text: string): string {
  return text.replace(FILE_URL, "").replace(LOCAL_PATH, "").replace(HOME, "[folder]");
}

/** `> 12 |  await page.click()`, `  13 | …` and the arrows under them: Playwright, Cypress, Jest, Vitest. */
const NUMBERED = /^\s*(?:>\s*)?\d+\s*\|/;
const ARROWS = /^\s*(?:\d*\s*\|\s*)?[\^~]+\s*$/;
/** pytest shows the whole function up to the line that failed, and the error after an `E`. */
const PYTHON_FUNCTION = /^\s*(?:@[\w.]+.*|(?:async\s+)?def\s+\w+\s*\()/;
const PYTHON_ERROR = /^E\s/;
const PYTHON_FAILED_LINE = /^>\s+\S/;
/** `File "x.py", line 3, in test_x`: the next line is code. */
const PYTHON_FRAME = /^\s*File ".*", line \d+/;
/** The steps of a scenario, as Cucumber, Serenity and Karate print them. */
const STEP = /^\s*(?:\[\w+\]\s*)?(?:(?:Given|When|Then|And|But|Dado|Cuando|Entonces|Y|Pero)\s+\S|\*\s+\S|(?:Feature|Background|Scenario(?: Outline)?|Examples)\s*:)/;
const FENCE = /^\s*```/;

/** Without the lines that are code. Each run of them leaves one mark. */
export function hideCode(text: string): string {
  const out: string[] = [];
  let inFunction = false;
  let inFence = false;
  let afterFrame = false;
  const several = text.includes("\n");
  const hide = () => { if (out.at(-1) !== HIDDEN) out.push(HIDDEN); };

  for (const written of text.split("\n")) {
    // The mark of the stream that the logs of Qualnexa put before each line.
    const line = written.replace(/^\[(?:stderr|qualnexa)\] /, "");
    if (FENCE.test(line)) { inFence = !inFence; hide(); continue; }
    if (inFence) { hide(); continue; }
    if (PYTHON_ERROR.test(line)) inFunction = false;
    else if (PYTHON_FUNCTION.test(line)) inFunction = true;
    else if (inFunction && line.trim() !== "" && !/^[\s>]/.test(line)) inFunction = false;

    const code = inFunction || (afterFrame && /^\s{2,}\S/.test(line)) || NUMBERED.test(line) || ARROWS.test(line) || PYTHON_FAILED_LINE.test(line) || (several && STEP.test(line));
    afterFrame = PYTHON_FRAME.test(line);
    if (code) hide();
    else out.push(written);
  }

  return out.join("\n");
}

/** What a person or a model wrote about the code, between backticks. */
export function hideQuotedCode(text: string): string {
  return hideCode(text).replace(/`[^`\n]+`/g, HIDDEN);
}
