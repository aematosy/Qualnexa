/** What the analyst knows about one tool or one kind of work. */
export interface AnalystSkill {
  id: string;
  title: string;
  /** When to use it. The model reads it to decide whether to open the skill. */
  description: string;
  kind: "TOOL" | "TASK";
  /** Framework names it is for. Only in skills of a tool. */
  matches?: RegExp;
  instructions: string;
}

export interface SkillRef { id: string; title: string }

export const refOf = ({ id, title }: AnalystSkill): SkillRef => ({ id, title });

/** The skills of the tools that a run used. "Selenium (Cucumber)" can match more than one. */
export function skillsOfFrameworks(skills: AnalystSkill[], frameworks: string[]): AnalystSkill[] {
  return skills.filter((skill) => skill.matches && frameworks.some((name) => skill.matches?.test(name)));
}

export function writeSkills(skills: AnalystSkill[]): string {
  return skills.map((skill) => `<skill id="${skill.id}" title="${skill.title}">\n${skill.instructions}\n</skill>`).join("\n\n");
}
