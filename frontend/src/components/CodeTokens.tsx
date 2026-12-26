import type { Token, TokenKind } from "../lib/syntax-highlight";

const TOKEN_CLASS: Record<TokenKind, string> = {
  keyword: "text-[var(--accent-strong)] dark:text-[#5ac8fa] font-semibold",
  string: "text-[#1a7431] dark:text-[#7ee787]",
  comment: "text-[var(--text-quaternary)] italic",
  tag: "text-[var(--accent-strong)] dark:text-[#d2a8ff]",
  param: "text-[#c2410c] dark:text-[#ffb86c]",
  table: "text-[var(--text-quinary)]",
  action: "text-[#0e7490] dark:text-[#7dd3fc]",
  number: "text-[#b45309] dark:text-[#f2cc60]",
  decorator: "text-[var(--accent-strong)] dark:text-[#d2a8ff]",
  plain: "",
};

export function CodeTokens({ tokens }: { tokens: Token[] }) {
  return tokens.map((token, index) => <span key={index} className={TOKEN_CLASS[token.kind]}>{token.text}</span>);
}
