/** Only explicit transport rejections may turn a submitted write into Failed. */
export class OperationFailure extends Error {
  constructor(
    readonly code: 'rejected' | 'auth' | 'rate-limit' | 'connection-changed',
    message: string,
    readonly retryAt?: number,
  ) {
    super(message);
  }
}
export class OperationDeliveryFailure extends Error {
  constructor(
    message: string,
    readonly pause?: 'auth' | 'rate-limit',
  ) {
    super(message);
  }
}
export function transportPause(error: unknown): 'auth' | 'rate-limit' | undefined {
  if (!error || typeof error !== 'object') return;
  const value = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  const status = value.status ?? value.statusCode ?? value.code;
  return status === 401 || status === 403 ? 'auth' : status === 429 ? 'rate-limit' : undefined;
}
export function rejectedResponse(
  status: number,
  message: string,
  retryAfter: string | null = null,
) {
  if (status >= 500 || status === 408)
    return new Error('Delivery could not be confirmed. Check Jira before retrying.');
  const seconds = Number(retryAfter),
    date = retryAfter ? Date.parse(retryAfter) : NaN;
  const retryAt = retryAfter
    ? Number.isFinite(seconds)
      ? Date.now() + Math.max(0, seconds) * 1000
      : Number.isFinite(date)
        ? date
        : undefined
    : undefined;
  return new OperationFailure(
    status === 429 ? 'rate-limit' : status === 401 || status === 403 ? 'auth' : 'rejected',
    message,
    retryAt,
  );
}
