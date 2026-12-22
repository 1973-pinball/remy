import type { Entry, Meal } from './domain';

export type FoodReceipt = { id: string; saved?: Entry<Meal>; snapshotRecords?: readonly Entry<unknown>[]; updatedFromRevision?: number };

/** A refreshed journal is authoritative, including records omitted after deletion. */
export function reconcileFoodReceipts(receipts: FoodReceipt[], records: readonly Entry<unknown>[]): FoodReceipt[] {
  return receipts.map(receipt => receipt.saved && receipt.snapshotRecords !== records ? { id: receipt.id, updatedFromRevision: receipt.updatedFromRevision } : receipt);
}

/** Prefer the latest known revision; never present a known deletion as editable. */
export function latestFoodReceipt(receipt: FoodReceipt, records: readonly Entry<unknown>[]): Entry<Meal> | null {
  const current = records.find(record => record.id === receipt.id && record.kind === 'meal') as Entry<Meal> | undefined;
  if (current?.deleted || receipt.saved?.deleted) return null;
  if (!receipt.saved) return current ?? null;
  return current && current.revision >= receipt.saved.revision ? current : receipt.saved;
}

/** A rejected retry cannot disprove a write from an earlier uncertain attempt. */
export function foodLogDefinitelyRejected(status: number | undefined, retrySameRequest = false, hadUncertainAttempt = false): boolean {
  if (retrySameRequest || hadUncertainAttempt) return false;
  return status === 400 || status === 401 || status === 403 || status === 422;
}
