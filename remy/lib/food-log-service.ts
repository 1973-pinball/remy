import { localDate, type Entry, type Meal } from './domain';
import { classifyLoggedFood } from './food-logging';
import { classifiedMealSchema } from './validation';
import { decideCoach, sendCoach, type CoachStore } from './coach-service';
import type { CoachRequest } from './coach-model';
import type { OperationGuard } from './store';

export type FoodLogResult = {
  status: 'saved' | 'needs-info';
  meals: Entry<Meal>[];
  message: string;
};
const addOnlyMessage = 'Describe the new food you ate. To change an existing entry, use its edit button in your food journal.';
const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });
function classifyFood(meal: Meal) {
  const fuel = meal.etl?.runFuelCalories;
  const explicitFuel = meal.mealType === 'Run fuel' && typeof fuel === 'number' && Number.isFinite(fuel) && fuel > 0
    && typeof meal.calories === 'number' && Number.isFinite(meal.calories) && fuel <= meal.calories;
  const classified = classifiedMealSchema.parse(classifyLoggedFood({ ...meal, mealType: explicitFuel ? 'Run fuel' : 'Food' }));
  return { ...classified, etl: classified.etl ?? {} };
}

/** A submitted food description authorizes new meals only. The coach's durable
 * request/reply and proposal decisions provide resumable, idempotent saves. */
export async function logFood(
  owner: string, input: CoachRequest, guard: OperationGuard, store: CoachStore,
  generate: Parameters<typeof sendCoach>[4], now = new Date().toISOString(),
): Promise<FoodLogResult> {
  const reply = await sendCoach(owner, input, guard, store, async (request, context) => {
    const generated = await generate(request, context);
    // Reject the entire result before persisting any actionable proposals. A
    // mixed add/correction response must not partially log the new food.
    if (generated.output.drafts.some(draft => draft.action !== 'add' || draft.targetId !== null)) {
      return { ...generated, output: { text: addOnlyMessage, drafts: [] } };
    }
    return { ...generated, output: { ...generated.output, drafts: generated.output.drafts.map(draft => ({
      ...draft,
      date: input.date,
      meal: classifyFood({
        ...draft.meal,
        // The explicit date picker wins over dates inferred from prose/photos.
        // Keep a supplied time only when it agrees with that selected date.
        mealTime: draft.meal.mealTime && localDate(draft.meal.mealTime, context.timezone) === input.date ? draft.meal.mealTime : null,
        confidence: 'estimate', messageTime: now,
      }),
    })) } };
  }, now);

  const expectedIds = reply.message.data.proposalIds ?? [];
  if (expectedIds.length !== reply.proposals.length || new Set(expectedIds).size !== expectedIds.length)
    throw conflict('Part of this food estimate is no longer available. Refresh your journal before continuing.');
  if (!reply.proposals.length) return { status: 'needs-info', meals: [], message: reply.message.data.text };
  // Recheck saved output too: the same request ID may have originated in the
  // coach, or a previous request may have saved only some of its proposals.
  if (reply.proposals.some(proposal => proposal.data.action !== 'add' || proposal.data.targetId !== null))
    return { status: 'needs-info', meals: [], message: addOnlyMessage };
  for (const proposal of reply.proposals) {
    if (proposal.data.generation !== guard.generation)
      throw conflict('The journal was reset after this estimate. Start a new food log.');
    if (proposal.data.status === 'dismissed')
      throw conflict('This food estimate was dismissed in another session. Refresh your journal before continuing.');
  }

  const meals: Entry<Meal>[] = [];
  for (const proposal of reply.proposals) {
    const result = await decideCoach(owner, {
      id: proposal.id, revision: proposal.revision, decision: 'save', date: input.date,
      meal: classifyFood({ ...proposal.data.meal,
        mealTime: proposal.data.date === input.date ? proposal.data.meal.mealTime : null }),
      ...(input.image ? { image: input.image } : {}),
    }, guard, store);
    // decideCoach replays the current meal without rewriting edits, and returns
    // null for a subsequently deleted meal instead of resurrecting it.
    if (result.meal && result.meal.kind === 'meal' && !result.meal.deleted)
      meals.push(result.meal as unknown as Entry<Meal>);
  }
  return {
    status: 'saved', meals,
    message: meals.length ? `${meals.length === 1 ? 'Food' : `${meals.length} food entries`} saved to your journal.`
      : 'This food log was already saved. Its entries have since been deleted.',
  };
}
