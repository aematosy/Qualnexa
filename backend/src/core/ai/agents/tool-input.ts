/** What the read-only tools share about their input. */

export function objectSchema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}

export function periodOptions(days: number) {
  const allowed = days <= 7 ? 7 : days <= 14 ? 14 : 30;
  return { days: allowed as 7 | 14 | 30, tzOffsetMinutes: 0, now: Date.now() };
}
