import test from 'node:test';
import assert from 'node:assert/strict';
import { logFood } from '../lib/food-log-service';
import { coachOutputSchema, coachRequestSchema, type CoachOutput, type CoachRequest } from '../lib/coach-model';
import { sendCoach, type CoachStore } from '../lib/coach-service';
import { nutritionHistory } from '../lib/nutrition-history';
import type { Entry, Meal } from '../lib/domain';
import type { OperationGuard, SaveInput } from '../lib/store';

const owner = '10000000-0000-4000-8000-000000000000';
const otherOwner = '20000000-0000-4000-8000-000000000000';
const id = '10000000-0000-4000-8000-000000000001';
const date = '2026-10-20', now = `${date}T16:00:00.000Z`;
const mealId = (index = 0) => `coach-meal:${id}:${index}`;
const photo = { mimeType: 'image/png' as const, base64: Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]).toString('base64') };
const meal: Meal = { title: 'Bean bowl', mealType: 'Lunch', mealTime: null, messageTime: null, confidence: 'estimate',
  notes: 'Synthetic estimate', workoutId: null, calories: 500, protein: 25, carbs: 70, fat: 12, fiber: 8, etl: { beansG: 200, flexCalories: 0, runFuelCalories: 0 } };
const input = (overrides: Partial<CoachRequest> = {}) => coachRequestSchema.parse({ id, date, message: 'I ate a bean bowl.', style: 'short', consent: true, ...overrides });
function draft(overrides: Partial<CoachOutput['drafts'][number]> = {}): CoachOutput['drafts'][number] {
  const { confidence: _confidence, messageTime: _messageTime, ...data } = meal;
  return coachOutputSchema.parse({ text: 'Food estimate.', drafts: [{ action: 'add', targetId: null, date, meal: data, assumptions: ['Synthetic portion.'], ...overrides }] }).drafts[0];
}
const output = (drafts = [draft()]): CoachOutput => ({ text: 'Food estimate.', drafts });
function harness(initial: Entry[] = []) {
  const journals = new Map<string, Map<string, Entry>>([[owner, new Map(initial.map(row => [row.id, structuredClone(row)]))]]);
  const generations = new Map<string, number>();
  const locks = new Map<string, string>();
  const files = new Map<string, string>();
  const commits: SaveInput[][] = [];
  const hooks: { beforeBatch?: (writes: SaveInput[]) => void; afterBatch?: (writes: SaveInput[]) => void } = {};
  let calls = 0, uploads = 0;
  const rows = (user = owner) => { if (!journals.has(user)) journals.set(user, new Map()); return journals.get(user)!; };
  const guard = (user = owner): OperationGuard => ({ generation: generations.get(user) ?? 1 });
  function apply(user: string, target: Map<string, Entry>, write: SaveInput) {
    if (write.guard?.generation !== guard(user).generation) throw Object.assign(new Error('Journal generation changed'), { status: 409 });
    const recordId = write.id!, previous = target.get(recordId);
    if (write.expectedRevision !== undefined && previous?.revision !== write.expectedRevision) throw Object.assign(new Error('Revision conflict'), { status: 409 });
    const row: Entry = { id: recordId, kind: write.kind, localDate: write.localDate, source: 'test', sourceId: recordId,
      revision: (previous?.revision ?? 0) + 1, updatedAt: now, data: structuredClone(write.data) as Record<string, unknown>, deleted: !!write.deleted };
    target.set(recordId, row);
    return { entry: structuredClone(row), duplicate: false };
  }
  const store: CoachStore = {
    getEntry: async (user, recordId) => structuredClone(rows(user).get(recordId) ?? null),
    listEntries: async user => [...rows(user).values()].filter(row => !row.deleted).map(row => structuredClone(row)),
    saveEntry: async (user, write) => { const result = apply(user, rows(user), write); commits.push([structuredClone(write)]); return result; },
    saveEntries: async (user, writes) => {
      hooks.beforeBatch?.(writes);
      const staged = new Map([...rows(user)].map(([recordId, row]) => [recordId, structuredClone(row)]));
      for (const write of writes) apply(user, staged, write);
      journals.set(user, staged); commits.push(structuredClone(writes));
      hooks.afterBatch?.(writes);
    },
    acquireRefreshLock: async (user, name) => { const key = `${user}:${name}`; if (locks.has(key)) return null; locks.set(key, 'token'); return 'token'; },
    releaseRefreshLock: async (user, name) => { locks.delete(`${user}:${name}`); },
    saveMealPhoto: async (user, proposalId, image, generation) => {
      if (guard(user).generation !== generation.generation) throw new Error('Journal generation changed');
      uploads++; const path = `${user}/${generation.generation}/meal-photos/${proposalId}.png`; files.set(path, image.base64); return path;
    },
    removeMealPhoto: async (_user, path) => { files.delete(path); },
  };
  let response = output();
  const generate = async () => { calls++; return { output: response, model: 'synthetic' }; };
  const log = (request = input(), user = owner, generation = guard(user)) => logFood(user, request, generation, store, generate, now);
  const reset = (user = owner) => { generations.set(user, guard(user).generation + 1); journals.set(user, new Map()); };
  const revise = (recordId: string, data: Record<string, unknown>, deleted = false) => {
    const previous = rows().get(recordId)!; rows().set(recordId, { ...previous, data, deleted, revision: previous.revision + 1 });
  };
  return { store, rows, guard, hooks, commits, files, log, generate, reset, revise,
    output: (value: CoachOutput) => { response = value; }, calls: () => calls, uploads: () => uploads };
}

