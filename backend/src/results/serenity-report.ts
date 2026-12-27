import type { KarateFeature } from "./karate-report.js";

interface SerenityStep { description?: string; result?: string; duration?: number; children?: SerenityStep[] }
interface SerenityOutcome {
  title?: string;
  userStory?: { storyName?: string };
  testSteps?: SerenityStep[];
  dataTable?: { rows?: unknown[]; dataSetDescriptors?: unknown[] };
}

const STATUSES: Record<string, string> = { SUCCESS: "PASSED", FAILURE: "FAILED", ERROR: "FAILED", COMPROMISED: "FAILED" };

/** The Gherkin steps, without what each one does inside. */
const gherkin = (steps: SerenityStep[]) => steps.map(({ description = "", result = "", duration }) => {
  const [, keyword, text] = /^(\S+)\s+([\s\S]*)$/.exec(description) ?? [];
  return { keyword, text: text ?? description, status: STATUSES[result] ?? "SKIPPED", ...duration === undefined ? {} : { durationMillis: duration } };
});

/** What Serenity writes of a scenario, `<hash>.json`, with the names that its JUnit file uses. */
export function readSerenityOutcome(json: string): KarateFeature | undefined {
  let outcome: SerenityOutcome;
  try {
    outcome = JSON.parse(json) as SerenityOutcome;
  } catch {
    return undefined;
  }
  const { title, userStory, testSteps, dataTable } = outcome ?? {};
  if (!title || !userStory?.storyName || !Array.isArray(testSteps)) return undefined;

  const rows = dataTable?.rows?.length ?? 0;
  if (rows === 0) return { name: userStory.storyName, scenarios: [{ name: title, steps: gherkin(testSteps) }] };
  // One step per row of its Examples, with the ones of the scenario inside.
  if (rows === 1) return { name: userStory.storyName, scenarios: [{ name: title, steps: gherkin(testSteps[0]?.children ?? []) }] };
  // With several tables it is not said which one a row is of.
  if (testSteps.length !== rows || (dataTable?.dataSetDescriptors?.length ?? 1) > 1) return undefined;
  return {
    name: userStory.storyName,
    scenarios: testSteps.map((row, index) => ({ name: `${title} - Example #1.${index + 1}`, steps: gherkin(row.children ?? []) })),
  };
}
