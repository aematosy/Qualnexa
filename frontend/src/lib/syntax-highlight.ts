export type TokenKind = "keyword" | "string" | "comment" | "tag" | "param" | "action" | "table" | "number" | "decorator" | "plain";

export interface Token {
  kind: TokenKind;
  text: string;
}

export type HighlightLanguage = "gherkin" | "typescript" | "javascript" | "python" | "java" | "text";

const GHERKIN_KEYWORD = /^(\s*)(Feature|Background|Scenario Outline|Scenario Template|Scenario|Examples|Scenarios|Rule|Example|Given|When|Then|And|But|\*)(:?)/;

const CODE_KEYWORDS: Record<"typescript" | "javascript" | "python" | "java", RegExp> = {
  typescript: /\b(?:import|from|export|const|let|var|async|await|return|function|if|else|for|of|in|new|class|extends|type|interface|test|describe|expect|true|false|null|undefined)\b/,
  javascript: /\b(?:import|from|export|const|let|var|async|await|return|function|if|else|for|of|in|new|class|extends|test|describe|expect|true|false|null|undefined)\b/,
  python: /\b(?:import|from|def|class|return|assert|if|elif|else|for|in|with|as|yield|lambda|None|True|False|and|or|not|is|pass|raise|try|except)\b/,
  java: /\b(?:import|package|public|private|protected|static|final|void|class|extends|implements|new|return|if|else|for|while|try|catch|finally|throw|throws|int|long|boolean|double|var|val|fun|this|super|true|false|null)\b/,
};

/** Splits `text` by one combined regex whose named groups give the token kind. */
function tokenize(text: string, pattern: RegExp): Token[] {
  const tokens: Token[] = [];
  let last = 0;

  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;

    if (index > last) {
      tokens.push({ kind: "plain", text: text.slice(last, index) });
    }

    const kind = (Object.entries(match.groups ?? {}).find(([, value]) => value !== undefined)?.[0] ?? "plain") as TokenKind;
    tokens.push({ kind, text: match[0] });
    last = index + match[0].length;
  }

  if (last < text.length) {
    tokens.push({ kind: "plain", text: text.slice(last) });
  }

  return tokens;
}

function gherkinLine(line: string): Token[] {
  if (/^\s*#/.test(line)) {
    return [{ kind: "comment", text: line }];
  }

  if (/^\s*\|/.test(line)) {
    return tokenize(line, /(?<table>\|)|(?<string>'[^']*'|"[^"]*")|(?<number>\b\d+(?:\.\d+)?\b)/g);
  }

  const keyword = GHERKIN_KEYWORD.exec(line);
  const head: Token[] = keyword
    ? [{ kind: "plain", text: keyword[1] ?? "" }, { kind: "keyword", text: `${keyword[2] ?? ""}${keyword[3] ?? ""}` }]
    : [];
  const rest = keyword ? line.slice(keyword[0].length) : line;

  return [...head, ...gherkinText(rest)];
}

function gherkinText(text: string): Token[] {
  return tokenize(text, /(?<tag>@[\w:=.-]+)|(?<param><[^<>\s]+>)|(?<string>'[^']*'|"[^"]*"|"""|```)|(?<number>\b\d+(?:\.\d+)?\b)/g);
}

/** A step as reports give it: `prefix` is the Gherkin word when the framework adds its own (`Given` + `url`). */
export function highlightStep(step: { prefix?: string; keyword?: string; text?: string }): Token[] {
  const word = step.prefix || step.keyword || "*";
  const action = step.prefix ? step.keyword : undefined;

  return [
    { kind: "keyword", text: word },
    ...(action ? [{ kind: "plain", text: " " }, { kind: "action", text: action }] satisfies Token[] : []),
    ...(step.text ? [{ kind: "plain", text: " " } satisfies Token, ...gherkinText(step.text)] : []),
  ];
}

function codeLine(line: string, language: "typescript" | "javascript" | "python" | "java"): Token[] {
  const comment = language === "python" ? "#.*$" : "\\/\\/.*$";
  const decorator = language === "python" || language === "java" ? "|(?<decorator>^\\s*@[\\w.]+)" : "";
  const pattern = new RegExp(
    `(?<comment>${comment})|(?<string>'(?:[^'\\\\]|\\\\.)*'|"(?:[^"\\\\]|\\\\.)*"|\`(?:[^\`\\\\]|\\\\.)*\`)${decorator}|(?<keyword>${CODE_KEYWORDS[language].source})|(?<tag>@[\\w-]+)|(?<number>\\b\\d+(?:\\.\\d+)?\\b)`,
    "g",
  );

  return tokenize(line, pattern);
}

/** Tokens per line; joining every token's text gives back the line. */
export function highlight(code: string, language: HighlightLanguage): Token[][] {
  return code.split("\n").map((line) =>
    language === "gherkin"
      ? gherkinLine(line)
      : language === "text"
        ? [{ kind: "plain", text: line }]
        : codeLine(line, language),
  );
}
