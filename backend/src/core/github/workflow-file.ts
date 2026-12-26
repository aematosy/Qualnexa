import { parse } from "yaml";

export interface WorkflowInput {
  name: string;
  description?: string | undefined;
  type: "string" | "choice" | "boolean" | "number" | "environment";
  options?: string[] | undefined;
  default?: string | undefined;
  required: boolean;
}

export interface WorkflowDescription {
  /** It can be started by hand, which is how Qualnexa starts it. */
  runnable: boolean;
  /** It sends its results to a Qualnexa, as far as its text shows. */
  publishes: boolean;
  inputs: WorkflowInput[];
}

const TYPES = ["string", "choice", "boolean", "number", "environment"] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const scalar = (value: unknown): string | undefined => typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : undefined;

/** Reads what a GitHub Actions workflow asks for when it is started by hand. */
export function describeWorkflow(source: string): WorkflowDescription {
  let document: unknown;
  try {
    // Aliases are limited: the file comes from outside.
    document = parse(source, { maxAliasCount: 50 });
  } catch {
    return { runnable: false, publishes: false, inputs: [] };
  }

  const on = isRecord(document) ? document.on : undefined;
  const runnable = on === "workflow_dispatch" || (Array.isArray(on) && on.includes("workflow_dispatch")) || (isRecord(on) && "workflow_dispatch" in on);
  const dispatch = isRecord(on) ? on.workflow_dispatch : undefined;
  const inputs = isRecord(dispatch) && isRecord(dispatch.inputs) ? dispatch.inputs : {};

  return {
    runnable,
    publishes: /qualnexa-publish|\/api\/ingest\/v1\//.test(source),
    inputs: Object.entries(inputs).map(([name, value]) => {
      const input = isRecord(value) ? value : {};
      return {
        name,
        description: scalar(input.description),
        type: TYPES.find((type) => type === input.type) ?? "string",
        options: Array.isArray(input.options) ? input.options.flatMap((option) => scalar(option) ?? []) : undefined,
        default: scalar(input.default),
        required: input.required === true,
      };
    }),
  };
}

/** The values to send, or why they cannot be sent. */
export function workflowValues(inputs: WorkflowInput[], given: Record<string, string | number | boolean>): { values: Record<string, string>; problems: string[] } {
  const values: Record<string, string> = {};
  const problems = Object.keys(given).filter((name) => !inputs.some((input) => input.name === name)).map((name) => `The workflow no longer asks for "${name}".`);

  for (const input of inputs) {
    const value = String(given[input.name] ?? "").trim();
    if (value === "") {
      if (input.required && !input.default) problems.push(`"${input.name}" is required.`);
      continue;
    }
    if (input.type === "choice" && input.options && !input.options.includes(value)) problems.push(`"${input.name}" must be one of: ${input.options.join(", ")}.`);
    else if (input.type === "boolean" && value !== "true" && value !== "false") problems.push(`"${input.name}" must be true or false.`);
    else if (input.type === "number" && !Number.isFinite(Number(value))) problems.push(`"${input.name}" must be a number.`);
    else values[input.name] = value;
  }
  return { values, problems };
}