test('a submitted description saves new food immediately and replays without another generation or meal write', async () => {
  const h = harness();
  const first = await h.log(), replay = await h.log();
  assert.equal(first.status, 'saved'); assert.equal(first.meals.length, 1);
  assert.equal(first.meals[0].data.mealType, 'Food'); assert.equal(first.meals[0].data.confidence, 'estimate');
  const classified = nutritionHistory(first.meals as unknown as Entry[], date, 1)[0];
  assert.equal(classified.shareStatus, 'known'); assert.equal(classified.etlPercent, 100);
  assert.equal(first.meals[0].localDate, date); assert.deepEqual(replay, first); assert.equal(h.calls(), 1);
  assert.equal(h.commits.flat().filter(write => write.kind === 'meal').length, 1);
});

test('retry preserves later corrections and deletions instead of applying the original estimate again', async () => {
  const h = harness(); await h.log();
  h.revise(mealId(), { ...h.rows().get(mealId())!.data, calories: 350 });
  assert.equal((await h.log()).meals[0].data.calories, 350);
  h.revise(mealId(), h.rows().get(mealId())!.data, true);
  const replay = await h.log();
  assert.equal(replay.status, 'saved'); assert.deepEqual(replay.meals, []);
  assert.equal(h.rows().get(mealId())!.deleted, true); assert.equal(h.calls(), 1);
});

test('a lost generation-save response resumes its durable estimate without a paid regeneration', async () => {
  const h = harness();
  h.hooks.afterBatch = writes => { if (writes.some(write => write.kind === 'message')) { delete h.hooks.afterBatch; throw new Error('Lost reply response'); } };
  await assert.rejects(h.log(), /Lost reply/);
  assert.equal(h.rows().has(mealId()), false);
  assert.equal((await h.log()).meals.length, 1); assert.equal(h.calls(), 1);
});

test('a lost committed meal response keeps its photo and retry does not duplicate either', async () => {
  const h = harness();
  h.hooks.afterBatch = writes => { if (writes.some(write => write.kind === 'meal')) { delete h.hooks.afterBatch; throw new Error('Lost meal response'); } };
  await assert.rejects(h.log(input({ image: photo })), /Lost meal/);
  assert.equal(h.files.size, 1);
  const replay = await h.log(input({ image: photo }));
  assert.equal(replay.meals.length, 1); assert.equal(h.uploads(), 1); assert.equal(h.calls(), 1);
  assert.equal(h.commits.flat().filter(write => write.kind === 'meal').length, 1);
});

test('partial multiple-food retries resume remaining saves and preserve a correction to the first meal', async () => {
  const h = harness(); h.output(output([draft(), draft({ meal: { ...draft().meal, title: 'Banana' } })]));
  h.hooks.beforeBatch = writes => { if (writes.some(write => write.id === mealId(1))) { delete h.hooks.beforeBatch; throw new Error('Second meal storage failed'); } };
  await assert.rejects(h.log(), /Second meal/);
  assert.ok(h.rows().has(mealId())); assert.equal(h.rows().has(mealId(1)), false);
  h.revise(mealId(), { ...h.rows().get(mealId())!.data, calories: 375 });
  const replay = await h.log();
  assert.equal(replay.meals.length, 2); assert.equal(replay.meals[0].data.calories, 375); assert.equal(h.calls(), 1);
  assert.equal(h.commits.flat().filter(write => write.kind === 'meal').length, 2);
});

