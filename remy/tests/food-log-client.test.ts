import test from 'node:test';
import assert from 'node:assert/strict';
import type { Entry, Meal } from '../lib/domain';
import { foodLogDefinitelyRejected, latestFoodReceipt, reconcileFoodReceipts } from '../lib/food-log-client';

const saved: Entry<Meal> = {
  id: 'food-1', kind: 'meal', localDate: '2026-12-22', source: 'manual', sourceId: 'food-1', revision: 1,
  updatedAt: '2026-12-22T12:00:00Z', data: {
    title: 'Oats', mealType: 'Food', mealTime: null, messageTime: null, notes: '', confidence: 'estimate',
    workoutId: null, calories: 300, carbs: 50, protein: null, fat: null, fiber: null,
  },
};

test('food receipts use newer journal revisions and omit deleted food', () => {
  const newer = { ...saved, revision: 2, data: { ...saved.data, calories: 400 } };
  assert.equal(latestFoodReceipt({ id: saved.id, saved }, [newer]), newer);
  assert.equal(latestFoodReceipt({ id: saved.id, saved: newer }, [saved]), newer);
  assert.equal(latestFoodReceipt({ id: saved.id, saved }, [{ ...newer, deleted: true }]), null);
});

test('a manual offline draft is not presented as saved until it is in journal records', () => {
  assert.equal(latestFoodReceipt({ id: saved.id }, []), null);
  assert.equal(latestFoodReceipt({ id: saved.id }, [saved]), saved);
  assert.equal(latestFoodReceipt({ id: saved.id, saved }, []), saved);
});

test('a refreshed journal omission retires the saved snapshot after deletion or undo', () => {
  const before: Entry[] = [];
  const receipt = { id: saved.id, saved, snapshotRecords: before };
  assert.equal(reconcileFoodReceipts([receipt], before)[0], receipt);
  const refreshed: Entry[] = [];
  const reconciled = reconcileFoodReceipts([receipt], refreshed)[0];
  assert.equal(latestFoodReceipt(reconciled, refreshed), null);
});

test('uncertain attempts retain the same identity even if a later retry is rejected', () => {
  for (const status of [undefined, 409, 429, 500, 502, 503, 504]) assert.equal(foodLogDefinitelyRejected(status), false);
  for (const status of [400, 401, 403, 422]) {
    assert.equal(foodLogDefinitelyRejected(status), true);
    assert.equal(foodLogDefinitelyRejected(status, true), false);
    assert.equal(foodLogDefinitelyRejected(status, false, true), false);
  }
});
