import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewCycle, overviewEnergy } from '../lib/overview-energy';
import { recoveryContext, recoveryForDate } from '../lib/recovery-context';
import { dailyEnergyHistory } from '../lib/thirty-day-summary';
import { summarize, type Entry, type Recovery } from '../lib/domain';

const zone = 'America/New_York', date = '2026-12-21', now = '2026-12-22T14:00:00Z';
const cycle = (id: string, changes: Partial<Recovery & { sleepEnd: string }> = {}): Entry<Recovery> => ({
  id, kind: 'recovery', localDate: date, source: 'whoop', sourceId: id, revision: 1, updatedAt: now,
  data: { start: '2026-12-21T05:17:00Z', end: '2026-12-22T05:09:00Z', scoreState: 'SCORED', kilojoules: 8368,
    recovery: 70, hrv: 60, restingHr: 50, sleepHours: 7.5, strain: 12, sleepEnd: '2026-12-21T12:00:00Z', ...changes } as Recovery,
});
const recordsOf = (...entries: Entry<Recovery>[]) => entries as unknown as Entry[];

test('overview shows a known completed cycle ending after selected midnight without relaxing historical cutoffs', () => {
  const entry = cycle('crossing'), records = recordsOf(entry), before = structuredClone(records);
  const summary = summarize(records, date, { now }), recovery = recoveryForDate(records, date, zone, now).selected!;
  const calendarBurn = dailyEnergyHistory(records, date, '2026-12-22', now);
  const result = overviewEnergy(records, summary.recovery, recovery.id, date, zone, now);
  assert.equal(result.displayCycle?.expenditureKcal, 2000);
  assert.equal(result.displayCycle?.cycleMetricsScope, 'completed-cycle');
  assert.equal(result.displayCycle?.end, '2026-12-22T05:09:00.000Z');
  assert.equal(result.displayCycle?.recovery, recovery.recovery);
  assert.equal(result.displayCycle?.sleepHours, recovery.sleepHours);
  assert.match(result.displayCycle!.expenditurePeriod, /Full WHOOP physiological cycle; not calendar-day/);
  assert.equal(recovery.expenditureKcal, null);
  assert.equal(recoveryContext(entry, date, zone, now).expenditureKcal, null);
  assert.equal(summary.expenditure[0].kcal, null);
  assert.deepEqual(dailyEnergyHistory(records, date, '2026-12-22', now), calendarBurn);
  assert.deepEqual(records, before);
});

test('current open cycle stays an in-progress estimate, while historical unfinished cycles remain unknown', () => {
  const current = cycle('open', { start: '2026-12-22T05:09:00Z', end: null, sleepEnd: '2026-12-22T12:00:00Z' });
  const result = overviewCycle(current, '2026-12-22', zone, now);
  assert.equal(result.expenditureKcal, 2000); assert.equal(result.cycleMetricsScope, 'ongoing-cycle');
  assert.match(result.expenditurePeriod, /Ongoing.*current recorded estimate/);
  assert.equal(result.cycleMetricsAsOf, '2026-12-22T14:00:00.000Z');
  const historical = overviewCycle(cycle('unfinished', { end: null }), date, zone, now);
  assert.equal(historical.expenditureKcal, null); assert.equal(historical.cycleMetricsScope, 'after-selected-period');
});

test('future or invalid periods, future snapshots and unavailable scores do not become known burn totals', () => {
  const unknown = [
    cycle('future-end', { end: '2026-12-23T05:00:00Z' }),
    cycle('future-start', { start: '2026-12-23T05:00:00Z', end: null }),
    cycle('invalid-start', { start: 'not a timestamp' }),
    cycle('invalid-end', { end: 'not a timestamp' }),
    cycle('reversed', { end: '2026-12-21T05:00:00Z' }),
    cycle('zero-length', { end: '2026-12-21T05:17:00Z' }),
    cycle('unscored', { scoreState: 'PENDING_SCORE' }),
    cycle('unknown-score', { scoreState: '' }),
    cycle('unknown-energy', { kilojoules: null }),
    cycle('negative-energy', { kilojoules: -0.1 }),
    cycle('invalid-energy', { kilojoules: Infinity }),
    { ...cycle('future-snapshot'), updatedAt: '2026-12-23T14:00:00Z' },
    { ...cycle('invalid-snapshot'), updatedAt: 'not a timestamp' },
  ];
  for (const entry of unknown) assert.equal(overviewCycle(entry, date, zone, now).expenditureKcal, null, entry.id);
  assert.equal(overviewCycle(cycle('bad-clock'), date, zone, 'not a timestamp').expenditureKcal, null);
});

