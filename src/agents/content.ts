// Shared site context and tool results for the built-in agents.
// The text of what a tool returned. MCP servers answer with a list of content blocks, and every agent
// reports that list in its own way, so the adapters share the one way to read it.

import { isRecord } from '../files/shape.ts';

/** A tool result as text: text as it is, a list of content blocks as their texts, anything else as JSON. */
export function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content === undefined || content === null ? '' : JSON.stringify(content);
  return content.map((block: unknown) => (isRecord(block) && typeof block.text === 'string' ? block.text : JSON.stringify(block))).join('\n');
}

/** Tools may use the live clock when given a relative date. */
export function dateInstructions(day: string, reportingDays?: number): string {
  const today = `Today at the site is ${day}. Use this site-local date for reporting and relative dates.`;
  const bounds = 'Use explicit site-local date bounds in time-based queries instead of the system clock or relative presets.';
  if (reportingDays === undefined) return `${today} ${bounds}`;
  // Use UTC only for calendar arithmetic so the machine's time zone and daylight saving cannot shift a day.
  const start = new Date(day);
  start.setUTCDate(start.getUTCDate() - reportingDays + 1);
  const period = `${start.toISOString().slice(0, 10)} through ${day}`;
  return `${today} Unless the user specifies another period, use ${period} inclusive for reports and comparisons. ${bounds}`;
}