test('corrections and mixed add/update outputs save no meals and replay the durable needs-info result', async () => {
  for (const drafts of [[draft({ action: 'update', targetId: 'old-meal' })], [draft(), draft({ action: 'update', targetId: 'old-meal' })], [draft({ targetId: 'old-meal' })]]) {
    const h = harness(); h.output(output(drafts));
    const result = await h.log();
    assert.equal(result.status, 'needs-info'); assert.deepEqual(result.meals, []); assert.match(result.message, /edit button/);
    assert.deepEqual(await h.log(), result); assert.equal(h.calls(), 1);
    assert.equal(h.commits.flat().filter(write => write.kind === 'meal' || write.kind === 'proposal').length, 0);
  }
});

test('ambiguous no-draft output asks for information and writes no meals', async () => {
  const h = harness(); h.output({ text: 'What food did you eat?', drafts: [] });
  assert.deepEqual(await h.log(), { status: 'needs-info', meals: [], message: 'What food did you eat?' });
  await h.log(); assert.equal(h.calls(), 1); assert.equal(h.commits.flat().some(write => write.kind === 'meal'), false);
});

test('explicit selected date overrides inferred date and time; dedicated fuel is classified and photo is retained', async () => {
  const h = harness(); h.output(output([draft({ date: '2026-10-19', meal: { ...draft().meal,
    title: 'Maurten gel 100', mealTime: '2026-10-19T14:00:00Z', calories: 100, etl: { flexCalories: 0, runFuelCalories: 0 } } })]));
  const result = await h.log(input({ image: photo }));
  const saved = result.meals[0];
  assert.equal(saved.localDate, date); assert.equal(saved.data.mealTime, null);
  assert.equal(saved.data.mealType, 'Run fuel'); assert.equal(saved.data.etl?.runFuelCalories, 100); assert.equal(saved.data.etl?.flexCalories, 0);
  assert.ok(saved.data.photoId); assert.equal(h.files.get(saved.data.photoId!), photo.base64);
  assert.equal(JSON.stringify([...h.rows().values()]).includes(photo.base64), false);
});

test('selected-date times remain intact and changed retry payloads cannot create another meal', async () => {
  const h = harness(); h.output(output([draft({ meal: { ...draft().meal, mealTime: `${date}T15:00:00Z` } })]));
  assert.equal((await h.log()).meals[0].data.mealTime, `${date}T15:00:00Z`);
  for (const change of [{ message: 'Different food' }, { date: '2026-10-19' }, { image: photo }]) await assert.rejects(h.log(input(change)), /different message/);
  assert.equal(h.calls(), 1); assert.equal(h.commits.flat().filter(write => write.kind === 'meal').length, 1);
});

test('explicit valid running-fuel classification survives even when the product is outside the title recognizer', async () => {
  const h = harness(); h.output(output([draft({ meal: { ...draft().meal, title: 'SIS Beta Fuel drink', mealType: 'Run fuel', calories: 320, etl: { runFuelCalories: 320, flexCalories: 0 } } })]));
  const result = await h.log();
  assert.equal(result.meals[0].data.mealType, 'Run fuel'); assert.equal(result.meals[0].data.etl?.runFuelCalories, 320);
  const generic = harness(); generic.output(output([draft({ meal: { ...draft().meal, mealType: 'Run fuel', etl: { flexCalories: 0, runFuelCalories: 0 } } })]));
  assert.equal((await generic.log()).meals[0].data.mealType, 'Food');
});

test('request IDs remain tenant scoped and an in-flight journal reset cannot resurrect food', async () => {
  const h = harness();
  await h.log(); await h.log(input(), otherOwner);
  assert.equal(h.calls(), 2); assert.equal(h.rows().get(mealId())!.revision, 1); assert.equal(h.rows(otherOwner).get(mealId())!.revision, 1);
  const interrupted = harness();
  interrupted.hooks.beforeBatch = writes => { if (writes.some(write => write.kind === 'meal')) { delete interrupted.hooks.beforeBatch; interrupted.reset(); } };
  await assert.rejects(interrupted.log(), /generation changed/);
  assert.equal(interrupted.rows().size, 0);
});

test('preflight rejects missing or dismissed proposals before any remaining food is saved', async () => {
  for (const missing of [true, false]) {
    const h = harness(); h.output(output([draft(), draft()]));
    await sendCoach(owner, input(), h.guard(), h.store, h.generate, now);
    const proposalId = `coach-proposal:${id}:1`, previous = h.rows().get(proposalId)!;
    h.revise(proposalId, { ...previous.data, status: 'dismissed' }, missing);
    await assert.rejects(h.log(), /no longer available|dismissed/);
    assert.equal(h.commits.flat().some(write => write.kind === 'meal'), false);
  }
});
