/**
 * Doily's deposit events (`webhook` under kf/doily@1): POSTed to /api/doi-events when a deposit
 * is submitted, registered or failed, signed with `KF_DOILY_WEBHOOK_SECRET`. Doily retries
 * until it gets a 2xx, so an event we have already applied, or a deposit that is not ours,
 * still answers 204.
 */
import { isDoilyError, verifyWebhook } from '@knowledgefutures/sdk/doily'

import { applyDeposit, type ApplyResult, type DoiDeps } from './sync'

export async function receiveDoiEvent(
  request: Request,
  secret: string | undefined,
  deps: DoiDeps,
): Promise<{ response: Response; applied: ApplyResult | null }> {
  const answer = (status: number, error?: string) => ({
    response: error
      ? Response.json({ error, statusCode: status }, { status })
      : new Response(null, { status }),
    applied: null,
  })
  let event
  try {
    event = await verifyWebhook(request, secret)
  } catch (err) {
    if (isDoilyError(err, 'not_configured')) return answer(503, 'DOI events are not set up here')
    return answer(400, 'Not a Doily event')
  }
  if (!event) return answer(401, 'Bad signature')
  const applied = await applyDeposit(deps, event.deposit)
  return { response: new Response(null, { status: 204 }), applied }
}
