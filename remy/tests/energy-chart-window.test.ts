import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../lib/domain';
import { energyChartWindow, type EnergyPoint } from '../lib/energy-chart-window';
import { withRollingSevenDayNet } from '../lib/rolling-energy';

function point(date: string, overrides: Partial<EnergyPoint> = {}): EnergyPoint {
  return { date, calories: 1800, burnKcal: 2200, netKcal: -400, rollingNetKcal: -2800,
    weightLb: null, burnStatus: 'complete', foodSource: 'Saved food', ...overrides };
}

test('seven and thirty day windows include their end date and exactly their calendar-day count', () => {
  const source = Array.from({ length: 40 }, (_, index) => point(addDays('2026-11-14', index)));
  const seven = energyChartWindow(source, 7, '2026-12-21');
  assert.equal(seven.from, '2026-12-15'); assert.equal(seven.through, '2026-12-21'); assert.equal(seven.points.length, 7);
  assert.deepEqual(seven.points.map(row => row.date), Array.from({ length: 7 }, (_, index) => addDays('2026-12-15', index)));
  const thirty = energyChartWindow(source, 30, '2026-12-21');
  assert.equal(thirty.from, '2026-11-22'); assert.equal(thirty.through, '2026-12-21'); assert.equal(thirty.points.length, 30);
  assert.equal(thirty.points[0].date, thirty.from); assert.equal(thirty.points.at(-1)!.date, thirty.through);
});

test('calendar windows cross years, leap days and daylight-saving changes without missing or duplicated dates', () => {
  for (const [through, range, from] of [
    ['2027-01-03', 7, '2026-12-28'],
    ['2027-01-03', 30, '2026-12-05'],
    ['2024-03-03', 7, '2024-02-26'],
    ['2026-03-10', 7, '2026-03-04'],
    ['2026-11-03', 7, '2026-10-28'],
  ] as const) {
    const window = energyChartWindow([], range, through);
    assert.equal(window.from, from); assert.equal(window.through, through); assert.equal(window.points.length, range);
    assert.equal(new Set(window.points.map(row => row.date)).size, range);
    for (let index = 0; index < range; index++) assert.equal(window.points[index].date, addDays(from, index));
  }
});

test('cropping preserves the precomputed rolling value at the left edge rather than recalculating from the visible dates', () => {
  const complete = withRollingSevenDayNet(Array.from({ length: 14 }, (_, index) => point(addDays('2026-12-01', index), { netKcal: index - 10 })));
  const window = energyChartWindow(complete, 7, '2026-12-14');
  assert.equal(window.from, '2026-12-08');
  assert.equal(window.points[0].rollingNetKcal, complete[7].rollingNetKcal);
  assert.notEqual(window.points[0].rollingNetKcal, null);
  assert.equal(withRollingSevenDayNet(window.points)[0].rollingNetKcal, null, 'Recalculating after cropping would incorrectly erase this known value.');
  assert.deepEqual(window.points, complete.slice(7));
});

test('windows pad every missing date before, between and after saved records with unknowns, without carrying weight', () => {
  const source = [point('2026-12-18', { calories: 0, netKcal: 0, rollingNetKcal: 0, weightLb: 150, weightSource: 'Dated weigh-in' }),
    point('2026-12-20', { calories: null, burnKcal: null, netKcal: null, rollingNetKcal: null, burnStatus: 'partial', foodSource: 'No saved food for this date' })];
  const window = energyChartWindow(source, 7, '2026-12-22');
  assert.equal(window.points.length, 7);
  for (const date of ['2026-12-16', '2026-12-17', '2026-12-19', '2026-12-21', '2026-12-22']) {
    const row = window.points.find(row => row.date === date)!;
    assert.deepEqual(row, { date, calories: null, burnKcal: null, netKcal: null, rollingNetKcal: null,
      weightLb: null, burnStatus: 'missing', foodSource: 'No saved food for this date' });
  }
  assert.equal(window.points.find(row => row.date === '2026-12-18')!.calories, 0);
  assert.equal(window.points.find(row => row.date === '2026-12-18')!.rollingNetKcal, 0);
  assert.equal(window.points.find(row => row.date === '2026-12-20')!.burnStatus, 'partial');
  assert.equal(window.points.filter(row => row.weightLb !== null).length, 1);
});

test('All keeps complete history even when the selected date is older, without padding missing dates', () => {
  const source = [point('2026-12-22'), point('2026-08-06'), point('2026-12-21')];
  const window = energyChartWindow(source, 'all', '2026-10-01');
  assert.equal(window.from, '2026-08-06'); assert.equal(window.through, '2026-12-22'); assert.equal(window.points.length, 3);
  assert.deepEqual(window.points.map(row => row.date), ['2026-08-06', '2026-12-21', '2026-12-22']);
});

test('empty All reports the selected date with no invented records; numeric windows remain exactly sized', () => {
  assert.deepEqual(energyChartWindow([], 'all', '2026-12-22'), { from: '2026-12-22', through: '2026-12-22', points: [] });
  for (const range of [7, 30] as const) {
    const window = energyChartWindow([], range, '2026-12-22');
    assert.equal(window.points.length, range); assert.ok(window.points.every(row => row.calories === null && row.burnKcal === null && row.weightLb === null));
  }
});

test('window creation leaves input rows and their order untouched and returns independent row objects', () => {
  const source = [point('2026-12-22'), point('2026-12-21', { weightLb: 150, weightSource: 'Dated weigh-in' })];
  const before = structuredClone(source);
  for (const range of [7, 30, 'all'] as const) {
    const window = energyChartWindow(source, range, '2026-12-22');
    assert.deepEqual(source, before);
    window.points.find(row => row.date === '2026-12-21')!.calories = 999;
    assert.deepEqual(source, before);
  }
});
