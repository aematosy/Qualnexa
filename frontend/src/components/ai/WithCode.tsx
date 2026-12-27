/** Options such as --env are not cut after their dashes. */
function Whole({ text }: { text: string }) {
  return <>{text.split(/(--[\w-]+)/).map((part, index) => (index % 2 === 1 ? <span key={index} className="qa-whole">{part}</span> : part))}</>;
}

/** Text with its `code` marked. */
export function WithCode({ text }: { text: string }) {
  return <>{text.split(/`([^`]+)`/).map((part, index) => (index % 2 === 1 ? <code key={index} className={`qa-code ${part.length <= 30 ? "qa-whole" : ""}`}><Whole text={part} /></code> : <Whole key={index} text={part} />))}</>;
}
