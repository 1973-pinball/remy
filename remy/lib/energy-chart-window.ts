import { addDays } from './domain';

export type EnergyPoint = {
  date: string;
  calories: number | null;
  burnKcal: number | null;
  netKcal: number | null;
  rollingNetKcal: number | null;
  weightLb: number | null;
  burnStatus: string;
  foodSource: string;
  weightSource?: string;
};
export type EnergyChartRange = 7 | 30 | 'all';

/** Crop already-calculated history. Rolling totals retain the six preceding
 * dates outside this view; missing days and weights are never filled forward. */
export function energyChartWindow(points: readonly EnergyPoint[], range: EnergyChartRange, through: string): {
  points: EnergyPoint[]; from: string; through: string;
} {
  if (range === 'all') {
    const history = points.map(point => ({ ...point })).sort((a, b) => a.date.localeCompare(b.date));
    return { points: history, from: history[0]?.date ?? through, through: history.at(-1)?.date ?? through };
  }
  const from = addDays(through, 1 - range), byDate = new Map(points.map(point => [point.date, point]));
  return {
    from, through,
    points: Array.from({ length: range }, (_, index) => {
      const date = addDays(from, index), saved = byDate.get(date);
      return saved ? { ...saved } : {
        date, calories: null, burnKcal: null, netKcal: null, rollingNetKcal: null,
        weightLb: null, burnStatus: 'missing', foodSource: 'No saved food for this date',
      };
    }),
  };
}
