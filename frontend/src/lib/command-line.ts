/**
 * Converts between the "Arguments" text a user types and the exact list of
 * arguments Qualnexa passes to the process. The process is started without
 * a shell, so nothing is expanded: only POSIX-style quoting is understood.
 */

export type ParsedArguments =
  | { ok: true; arguments: string[] }
  | { ok: false; error: string };

// Inside double quotes a backslash only escapes these characters (POSIX).
const DOUBLE_QUOTE_ESCAPABLE = new Set(["\"", "\\", "$", "`"]);

export function parseCommandArguments(
  text: string,
): ParsedArguments {

  const result: string[] = [];
  let current = "";
  let inArgument = false;
  let quote: "'" | "\"" | null = null;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;

    if (quote === "'") {
      if (char === "'") {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }

    if (quote === "\"") {
      if (char === "\"") {
        quote = null;
      } else if (
        char === "\\" &&
        DOUBLE_QUOTE_ESCAPABLE.has(text[index + 1] ?? "")
      ) {
        current += text[index + 1];
        index += 1;
      } else {
        current += char;
      }
      continue;
    }

    if (/\s/.test(char)) {
      if (inArgument) {
        result.push(current);
        current = "";
        inArgument = false;
      }
      continue;
    }

    inArgument = true;

    if (char === "'" || char === "\"") {
      quote = char;
    } else if (char === "\\") {
      if (index + 1 < text.length) {
        current += text[index + 1];
        index += 1;
      }
    } else {
      current += char;
    }
  }

  if (quote) {
    return {
      ok: false,
      error: `Unclosed ${quote === "'" ? "single" : "double"} quote in arguments.`,
    };
  }

  if (inArgument) {
    result.push(current);
  }

  return { ok: true, arguments: result };
}

const SAFE_ARGUMENT = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** Quotes each argument only when needed, so parsing the text gives the same list back. */
export function formatCommandArguments(
  args: string[],
): string {

  return args
    .map((argument) =>
      SAFE_ARGUMENT.test(argument)
        ? argument
        : `'${argument.replaceAll("'", "'\\''")}'`,
    )
    .join(" ");
}
