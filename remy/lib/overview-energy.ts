import { localDate, ofKind, type Entry, type Recovery } from './domain';
import { recoveryContext } from './recovery-context';
import { projectCycleExertion } from './recovery-cycle';

/** The overview labels a WHOOP physiological period, so its total reflects
 * what is known now even when that period ended after the selected midnight.
 * Calendar-day history and coach projections retain their separate cutoffs. */
export function overviewCycle(entry: Entry<Recovery>, date: string, timezone: string, now: string) {
  const context = recoveryContext(entry, date, timezone, now);
  const nowMs = Date.parse(now), observedAt = Date.parse(entry.updatedAt);
  const observed = projectCycleExertion(entry.data, {
    selectedDayEnd: Number.POSITIVE_INFINITY, now,
    currentDay: Number.isFinite(nowMs) && localDate(now, timezone) === date,
    updatedAt: entry.updatedAt,
  });
  const knownSnapshot = Number.isFinite(nowMs) && Number.isFinite(observedAt) && observedAt <= nowMs;
  const knownEnergy = typeof entry.data.kilojoules === 'number' && Number.isFinite(entry.data.kilojoules) && entry.data.kilojoules >= 0;
  return {
    ...context, ...observed,
    expenditureKcal: knownSnapshot && knownEnergy ? observed.expenditureKcal : null,
    strain: knownSnapshot ? observed.strain : null,
  };
}

/** Preserve recovery selection. Without a recovery/sleep score, a unique sleep
 * attribution can still identify its energy period. Never sum cycle totals. */
export function overviewEnergy(
  records: Entry[], touchingCycles: Entry<Recovery>[], selectedRecoveryId: string | null,
  date: string, timezone: string, now: string,
) {
  const cycles = touchingCycles.map(entry => overviewCycle(entry, date, timezone, now));
  const selectedEntry = selectedRecoveryId ? ofKind<Recovery>(records, 'recovery').find(entry => entry.id === selectedRecoveryId) : undefined;
  const datedCycles = cycles.filter(cycle => cycle.recoveryDate === date &&
    (cycle.metricsScope === 'sleep-completed' || cycle.metricsScope === 'provisional-date'));
  const confirmed = datedCycles.filter(cycle => cycle.dateBasis === 'sleep-completion');
  const attributed = confirmed.length ? confirmed : datedCycles;
  const displayCycle = selectedEntry ? cycles.find(cycle => cycle.id === selectedEntry.id) ?? overviewCycle(selectedEntry, date, timezone, now)
    : attributed.length === 1 ? attributed[0] : cycles.length === 1 ? cycles[0] : null;
  return { cycles, displayCycle };
}
