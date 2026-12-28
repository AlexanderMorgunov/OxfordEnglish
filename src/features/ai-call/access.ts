import { subscriptionState } from '@/features/account/entitlement';
import type { Entitlement } from '@/features/account/contract';
import type { Status } from '@/features/account/store';

export type CallAccess = 'available' | 'plans' | 'unknown' | 'quota' | 'low-quota';

// Mirrors TURN_COST + REVIEW_COST in the call start route.
export const CALL_START_AI_COST = 18;

export function callAccess(status: Status, entitlement: Entitlement | null, now: number): CallAccess {
  if (status === 'anonymous') return 'plans';
  if (!entitlement) return 'unknown';
  const plan = subscriptionState(entitlement, now);
  if (!entitlement.active || (plan !== 'trial' && plan !== 'pro')) return 'plans';
  if (entitlement.ai.limit > 0 && entitlement.ai.used >= entitlement.ai.limit) return 'quota';
  if (entitlement.ai.limit - entitlement.ai.used < CALL_START_AI_COST) return 'low-quota';
  return 'available';
}
