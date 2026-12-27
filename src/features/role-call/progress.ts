import { captureDataScope, requireDataScope } from '@/features/account/dataScope';
import { roleCallId } from '@/features/progress/completion';
import { useSessionResults } from '@/features/progress/sessionResults';
import { addAttempt } from '@/features/sync/local';

export async function recordRoleCall(sectionId: string, usedHint: boolean, currentScope = captureDataScope()): Promise<void> {
  requireDataScope(currentScope);
  const id = roleCallId(sectionId);
  useSessionResults.getState().syncScope();
  if (useSessionResults.getState().results[id]?.solved) return;
  await addAttempt({
    exerciseId: id,
    tags: [],
    correct: true,
    userAnswer: 'completed',
    attemptNumber: 1,
    timestamp: Date.now(),
    usedHint,
    usedAI: false,
  }, currentScope);
  requireDataScope(currentScope);
  useSessionResults.getState().record(id, true, []);
}
