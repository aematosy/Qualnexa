/** Text with its `code` marked. */
export function WithCode({ text }: { text: string }) {
  return <>{text.split(/`([^`]+)`/).map((part, index) => (index % 2 === 1 ? <code key={index} className="qa-code">{part}</code> : part))}</>;
}
