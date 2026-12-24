import { authorize, body, failure, json } from '@/lib/http';
import { listAccessRequests, retryAccessNotification, reviewAccessRequest } from '@/lib/access-requests';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const actor = await authorize(request, false, true);
    return json(await listAccessRequests(actor, Number(new URL(request.url).searchParams.get('offset') || 0)));
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await authorize(request, true, true);
    const input: unknown = await body(request);
    if (!input || typeof input !== 'object' || !('userId' in input) || typeof input.userId !== 'string') return json({ error: 'Choose an access request to retry.' }, 400);
    if ('action' in input && input.action === 'review') {
      if (!('decision' in input) || (input.decision !== 'approved' && input.decision !== 'denied')) return json({error:'Choose Approve or Deny.'}, 400);
      return json(await reviewAccessRequest(actor, input.userId, input.decision));
    }
    if ('action' in input && input.action !== 'retry') return json({error:'Unknown request action.'},400);
    return json(await retryAccessNotification(actor, input.userId));
  } catch (error) { return failure(error); }
}
