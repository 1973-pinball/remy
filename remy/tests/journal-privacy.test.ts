import test from 'node:test';
import assert from 'node:assert/strict';
import { ownedDeviceDrafts, claimUnassignedDeviceDrafts, deviceDraftReview } from '../lib/device-drafts';

const drafts = [
  { id: 'mine', ownerId: 'owner-a', data: { title: 'Synthetic owner A draft' } },
  { id: 'theirs', ownerId: 'owner-b', data: { title: 'Synthetic owner B draft' } },
  { id: 'anonymous', ownerId: null, data: { title: 'Synthetic unsigned draft' } },
  { id: 'legacy', data: { title: 'Synthetic legacy unsigned draft' } },
];

test('signed-out visitors cannot see device drafts, and signed-in owners see only their own', () => {
  assert.deepEqual(ownedDeviceDrafts(drafts, null), []);
  assert.deepEqual(ownedDeviceDrafts(drafts, 'owner-a').map(draft => draft.id), ['mine']);
  assert.deepEqual(ownedDeviceDrafts(drafts, 'owner-b').map(draft => draft.id), ['theirs']);
  assert.deepEqual(ownedDeviceDrafts(drafts, 'unrelated-owner'), []);
});

test('explicit claiming assigns only unassigned drafts and cannot run without a signed-in owner', () => {
  assert.throws(() => claimUnassignedDeviceDrafts(drafts, null), /Sign in/);
  const claimed = claimUnassignedDeviceDrafts(drafts, 'owner-a');
  assert.deepEqual(ownedDeviceDrafts(claimed, 'owner-a').map(draft => draft.id), ['mine', 'anonymous', 'legacy']);
  assert.equal(claimed.find(draft => draft.id === 'theirs')?.ownerId, 'owner-b');
  assert.equal(drafts.find(draft => draft.id === 'anonymous')?.ownerId, null);
});

test('hiding on sign-out retains owner drafts for later sign-in without exposing foreign content', () => {
  const stored = JSON.parse(JSON.stringify(drafts));
  assert.equal(ownedDeviceDrafts(stored, null).length, 0);
  assert.equal(stored.length, drafts.length);
  assert.deepEqual(ownedDeviceDrafts(stored, 'owner-a'), [drafts[0]]);
  assert.ok(!ownedDeviceDrafts(stored, 'owner-a').some(draft => draft.id === 'theirs' || draft.id === 'anonymous'));
});

test('offline food is reopened as review text instead of becoming an unclassified journal record', () => {
  assert.deepEqual(deviceDraftReview({ id: 'draft-1', localDate: '2026-12-27', text: 'Rice and beans' }), {
    kind: 'text', id: 'draft-1', localDate: '2026-12-27', text: 'Rice and beans',
  });
  const legacy = { title: 'Full serving notes', notes: 'Full serving notes', mealType: 'Dinner',
    mealTime: null, messageTime: '2026-12-27T15:00:00Z', confidence: 'unknown', workoutId: null,
    calories: null, protein: null, carbs: null, fat: null, fiber: null };
  assert.deepEqual(deviceDraftReview({ id: 'draft-2', localDate: '2026-12-27', data: legacy }), {
    kind: 'text', id: 'draft-2', localDate: '2026-12-27', text: 'Full serving notes',
  });
  assert.equal(deviceDraftReview({ id: 'draft-3', localDate: 'today', text: 'Food' }), null);
  assert.equal(deviceDraftReview({ id: 'draft-4', localDate: '2026-12-27', data: {} }), null);
  assert.equal(deviceDraftReview({ id: 'draft-5', localDate: '2026-12-27', revision: 3, text: 'Original meal is unavailable' }), null);
});

test('structured offline nutrition and its original record identity survive review', () => {
  const draft = {
    kind: 'meal', id: 'original-meal', revision: 7, localDate: '2026-12-27',
    data: { title: 'Rice and beans', notes: 'One serving', mealType: 'Dinner', mealTime: null,
      messageTime: null, confidence: 'label', workoutId: null, photoId: 'private-photo',
      calories: 350, protein: 13, carbs: 58, fat: 7, fiber: 9,
      etl: { beansG: 120, flexCalories: 10, runFuelCalories: 0 } },
  };
  assert.deepEqual(deviceDraftReview(draft), { ...draft, classified: true });
  const incomplete = { ...draft, data: { ...draft.data, etl: { beansG: 120, flexCalories: null } } };
  assert.deepEqual(deviceDraftReview(incomplete), { ...incomplete, classified: false });
});
