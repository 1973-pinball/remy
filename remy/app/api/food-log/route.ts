import { authorize, body, json, failure } from '@/lib/http';
import * as store from '@/lib/store';
import { coachRequestSchema, generateCoach } from '@/lib/coach-model';
import { logFood } from '@/lib/food-log-service';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  let started = false;
  try {
    const user = await authorize(request, true);
    const guard = await store.operationGuard(user.userId);
    const input = coachRequestSchema.parse(await body(request));
    started = true;
    return json(await logFood(user.userId, input, guard, store, (message, context) => {
      // Resolve credentials only if generation is needed: a durable saved reply
      // must remain replayable even while AI configuration is unavailable.
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) throw Object.assign(new Error('Food estimates are unavailable. Retry this log later or enter nutrition yourself.'), { status: 503 });
      return generateCoach(message, context, { apiKey, model: process.env.OPENAI_MODEL, mode: 'food-log' });
    }));
  } catch (error) {
    if (!started) return failure(error);
    // A transaction response may be lost after a meal commits, including when
    // saving several foods. Never label that as a clean form-validation error.
    const problem = error as Error & { status?: number };
    return json({ error: problem.message || 'Food logging could not finish. Retry this same log to continue safely.', retrySameRequest: true },
      problem.status === 409 || problem.status === 429 ? problem.status : 503);
  }
}
