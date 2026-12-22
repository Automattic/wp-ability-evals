// Agents and judges interpret relative dates against the same site calendar.

export interface SiteDate {
  /** Optional calendar date at the site (YYYY-MM-DD) for interpreting relative dates. */
  referenceDate?: string;
  /** Default reporting period in calendar days, including the reference date. */
  reportingDays?: number;
}

/** Copy just the calendar fields, leaving undated inputs unchanged. */
export function siteDateOf({ referenceDate, reportingDays }: SiteDate): SiteDate {
  if (referenceDate === undefined) return {};
  return reportingDays === undefined ? { referenceDate } : { referenceDate, reportingDays };
}

export function calendarContext(day: string, reportingDays?: number): string {
  const today = `Today at the site is ${day}. Use this site-local date for reporting and relative dates.`;
  if (reportingDays === undefined) return today;
  // Use UTC only for calendar arithmetic so the machine's time zone and daylight saving cannot shift a day.
  const start = new Date(day);
  start.setUTCDate(start.getUTCDate() - reportingDays + 1);
  const period = `${start.toISOString().slice(0, 10)} through ${day}`;
  return `${today} Unless the user specifies another period, use ${period} inclusive for reports and comparisons.`;
}
