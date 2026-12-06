const RULES: [RegExp, string][] = [
  // Authorization headers and bearer tokens.
  [/\b(Authorization\s*[:=]\s*)(Bearer|Basic|Token)\s+[^\s"',;]+/gi, "$1$2 [REDACTED]"],
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{12,}/g, "$1 [REDACTED]"],
  // key=value / "key": "value" for secret-looking keys.
  [/\b([\w.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|client[_-]?secret|private[_-]?key)[\w.-]*)(\s*[:=]\s*)("?)([^\s"',;&]+)\3/gi, "$1$2$3[REDACTED]$3"],
  [/("(?:[\w.-]*(?:password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key)[\w.-]*)"\s*:\s*")([^"]*)(")/gi, "$1[REDACTED]$3"],
  // Well-known key formats.
  [/\bsk-(?:ant-)?[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_KEY]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_KEY]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[REDACTED_KEY]"],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, "[REDACTED_KEY]"],
  [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[REDACTED_JWT]"],
  // Credentials inside URLs.
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:)[^\s/@]+@/gi, "$1[REDACTED]@"],
];

/** Hides values that look like secrets before text is sent to an AI provider. */
export function redactSecrets(text: string): string {
  return RULES.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), text);
}

/** Redacts and limits the length of a text block. */
export function prepareText(text: string | undefined, maxLength: number): string {
  const value = redactSecrets(text ?? "");
  return value.length > maxLength ? `${value.slice(0, maxLength)}\n… [truncated ${value.length - maxLength} characters]` : value;
}
