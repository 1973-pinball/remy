import type { Meal } from './domain';

/** Recognize dedicated sports products, without treating a mixed meal as all fuel. */
export function isDedicatedRunFuel(title: string): boolean {
  const text = title.toLowerCase().replace(/[–—-]/g, ' ').replace(/\s+/g, ' ').trim();
  const product = /\b(?:maurten\s+(?:(?:carb(?:ohydrate)?|drink)\s+mix|gels?)|(?:running|energy|sports?|carb(?:ohydrate)?)\s+gels?|(?:gu|sis|science in sport|precision(?: fuel)?|pf)\s+(?:(?:energy|isotonic|beta fuel)\s+)?(?:\d+\s+)?gels?)\b/.exec(text);
  if (!product) return false;
  // Food descriptions can mention fuel alongside a meal. In that case its share
  // of calories must come from the estimate or a supplied value, never the total.
  const remainder = `${text.slice(0, product.index)} ${text.slice(product.index + product[0].length)}`
    .replace(/\bwith caffeine\b/g, '').replace(/[()]/g, ' ').trim();
  // Accept only quantities and familiar product qualifiers around the name.
  // Unknown words or separators leave mixed-food classification to the estimate.
  return remainder.split(/\s+/).filter(Boolean).every(token =>
    /^(?:\d+(?:\.\d+)?(?:g|mg|ml|l|kcal|x)?|x|a|an|one|two|three|caf|caffeine|caffeinated|uncaffeinated|packet|packets|sachet|sachets|serving|servings|bottle|bottles|g|mg|ml|l|kcal)$/.test(token));
}

/** Keep recorded nutrition intact; derive fuel only for an unambiguous product. */
export function classifyLoggedFood(meal: Meal): Meal {
  if (!isDedicatedRunFuel(meal.title)) return meal;
  const etl = { ...meal.etl };
  if ((etl.runFuelCalories == null || etl.runFuelCalories === 0) && !(etl.flexCalories != null && etl.flexCalories > 0)) {
    etl.runFuelCalories = meal.calories;
    etl.flexCalories ??= 0;
  }
  return { ...meal, mealType: 'Run fuel', etl };
}
