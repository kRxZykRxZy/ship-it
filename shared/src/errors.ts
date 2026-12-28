/** Application error codes shared between client and server. */

export const ErrorCodes = {
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION: 'VALIDATION',
  RATE_LIMITED: 'RATE_LIMITED',
  PLAN_LIMIT: 'PLAN_LIMIT',
  CREDITS_EXHAUSTED: 'CREDITS_EXHAUSTED',
  PROVIDER_NEEDS_SETUP: 'PROVIDER_NEEDS_SETUP',
  PROVIDER_ERROR: 'PROVIDER_ERROR',
  CONFLICT: 'CONFLICT',
  INTERNAL: 'INTERNAL',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

/** An error shape that can cross the network safely. */
export interface ApiError {
  error: {
    code: ErrorCode;
    message: string;
    /** Optional machine-readable detail (e.g. plan id that was exceeded). */
    details?: unknown;
  };
}