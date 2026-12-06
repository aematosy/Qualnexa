import type {
  TestCaseDescriptor,
} from "../../core/project/model.js";

/** Markers that configure tests rather than classify them. */
const CONFIGURATION_MARKERS = new Set([
  "parametrize",
  "skip",
  "skipif",
  "xfail",
  "usefixtures",
  "filterwarnings",
]);

const MARKER = /pytest\.mark\.([A-Za-z_][A-Za-z0-9_]*)/g;

interface OpenClass {
  name: string;
  indent: number;
  markers: string[];
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function markersIn(text: string): string[] {
  return [...text.matchAll(MARKER)]
    .map((match) => match[1] as string)
    .filter((marker) => !CONFIGURATION_MARKERS.has(marker));
}

/**
 * Finds the tests of a pytest file without running Python: module-level
 * `test_*` functions and methods of `Test*` classes, with node ids
 * (`path::Class::test`), the line of their `def` and their markers as
 * `@marker` labels (from the test, its class and `pytestmark`).
 * Dynamic markers and plugin-generated tests are out of reach.
 */
export function parsePytestFile(
  content: string,
  relativePath: string,
): TestCaseDescriptor[] {

  const lines = content.split(/\r?\n/);
  const tests: TestCaseDescriptor[] = [];
  const classes: OpenClass[] = [];
  let moduleMarkers: string[] = [];
  let pendingMarkers: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    const trimmed = line.trim();

    if (trimmed === "" || trimmed.startsWith("#")) {
      continue;
    }

    const indent = indentOf(line);

    // Leaving a class body.
    while (classes.length > 0 && indent <= (classes.at(-1) as OpenClass).indent && !trimmed.startsWith("@")) {
      classes.pop();
    }

    if (trimmed.startsWith("@")) {
      pendingMarkers.push(...markersIn(trimmed));
      continue;
    }

    const pytestmark = trimmed.match(/^pytestmark\s*=\s*(.*)$/);

    if (pytestmark) {
      // Collect a bracketed list that may span several lines.
      let text = pytestmark[1] as string;
      let depth = (text.match(/\[/g) ?? []).length - (text.match(/\]/g) ?? []).length;

      while (depth > 0 && index + 1 < lines.length) {
        index += 1;
        const next = lines[index] as string;
        text += next;
        depth += (next.match(/\[/g) ?? []).length - (next.match(/\]/g) ?? []).length;
      }

      const owner = classes.at(-1);

      if (owner && indent > owner.indent) {
        owner.markers.push(...markersIn(text));
      } else if (indent === 0) {
        moduleMarkers = [...moduleMarkers, ...markersIn(text)];
      }

      pendingMarkers = [];
      continue;
    }

    const classMatch = trimmed.match(/^class\s+(Test[A-Za-z0-9_]*)\s*[(:]/);

    if (classMatch) {
      const parent = classes.at(-1);
      classes.push({
        name: classMatch[1] as string,
        indent,
        markers: [...(parent?.markers ?? []), ...pendingMarkers],
      });
      pendingMarkers = [];
      continue;
    }

    const defMatch = trimmed.match(/^(?:async\s+)?def\s+(test[A-Za-z0-9_]*)\s*\(/);

    if (defMatch) {
      const owner = classes.at(-1);
      const inClass = owner !== undefined && indent > owner.indent;

      if (indent === 0 || inClass) {
        const name = defMatch[1] as string;
        const classNames = inClass ? classes.map((open) => open.name) : [];
        const labels = [
          ...new Set([
            ...moduleMarkers,
            ...(inClass ? (owner as OpenClass).markers : []),
            ...pendingMarkers,
          ]),
        ].map((marker) => `@${marker}`);

        tests.push({
          id: [relativePath, ...classNames, name].join("::"),
          name: inClass ? `${classNames.join(".")}.${name}` : name,
          path: relativePath,
          line: index + 1,
          labels,
        });
      }
    }

    pendingMarkers = [];
  }

  return tests;
}
