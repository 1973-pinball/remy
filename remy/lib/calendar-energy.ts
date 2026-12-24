import { dayBounds, localDate, ofKind, profileOf, type Entry, type Recovery } from './domain';

export type BurnStatus = 'complete' | 'partial' | 'overlap' | 'missing';
export type Cycle = {id: string; start: number; end: number; kcal: number};
const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** Retain completed source periods unchanged. Only scored WHOOP cycles qualify. */
export function completedCycles(records: Entry[], from: string, through: string, now: string, timezone: string): Cycle[] {
  const windowStart = Date.parse(dayBounds(from, timezone).start), windowEnd = Date.parse(dayBounds(through, timezone).end), nowMs = Date.parse(now);
  return ofKind<Recovery>(records, 'recovery').filter(entry => entry.source === 'whoop').flatMap(entry => {
    const start = Date.parse(entry.data.start), end = entry.data.end === null ? NaN : Date.parse(entry.data.end);
    return entry.data.scoreState === 'SCORED' && finite(entry.data.kilojoules) && Number.isFinite(start) && Number.isFinite(end)
      && end > start && end <= nowMs && start < windowEnd && end > windowStart
      ? [{id: entry.id, start, end, kcal: entry.data.kilojoules / 4.184}] : [];
  });
}

/** Uniform elapsed-time allocation, not measured hourly energy. Reject gaps and overlaps. */
export function burnForDay(cycles: Cycle[], start: number, end: number) {
  const segments = cycles.filter(cycle => cycle.start < end && cycle.end > start)
    .map(cycle => ({start: Math.max(start, cycle.start), end: Math.min(end, cycle.end), cycle}))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.cycle.id.localeCompare(b.cycle.id));
  let covered = 0, cursor = start, overlap = false, kcal = 0;
  for (const segment of segments) {
    if (segment.start < cursor) overlap = true;
    covered += Math.max(0, segment.end - Math.max(cursor, segment.start));
    cursor = Math.max(cursor, segment.end);
    kcal += segment.cycle.kcal * (segment.end - segment.start) / (segment.cycle.end - segment.cycle.start);
  }
  const status: BurnStatus = overlap ? 'overlap' : end > start && covered === end - start ? 'complete' : covered > 0 ? 'partial' : 'missing';
  return {burnKcal: status === 'complete' ? kcal : null, burnStatus: status, burnCoveredHours: covered / 3_600_000, hours: (end - start) / 3_600_000};
}

/** For current dates only, include an unfinished cycle through its last saved
 * observation. Never extrapolate to now or midnight, nor use open totals as
 * final historical-day values. A complete interval from midnight is required. */
export function calendarDayEnergy(records: Entry[], date: string, now = new Date().toISOString()) {
  const timezone = profileOf(records).timezone;
  const bounds = dayBounds(date, timezone), start = Date.parse(bounds.start), midnightEnd = Date.parse(bounds.end), nowMs = Date.parse(now);
  const today = localDate(now, timezone) === date;
  const cycles = completedCycles(records, date, date, now, timezone);
  if (today) {
    for (const entry of ofKind<Recovery>(records, 'recovery')) {
      const data = entry.data, cycleStart = Date.parse(data.start), observed = Date.parse(entry.updatedAt);
      if (entry.source !== 'whoop' || data.end !== null || data.scoreState !== 'SCORED' || !finite(data.kilojoules)
        || !Number.isFinite(cycleStart) || !Number.isFinite(observed) || observed > nowMs || observed <= cycleStart || observed <= start || cycleStart >= midnightEnd) continue;
      cycles.push({id: entry.id, start: cycleStart, end: observed, kcal: data.kilojoules / 4.184});
    }
  }
  const end = today ? Math.max(start, ...cycles.map(cycle => Math.min(cycle.end, midnightEnd, nowMs))) : midnightEnd;
  const {burnStatus, ...result} = burnForDay(cycles, start, end);
  return {
    ...result, burnKcal: result.burnKcal === null ? null : Math.round(result.burnKcal),
    status: burnStatus === 'complete' ? (today ? 'in-progress' as const : 'complete' as const) : burnStatus,
    periodStart: bounds.start, asOf: result.burnKcal === null ? null : new Date(end).toISOString(),
    timezone, estimated: true as const,
    method: 'WHOOP cycle energy allocated uniformly by elapsed time to local calendar dates; not measured hourly expenditure. No exercise calories added.',
  };
}
