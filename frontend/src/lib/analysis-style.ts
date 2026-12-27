import type { CSSProperties } from "react";

import type { Level } from "../types/ai";

export const LEVEL_COLOR: Record<Level, string> = { LOW: "var(--status-passed)", MEDIUM: "var(--status-error)", HIGH: "var(--status-failed)" };
export const LEVEL_LABEL: Record<Level, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" };

/** CSS variables for one element. */
export const vars = (values: Record<string, string | number>) => values as CSSProperties;

/** Color of a rate from 0 to 1, where 1 is the best. */
export const rateColor = (value: number) => (value >= 0.85 ? LEVEL_COLOR.LOW : value >= 0.65 ? LEVEL_COLOR.MEDIUM : LEVEL_COLOR.HIGH);