test('daylight-saving periods retain their actual timestamps and full cycle energy', () => {
  const entry = { ...cycle('dst', { start: '2026-11-01T04:36:00Z', end: '2026-11-02T05:29:00Z', sleepEnd: '2026-11-01T12:55:00Z' }), updatedAt: '2026-11-02T15:00:00Z' };
  const result = overviewCycle(entry, '2026-11-01', zone, '2026-11-02T15:00:00Z');
  assert.equal(result.expenditureKcal, 2000); assert.equal(result.cycleMetricsScope, 'completed-cycle');
  assert.match(result.localStart!, /2026-11-01 00:36:00 GMT[-−]4/);
  assert.match(result.localEnd!, /2026-11-02 00:29:00 GMT[-−]5/);
  assert.equal(recoveryContext(entry, '2026-11-01', zone, '2026-11-02T15:00:00Z').expenditureKcal, null);
});

test('multiple touching cycles retain recovery selection and separate totals without a summed fallback', () => {
  const previous = cycle('previous', { start: '2026-12-20T05:00:00Z', end: '2026-12-21T05:17:00Z', sleepEnd: '2026-12-20T12:00:00Z', kilojoules: 4184 });
  const selected = cycle('selected'), records = recordsOf(previous, selected);
  const summary = summarize(records, date, { now }), recovery = recoveryForDate(records, date, zone, now).selected!;
  assert.equal(recovery.id, 'selected');
  const result = overviewEnergy(records, summary.recovery, recovery.id, date, zone, now);
  assert.equal(result.cycles.length, 2); assert.deepEqual(result.cycles.map(row => row.expenditureKcal), [1000, 2000]);
  assert.equal(result.displayCycle?.id, 'selected'); assert.equal(result.displayCycle?.expenditureKcal, 2000);
  assert.equal(overviewEnergy(records, summary.recovery, null, date, zone, now).displayCycle?.id, 'selected');
  assert.equal(overviewEnergy(recordsOf(selected), [selected], null, date, zone, now).displayCycle?.id, 'selected');
});

test('unique sleep attribution identifies burn without recovery scores, while ambiguous cycles stay separate', () => {
  const previous = cycle('previous', { start: '2026-12-20T05:00:00Z', end: '2026-12-21T05:17:00Z', sleepEnd: '2026-12-20T12:00:00Z', recovery: null, sleepHours: null });
  const selected = cycle('selected', { recovery: null, sleepHours: null }), records = recordsOf(previous, selected);
  const summary = summarize(records, date, { now });
  assert.equal(recoveryForDate(records, date, zone, now).selected, null);
  const unique = overviewEnergy(records, summary.recovery, null, date, zone, now);
  assert.equal(unique.displayCycle?.id, 'selected'); assert.equal(unique.displayCycle?.expenditureKcal, 2000);
  assert.equal(unique.displayCycle?.recovery, null); assert.equal(unique.displayCycle?.sleepHours, null);
  const another = cycle('another', { sleepEnd: '2026-12-21T13:00:00Z', recovery: null, sleepHours: null });
  const ambiguousRecords = recordsOf(previous, selected, another);
  const ambiguous = overviewEnergy(ambiguousRecords, [previous, selected, another], null, date, zone, now);
  assert.equal(ambiguous.displayCycle, null); assert.equal(ambiguous.cycles.length, 3);
  // An explicit recovery selection always wins over this display fallback.
  assert.equal(overviewEnergy(ambiguousRecords, [previous, selected, another], 'selected', date, zone, now).displayCycle?.id, 'selected');
});
