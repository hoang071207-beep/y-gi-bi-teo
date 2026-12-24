import type { QuizAttemptResult, QuizPack } from '../types/study';

/**
 * Returns the saved attempt result only when it belongs to the currently active quiz.
 */
export function resolveMatchingAttemptResult(
  activeQuiz: Pick<QuizPack, 'id'> | null,
  savedResult: QuizAttemptResult | null
): QuizAttemptResult | null {
  if (!activeQuiz || !savedResult) return null;
  return savedResult.quizId === activeQuiz.id ? savedResult : null;
}

/**
 * Determines whether selecting a quiz should clear the stored attempt result.
 * Preserves the submitted results screen when returning to the same quiz,
 * and clears it when switching to a different quiz.
 */
export function shouldClearAttemptOnStartQuiz(params: {
  currentQuizId: string | null;
  nextQuizId: string;
  savedResult: QuizAttemptResult | null;
}): boolean {
  const { currentQuizId, nextQuizId, savedResult } = params;
  if (!savedResult) return false;
  if (currentQuizId !== nextQuizId) return true;
  return savedResult.quizId !== nextQuizId;
}

/**
 * Computes slide direction (+1 = forward/next, -1 = backward/prev) when switching tracks or channels.
 */
export function computeTrackSlideDirection(params: {
  prevIndex: number;
  nextIndex: number;
  explicitDir?: 1 | -1;
}): 1 | -1 {
  if (params.explicitDir) return params.explicitDir;
  return params.nextIndex >= params.prevIndex ? 1 : -1;
}
