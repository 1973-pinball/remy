import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyLoggedFood, isDedicatedRunFuel } from '../lib/food-logging';
import { mealSchema } from '../lib/validation';
import type { Meal } from '../lib/domain';

const food: Meal = {
  title: 'Maurten Drink Mix 320', mealType: 'Food', mealTime: null, messageTime: null,
  notes: '', confidence: 'label', workoutId: null,
  calories: 320, carbs: 80, protein: null, fat: null, fiber: null,
};

test('recognizes clear running-fuel products without a meal label', () => {
  for (const title of ['Maurten Drink Mix 320', 'Maurten carb mix', '2 Maurten Gel 100 CAF', '2 Maurten gels', 'Running gel', 'GU energy gel', 'SiS isotonic gel', 'PF 30 gel']) {
    assert.equal(isDedicatedRunFuel(title), true, title);
  }
  const logged = classifyLoggedFood(food);
  assert.equal(logged.mealType, 'Run fuel');
  assert.deepEqual(logged.etl, { runFuelCalories: 320, flexCalories: 0 });
  assert.equal(logged.calories, 320);
  assert.equal(logged.protein, null);
  assert.equal(logged.workoutId, null);
  assert.equal(food.etl, undefined, 'does not mutate the draft');
});

test('mixed meals and ordinary foods do not inherit the full fuel calories', () => {
  for (const title of ['Banana', 'Carb mix bowl', 'Hair gel', 'Breakfast without a running gel', 'Oatmeal and Maurten gel', 'Maurten Drink Mix 320 + sandwich', 'Maurten Drink Mix 320 / peanut butter crackers', 'Maurten gel peanut butter crackers', 'Smoothie made with Maurten carb mix']) {
    const meal = { ...food, title };
    assert.equal(isDedicatedRunFuel(title), false, title);
    assert.equal(classifyLoggedFood(meal), meal);
  }
});

test('keeps unknown calories and explicit classifications or run links', () => {
  const unknown = classifyLoggedFood({ ...food, calories: null });
  assert.equal(unknown.etl?.runFuelCalories, null);
  assert.equal(unknown.calories, null);
  const existing = classifyLoggedFood({ ...food, workoutId: 'existing-run', etl: { runFuelCalories: 100, flexCalories: 20 } });
  assert.deepEqual(existing.etl, { runFuelCalories: 100, flexCalories: 20 });
  assert.equal(existing.workoutId, 'existing-run');
});

test('generic Food entries and historical meal labels remain valid', () => {
  for (const mealType of ['Food', 'Breakfast', 'Lunch', 'Dinner', 'Snack', 'Run fuel']) {
    assert.equal(mealSchema.parse({ ...food, mealType }).mealType, mealType);
  }
});
