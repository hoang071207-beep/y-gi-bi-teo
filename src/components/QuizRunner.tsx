import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Flag,
  Heart,
  Keyboard,
  Layers,
  LayoutGrid,
  RotateCcw,
  Sparkles,
  Square,
  Stethoscope,
  Timer,
  X,
  XCircle,
} from 'lucide-react';
import type {
  MistakeDiagnosis,
  OptionLabel,
  QuizAttemptResult,
  QuizPack,
  QuizQuestion,
  SubItemLabel,
  UserAnswer,
} from '../types/study';
import {
  gradeQuestion,
  gradeQuizAttempt,
  isQuestionAnswered,
} from '../utils/quizScoring';
import { resolveMatchingAttemptResult } from '../utils/quizSession';
import {
  clearQuizDraft,
  computeReviewFilterCounts,
  filterReviewQuestions,
  getSubmitWarningSummary,
  getTimerUrgency,
  loadQuizDraft,
  mapKeyToMcqOption,
  saveQuizDraft,
  type QuizStudyMode,
  type ReviewFilterMode,
} from '../utils/quizDraft';
import { normalizePromptKey } from '../utils/clinicLogic';
import { parseStructuredExplanation } from '../utils/aiExplainFormat';
import { MathText } from './MathText';
import { PassageCard } from './PassageCard';
import {
  CelebrationConfetti,
  CountUpNumber,
  EASE_SMOOTH,
  SPRING_SNAPPY,
} from './MotionPrimitives';

interface QuizRunnerProps {
  activeQuiz: QuizPack | null;
  allQuizzes: QuizPack[];
  onSelectQuiz: (quizId: string) => void;
  onFinishAttempt: (quiz: QuizPack, result: QuizAttemptResult) => void;
  onRetryWrongQuestions?: (quiz: QuizPack, wrongQuestions: QuizQuestion[]) => void;
  savedAttemptResult?: QuizAttemptResult | null;
  onClearAttemptResult?: () => void;
  onSaveToClinic: (params: {
    question: QuizQuestion;
    userAnswerSummary: string;
    diagnosis: MistakeDiagnosis;
    note: string;
    preserveProgress?: boolean;
  }) => void;
  onRemoveFromClinic?: (question: QuizQuestion) => void;
  onSaveManyToClinic?: (
    items: Array<{
      question: QuizQuestion;
      userAnswerSummary: string;
      diagnosis: MistakeDiagnosis;
      note: string;
    }>
  ) => void;
  savedClinicQuestionIds: Set<string>;
  savedClinicMetaMap?: Record<string, { diagnosis: MistakeDiagnosis; note: string }>;
  onExplainQuestion: (
    question: QuizQuestion,
    correctAnswerSummary: string,
    options?: { forceRefresh?: boolean }
  ) => Promise<string>;
  onCreateSingleFlashcard?: (
    question: QuizQuestion,
    explanationText?: string
  ) => void;
  onOpenStudio: () => void;
  onBackToOverview: () => void;
  persistedFlaggedIds?: Set<string>;
  onToggleFlagQuestion?: (question: QuizQuestion, quizTitle: string) => void;
}

const DIAGNOSES: MistakeDiagnosis[] = [
  'Quên lý thuyết',
  'Bị bẫy từ khóa',
  'Tính ẩu',
  'Thiếu giờ',
];

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const QuizRunner: React.FC<QuizRunnerProps> = ({
  activeQuiz,
  allQuizzes,
  onSelectQuiz,
  onFinishAttempt,
  onRetryWrongQuestions,
  savedAttemptResult = null,
  onClearAttemptResult,
  onSaveToClinic,
  onRemoveFromClinic,
  onSaveManyToClinic,
  savedClinicQuestionIds,
  savedClinicMetaMap,
  onExplainQuestion,
  onCreateSingleFlashcard,
  onOpenStudio,
  onBackToOverview,
  persistedFlaggedIds,
  onToggleFlagQuestion,
}) => {
  const matchingSavedResult = resolveMatchingAttemptResult(
    activeQuiz,
    savedAttemptResult
  );

  const initialDraft = useMemo(() => {
    if (!activeQuiz || matchingSavedResult) return null;
    return loadQuizDraft(activeQuiz.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [answers, setAnswers] = useState<Record<string, UserAnswer>>(
    () => matchingSavedResult?.answers ?? initialDraft?.answers ?? {}
  );
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());
  const [currentIndex, setCurrentIndex] = useState(() => {
    if (!activeQuiz || !initialDraft) return 0;
    return Math.min(
      Math.max(0, initialDraft.currentIndex),
      Math.max(0, activeQuiz.questions.length - 1)
    );
  });
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [studyMode, setStudyMode] = useState<QuizStudyMode>(
    () => initialDraft?.studyMode ?? 'exam'
  );
  const [checkedQuestionIds, setCheckedQuestionIds] = useState<Set<string>>(
    () => new Set(initialDraft?.checkedQuestionIds ?? [])
  );
  const [draftRestoredBanner, setDraftRestoredBanner] = useState<boolean>(
    () => Boolean(initialDraft && Object.keys(initialDraft.answers).length > 0)
  );

  const [secondsLeft, setSecondsLeft] = useState(() => {
    if (!activeQuiz) return 0;
    if (initialDraft && initialDraft.secondsLeft > 0) {
      return initialDraft.secondsLeft;
    }
    return Math.max(1, activeQuiz.durationMinutes) * 60;
  });
  const [elapsedSeconds, setElapsedSeconds] = useState(
    () => initialDraft?.elapsedSeconds ?? 0
  );
  const [attemptResult, setAttemptResult] = useState<QuizAttemptResult | null>(
    () => matchingSavedResult
  );
  const [shouldCelebrate, setShouldCelebrate] = useState(false);
  const [timerReadyForQuizId, setTimerReadyForQuizId] = useState<string | null>(() =>
    activeQuiz && !matchingSavedResult ? activeQuiz.id : null
  );

  // Modals & Mobile drawer state
  const [isSubmitConfirmOpen, setIsSubmitConfirmOpen] = useState(false);
  const [isMobilePaletteOpen, setIsMobilePaletteOpen] = useState(false);

  // Per-question clinic save popover state
  const [clinicDraftId, setClinicDraftId] = useState<string | null>(null);
  const [clinicDiagnosis, setClinicDiagnosis] =
    useState<MistakeDiagnosis>('Bị bẫy từ khóa');
  const [clinicNote, setClinicNote] = useState('');

  // Parallel AI explanations & Batch explain state
  const [aiExplanations, setAiExplanations] = useState<Record<string, string>>({});
  const [explainingIds, setExplainingIds] = useState<Set<string>>(new Set());
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});
  const [batchExplainProgress, setBatchExplainProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const batchRunIdRef = useRef(0);
  const isMountedRef = useRef(true);

  // Review view filter & pagination states
  const REVIEW_PAGE_SIZE = 30;
  const [reviewFilter, setReviewFilter] = useState<ReviewFilterMode>('all');
  const [reviewVisibleCount, setReviewVisibleCount] = useState(REVIEW_PAGE_SIZE);
  const [copiedExplainId, setCopiedExplainId] = useState<string | null>(null);
  const [createdCardIds, setCreatedCardIds] = useState<Set<string>>(new Set());

  const goToQuestion = useCallback(
    (nextIdx: number) => {
      setSlideDir(nextIdx >= currentIndex ? 1 : -1);
      setCurrentIndex(nextIdx);
    },
    [currentIndex]
  );

  const answersRef = useRef(answers);
  const elapsedRef = useRef(elapsedSeconds);
  const onFinishRef = useRef(onFinishAttempt);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    elapsedRef.current = elapsedSeconds;
  }, [elapsedSeconds]);

  useEffect(() => {
    onFinishRef.current = onFinishAttempt;
  }, [onFinishAttempt]);

  const activeQuizId = activeQuiz?.id ?? null;
  const activeQuizDuration = activeQuiz?.durationMinutes ?? 15;
  const prevQuizIdRef = useRef<string | null>(activeQuizId);
  const activeQuizIdRef = useRef<string | null>(activeQuizId);
  activeQuizIdRef.current = activeQuizId;

  // Reset runner ONLY when switching to a different quiz ID (not when explanation is cached on activeQuiz,
  // and preserve the submitted results screen when returning from another tab)
  useEffect(() => {
    if (!activeQuizId) {
      prevQuizIdRef.current = null;
      setTimerReadyForQuizId(null);
      setAttemptResult(null);
      setShouldCelebrate(false);
      setIsSubmitConfirmOpen(false);
      setIsMobilePaletteOpen(false);
      return;
    }

    const quizChanged = prevQuizIdRef.current !== activeQuizId;
    prevQuizIdRef.current = activeQuizId;

    if (!quizChanged) {
      if (matchingSavedResult) {
        setAttemptResult(matchingSavedResult);
        if (matchingSavedResult.answers) {
          setAnswers(matchingSavedResult.answers);
        }
        setTimerReadyForQuizId(null);
      }
      return;
    }

    batchRunIdRef.current += 1;
    setBatchExplainProgress(null);
    setReviewFilter('all');
    setReviewVisibleCount(REVIEW_PAGE_SIZE);
    setAiExplanations({});
    setExplainErrors({});
    setCreatedCardIds(new Set());
    setIsSubmitConfirmOpen(false);
    setIsMobilePaletteOpen(false);
    setClinicDraftId(null);
    setClinicNote('');

    if (matchingSavedResult) {
      setAnswers(matchingSavedResult.answers ?? {});
      setFlaggedIds(new Set());
      setCurrentIndex(0);
      setSecondsLeft(Math.max(1, activeQuizDuration) * 60);
      setElapsedSeconds(0);
      setAttemptResult(matchingSavedResult);
      setShouldCelebrate(false);
      setStudyMode('exam');
      setCheckedQuestionIds(new Set());
      setDraftRestoredBanner(false);
      setTimerReadyForQuizId(null);
      return;
    }

    const restored = loadQuizDraft(activeQuizId);
    const maxIdx = Math.max(0, (activeQuiz?.questions.length ?? 1) - 1);
    if (restored) {
      setAnswers(restored.answers);
      setCurrentIndex(Math.min(Math.max(0, restored.currentIndex), maxIdx));
      setSecondsLeft(
        restored.secondsLeft > 0
          ? restored.secondsLeft
          : Math.max(1, activeQuizDuration) * 60
      );
      setElapsedSeconds(restored.elapsedSeconds);
      setStudyMode(restored.studyMode);
      setCheckedQuestionIds(new Set(restored.checkedQuestionIds));
      setDraftRestoredBanner(Object.keys(restored.answers).length > 0);
    } else {
      setAnswers({});
      setCurrentIndex(0);
      setSecondsLeft(Math.max(1, activeQuizDuration) * 60);
      setElapsedSeconds(0);
      setStudyMode('exam');
      setCheckedQuestionIds(new Set());
      setDraftRestoredBanner(false);
    }
    setFlaggedIds(new Set());
    setAttemptResult(null);
    setShouldCelebrate(false);
    setTimerReadyForQuizId(activeQuizId);
  }, [activeQuiz, activeQuizId, activeQuizDuration, matchingSavedResult]);

  // Real-time countdown (resilient to background browser tabs) & clean elapsed clock
  // Depends on activeQuizId (not whole activeQuiz object identity) so Practice AI explanations never restart the interval
  useEffect(() => {
    if (
      !activeQuizId ||
      attemptResult ||
      timerReadyForQuizId !== activeQuizId
    ) {
      return;
    }
    const endAtMs = Date.now() + secondsLeft * 1000;
    const startElapsedMs = Date.now() - elapsedRef.current * 1000;

    const syncClock = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startElapsedMs) / 1000)));
      if (studyMode === 'exam') {
        setSecondsLeft(Math.max(0, Math.ceil((endAtMs - Date.now()) / 1000)));
      }
    };

    const timer = window.setInterval(syncClock, 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuizId, attemptResult, timerReadyForQuizId, studyMode]);

  // Auto-submit cleanly once timer reaches 0 in Exam mode
  useEffect(() => {
    if (
      !activeQuiz ||
      attemptResult ||
      studyMode !== 'exam' ||
      timerReadyForQuizId !== activeQuiz.id ||
      secondsLeft > 0
    ) {
      return;
    }
    clearQuizDraft(activeQuiz.id);
    const result = gradeQuizAttempt(activeQuiz, answersRef.current, elapsedRef.current);
    setIsSubmitConfirmOpen(false);
    setIsMobilePaletteOpen(false);
    setAttemptResult(result);
    setShouldCelebrate(true);
    onFinishRef.current(activeQuiz, result);
  }, [activeQuiz, attemptResult, secondsLeft, timerReadyForQuizId, studyMode]);

  // Flush live draft state on unmount / tab switch so active progress & clock are never lost
  const latestDraftRef = useRef({
    activeQuiz,
    attemptResult,
    timerReadyForQuizId,
    answers,
    currentIndex,
    secondsLeft,
    elapsedSeconds,
    studyMode,
    checkedQuestionIds,
  });
  latestDraftRef.current = {
    activeQuiz,
    attemptResult,
    timerReadyForQuizId,
    answers,
    currentIndex,
    secondsLeft,
    elapsedSeconds,
    studyMode,
    checkedQuestionIds,
  };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      batchRunIdRef.current += 1;
      const snap = latestDraftRef.current;
      if (
        snap.activeQuiz &&
        !snap.attemptResult &&
        snap.timerReadyForQuizId === snap.activeQuiz.id &&
        (Object.keys(snap.answers).length > 0 || snap.elapsedSeconds >= 3)
      ) {
        saveQuizDraft({
          quizId: snap.activeQuiz.id,
          answers: snap.answers,
          currentIndex: snap.currentIndex,
          secondsLeft: snap.secondsLeft,
          elapsedSeconds: snap.elapsedSeconds,
          studyMode: snap.studyMode,
          checkedQuestionIds: Array.from(snap.checkedQuestionIds),
          updatedAt: new Date().toISOString(),
        });
      }
    };
  }, []);

  // Auto-save in-progress draft to localStorage (survives F5 & iOS Safari tab reload)
  useEffect(() => {
    if (
      !activeQuiz ||
      attemptResult ||
      timerReadyForQuizId !== activeQuiz.id
    ) {
      return;
    }
    // Persist immediately on answer/question/mode changes, and every 5s during timer ticking
    if (
      Object.keys(answers).length === 0 &&
      currentIndex === 0 &&
      elapsedSeconds < 5
    ) {
      return;
    }
    saveQuizDraft({
      quizId: activeQuiz.id,
      answers,
      currentIndex,
      secondsLeft,
      elapsedSeconds,
      studyMode,
      checkedQuestionIds: Array.from(checkedQuestionIds),
      updatedAt: new Date().toISOString(),
    });
  }, [
    activeQuiz,
    attemptResult,
    timerReadyForQuizId,
    answers,
    currentIndex,
    studyMode,
    checkedQuestionIds,
    // Bucket elapsedSeconds into 5s steps to avoid unnecessary writes every second
    // eslint-disable-next-line react-hooks/exhaustive-deps
    Math.floor(elapsedSeconds / 5),
  ]);

  const effectiveFlaggedIds = useMemo(() => {
    // Single source of truth: the persisted set when the parent provides one, local state otherwise
    return persistedFlaggedIds ?? flaggedIds;
  }, [flaggedIds, persistedFlaggedIds]);

  const isQuestionFlagged = useCallback(
    (qId: string) =>
      persistedFlaggedIds ? persistedFlaggedIds.has(qId) : flaggedIds.has(qId),
    [flaggedIds, persistedFlaggedIds]
  );

  const toggleFlag = useCallback(
    (question: QuizQuestion) => {
      if (!activeQuiz) return;
      if (!persistedFlaggedIds) {
        setFlaggedIds((prev) => {
          const next = new Set(prev);
          if (next.has(question.id)) next.delete(question.id);
          else next.add(question.id);
          return next;
        });
      }
      onToggleFlagQuestion?.(question, activeQuiz.title);
    },
    [activeQuiz, onToggleFlagQuestion, persistedFlaggedIds]
  );

  const selectMcqOption = useCallback((qId: string, option: OptionLabel) => {
    setAnswers((prev) => ({
      ...prev,
      [qId]: { type: 'mcq', selectedOption: option },
    }));
  }, []);

  const selectTrueFalseSub = useCallback(
    (qId: string, subLabel: SubItemLabel, value: boolean) => {
      setAnswers((prev) => {
        const existing = prev[qId];
        const prevSelections =
          existing?.type === 'true_false' ? existing.selections : {};
        return {
          ...prev,
          [qId]: {
            type: 'true_false',
            selections: { ...prevSelections, [subLabel]: value },
          },
        };
      });
    },
    []
  );

  const setShortAnswerText = useCallback((qId: string, text: string) => {
    setAnswers((prev) => ({
      ...prev,
      [qId]: { type: 'short_answer', text },
    }));
  }, []);

  const triggerExplainQuestion = useCallback(
    async (
      question: QuizQuestion,
      correctAnswerSummary: string,
      options?: { forceRefresh?: boolean }
    ) => {
      const startedQuizId = activeQuizIdRef.current;
      setExplainingIds((prev) => {
        const next = new Set(prev);
        next.add(question.id);
        return next;
      });
      setExplainErrors((prev) => ({ ...prev, [question.id]: '' }));
      try {
        const text = await onExplainQuestion(
          question,
          correctAnswerSummary,
          options
        );
        if (!isMountedRef.current || activeQuizIdRef.current !== startedQuizId) {
          return null;
        }
        setAiExplanations((prev) => ({ ...prev, [question.id]: text }));
        return text;
      } catch (err) {
        if (!isMountedRef.current || activeQuizIdRef.current !== startedQuizId) {
          return null;
        }
        setExplainErrors((prev) => ({
          ...prev,
          [question.id]:
            err instanceof Error
              ? err.message
              : 'Không thể lấy giải thích từ AI.',
        }));
        return null;
      } finally {
        if (isMountedRef.current) {
          setExplainingIds((prev) => {
            const next = new Set(prev);
            next.delete(question.id);
            return next;
          });
        }
      }
    },
    [onExplainQuestion]
  );

  const handleBatchExplainWrong = useCallback(
    async (targets: Array<{ question: QuizQuestion; correctAnswerSummary: string }>) => {
      if (targets.length === 0) return;
      const runId = ++batchRunIdRef.current;
      const isCancelled = () =>
        !isMountedRef.current || batchRunIdRef.current !== runId;
      setBatchExplainProgress({ done: 0, total: targets.length });

      let cursor = 0;
      let completed = 0;
      const CONCURRENCY = 2;

      const worker = async () => {
        while (!isCancelled()) {
          const idx = cursor;
          cursor += 1;
          if (idx >= targets.length) break;
          const item = targets[idx];
          let text = await triggerExplainQuestion(item.question, item.correctAnswerSummary);
          // Retry once with gentle backoff if upstream free-tier AI throttled
          if (text === null && !isCancelled()) {
            await new Promise((r) => setTimeout(r, 1500));
            if (!isCancelled()) {
              text = await triggerExplainQuestion(item.question, item.correctAnswerSummary);
            }
          }
          completed += 1;
          if (!isCancelled()) {
            setBatchExplainProgress({ done: completed, total: targets.length });
          }
          // Gentle pacing between questions to respect upstream free-tier RPM limits
          if (!isCancelled() && idx + CONCURRENCY < targets.length) {
            await new Promise((r) => setTimeout(r, 350));
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker())
      );
      if (!isCancelled()) {
        setBatchExplainProgress(null);
      }
    },
    [triggerExplainQuestion]
  );

  const handleCopyExplanation = useCallback((questionId: string, text: string) => {
    if (!text.trim() || typeof navigator === 'undefined' || !navigator.clipboard) {
      return;
    }
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedExplainId(questionId);
        window.setTimeout(() => {
          setCopiedExplainId((prev) => (prev === questionId ? null : prev));
        }, 1800);
      })
      .catch(() => {});
  }, []);

  // Keyboard shortcuts during Active Test View (PC speed boost)
  useEffect(() => {
    if (!activeQuiz || attemptResult) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        if (isSubmitConfirmOpen) setIsSubmitConfirmOpen(false);
        if (isMobilePaletteOpen) setIsMobilePaletteOpen(false);
        return;
      }
      if (isSubmitConfirmOpen || isMobilePaletteOpen) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      const currentQ = activeQuiz.questions[currentIndex];
      if (!currentQ) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentIndex > 0) goToQuestion(currentIndex - 1);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentIndex < activeQuiz.questions.length - 1) {
          goToQuestion(currentIndex + 1);
        }
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFlag(currentQ);
        return;
      }

      const isLockedInPractice =
        studyMode === 'practice' && checkedQuestionIds.has(currentQ.id);

      if (currentQ.type === 'mcq' && !isLockedInPractice) {
        const opt = mapKeyToMcqOption(e.key);
        if (opt && currentQ.options?.some((o) => o.label === opt)) {
          e.preventDefault();
          selectMcqOption(currentQ.id, opt);
          return;
        }
      }

      const isInteractiveFocus =
        tag === 'BUTTON' ||
        tag === 'A' ||
        Boolean(target?.closest('button, a, [role="button"]'));

      if (
        e.key === 'Enter' &&
        !isInteractiveFocus &&
        studyMode === 'practice' &&
        !isLockedInPractice &&
        isQuestionAnswered(currentQ, answersRef.current[currentQ.id])
      ) {
        e.preventDefault();
        setCheckedQuestionIds((prev) => {
          const next = new Set(prev);
          next.add(currentQ.id);
          return next;
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeQuiz,
    attemptResult,
    currentIndex,
    goToQuestion,
    toggleFlag,
    selectMcqOption,
    studyMode,
    checkedQuestionIds,
    isSubmitConfirmOpen,
    isMobilePaletteOpen,
  ]);

  if (!activeQuiz) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 sm:p-8">
        <h1 className="font-display text-2xl font-semibold text-[var(--color-ink)]">
          Chọn một bài kiểm tra để bắt đầu
        </h1>
        <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
          Bạn có thể làm lại các bộ đề đã lưu hoặc tạo đề mới từ file câu hỏi &amp; đáp án.
        </p>

        <div className="mt-6 divide-y divide-[var(--color-border-warm)]">
          {allQuizzes.map((q) => (
            <div
              key={q.id}
              className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
            >
              <div>
                <h2 className="text-base font-semibold text-[var(--color-ink)]">
                  {q.title}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--color-ink-muted)] tabular-nums">
                  {q.subject} · {q.questions.length} câu · {q.durationMinutes} phút
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectQuiz(q.id)}
                className="min-h-[42px] rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
              >
                Bắt đầu làm bài
              </button>
            </div>
          ))}
        </div>

        <div className="mt-6 border-t border-[var(--color-border-warm)] pt-5">
          <button
            type="button"
            onClick={onOpenStudio}
            className="text-sm font-semibold text-[var(--color-rose-med)] hover:underline"
          >
            + Tạo bài test mới từ file hoặc văn bản
          </button>
        </div>
      </div>
    );
  }

  const executeSubmitTest = () => {
    clearQuizDraft(activeQuiz.id);
    const result = gradeQuizAttempt(activeQuiz, answers, elapsedSeconds);
    setIsSubmitConfirmOpen(false);
    setIsMobilePaletteOpen(false);
    setAttemptResult(result);
    setShouldCelebrate(true);
    setReviewFilter('all');
    onFinishAttempt(activeQuiz, result);
  };

  const handleRetake = () => {
    batchRunIdRef.current += 1;
    setBatchExplainProgress(null);
    clearQuizDraft(activeQuiz.id);
    onClearAttemptResult?.();
    setAnswers({});
    setFlaggedIds(new Set());
    setCheckedQuestionIds(new Set());
    setDraftRestoredBanner(false);
    setCurrentIndex(0);
    setSecondsLeft(Math.max(1, activeQuiz.durationMinutes) * 60);
    setElapsedSeconds(0);
    setAttemptResult(null);
    setShouldCelebrate(false);
    setClinicDraftId(null);
    setClinicNote('');
    setReviewFilter('all');
    setTimerReadyForQuizId(activeQuiz.id);
  };

  const renderExplanationBox = (
    question: QuizQuestion,
    correctAnswerSummary: string
  ) => {
    const rawExplain = aiExplanations[question.id] ?? question.explanation ?? '';
    const isLoadingThis = explainingIds.has(question.id);
    const errorMsg = explainErrors[question.id];

    if (rawExplain) {
      const sections = parseStructuredExplanation(rawExplain);
      const hasLabels = sections.some((s) => Boolean(s.label));
      const isCopied = copiedExplainId === question.id;
      const isCardCreated = createdCardIds.has(question.id);

      return (
        <div className="animate-explain-reveal mt-3 space-y-2 rounded-xl border border-[var(--color-rose-med)]/15 bg-[var(--color-surface-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--color-ink)] break-words">
          {hasLabels ? (
            <div className="space-y-2.5">
              {sections.map((sec, sIdx) => (
                <div key={sIdx} className="space-y-1">
                  {sec.label && (
                    <p className="font-semibold text-[var(--color-rose-med)]">
                      {sec.label}:
                    </p>
                  )}
                  <div className="space-y-1 pl-1">
                    {sec.lines.map((line, lIdx) => (
                      <p key={lIdx} className="leading-relaxed">
                        <MathText text={line} />
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div>
              <span className="font-semibold text-[var(--color-rose-med)]">
                Giải thích:{' '}
              </span>
              <MathText text={rawExplain} />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-warm)]/60 pt-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isLoadingThis}
                onClick={() => {
                  void triggerExplainQuestion(question, correctAnswerSummary, {
                    forceRefresh: true,
                  });
                }}
                className="inline-flex min-h-[32px] items-center gap-1.5 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-rose-med)] disabled:opacity-60"
              >
                <Sparkles
                  className={`h-3 w-3 text-[var(--color-rose-med)] ${
                    isLoadingThis ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {isLoadingThis
                    ? 'Đang soạn lời giải siêu chi tiết...'
                    : 'Giải chi tiết lại bằng AI'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleCopyExplanation(question.id, rawExplain)}
                className="inline-flex min-h-[32px] items-center gap-1 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)]"
              >
                {isCopied ? (
                  <Check className="h-3 w-3 text-[var(--color-sage-med)]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{isCopied ? 'Đã sao chép' : 'Sao chép'}</span>
              </button>

              {onCreateSingleFlashcard && (
                <button
                  type="button"
                  disabled={isCardCreated}
                  onClick={() => {
                    onCreateSingleFlashcard(question, rawExplain);
                    setCreatedCardIds((prev) => {
                      const next = new Set(prev);
                      next.add(question.id);
                      return next;
                    });
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-sage-med)] disabled:text-[var(--color-sage-med)]"
                >
                  <Layers className="h-3 w-3" aria-hidden="true" />
                  <span>{isCardCreated ? 'Đã tạo thẻ ghi nhớ' : '+ Tạo thẻ ghi nhớ'}</span>
                </button>
              )}
            </div>

            {errorMsg && (
              <span className="text-[11px] text-[var(--color-rose-med)]">
                {errorMsg}
              </span>
            )}
          </div>
          {isLoadingThis && (
            <div
              aria-live="polite"
              className="animate-ai-shimmer h-8 w-full rounded-lg border border-[var(--color-border-warm)]"
            />
          )}
        </div>
      );
    }

    return (
      <div className="mt-3">
        <button
          type="button"
          disabled={isLoadingThis}
          onClick={() => {
            void triggerExplainQuestion(question, correctAnswerSummary);
          }}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-ink)] transition-all hover:border-[var(--color-rose-med)]/40 hover:bg-[var(--color-surface-soft)] active:scale-[0.98] disabled:opacity-60"
        >
          <Sparkles
            className={`h-3.5 w-3.5 text-[var(--color-rose-med)] ${
              isLoadingThis ? 'animate-spin' : ''
            }`}
            aria-hidden="true"
          />
          <span>
            {isLoadingThis
              ? 'Đang hỏi gia sư AI...'
              : errorMsg
                ? 'Thử hỏi lại gia sư AI'
                : 'Giải thích câu này bằng AI'}
          </span>
        </button>
        {isLoadingThis && (
          <div
            aria-live="polite"
            className="animate-ai-shimmer mt-2 h-10 w-full rounded-xl border border-[var(--color-border-warm)]"
          />
        )}
        {errorMsg && (
          <p className="mt-1.5 text-xs text-[var(--color-rose-med)]">
            {errorMsg}
          </p>
        )}
      </div>
    );
  };

  // =========================================================================
  // RESULTS & REVIEW VIEW
  // =========================================================================
  if (attemptResult) {
    const reviewAnswers = attemptResult.answers ?? answers;
    const minsSpent = Math.floor(attemptResult.elapsedSeconds / 60);
    const secsSpent = attemptResult.elapsedSeconds % 60;

    const unsavedWrongItems = activeQuiz.questions
      .filter((q) => {
        const qRes = attemptResult.questionResults[q.id];
        const saved =
          savedClinicQuestionIds.has(q.id) ||
          savedClinicQuestionIds.has(normalizePromptKey(q));
        return qRes && !qRes.isFullyCorrect && !saved;
      })
      .map((q) => ({
        question: q,
        userAnswerSummary: attemptResult.questionResults[q.id].userAnswerSummary,
        diagnosis: 'Bị bẫy từ khóa' as MistakeDiagnosis,
        note: '',
      }));

    const unexplainedWrongTargets = activeQuiz.questions
      .filter((q) => {
        const qRes = attemptResult.questionResults[q.id];
        return (
          qRes &&
          !qRes.isFullyCorrect &&
          !q.explanation?.trim() &&
          !aiExplanations[q.id]?.trim()
        );
      })
      .map((q) => ({
        question: q,
        correctAnswerSummary: attemptResult.questionResults[q.id].correctAnswerSummary,
      }));

    const filterCounts = computeReviewFilterCounts(
      activeQuiz.questions,
      attemptResult.questionResults,
      effectiveFlaggedIds,
      aiExplanations
    );

    const filteredReviewList = filterReviewQuestions(
      activeQuiz.questions,
      attemptResult.questionResults,
      effectiveFlaggedIds,
      aiExplanations,
      reviewFilter
    );

    const filterOptions: Array<{
      id: ReviewFilterMode;
      label: string;
      count: number;
    }> = [
      { id: 'all', label: 'Tất cả', count: filterCounts.all },
      { id: 'wrong', label: 'Chỉ câu sai', count: filterCounts.wrong },
      { id: 'flagged', label: 'Đã đánh dấu', count: filterCounts.flagged },
      { id: 'unexplained', label: 'Chưa có lời giải', count: filterCounts.unexplained },
    ];

    return (
      <div className="space-y-6 sm:space-y-8">
        <CelebrationConfetti trigger={shouldCelebrate && attemptResult.scoreOutOfTen >= 8} />
        <motion.section
          initial={{ opacity: 0, y: 14, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.34, ease: EASE_SMOOTH }}
          className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 sm:p-8"
        >
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="space-y-2">
              <p className="text-sm font-medium text-[var(--color-rose-med)]">
                Kết quả bài kiểm tra · {activeQuiz.subject}
              </p>
              <h1 className="font-display text-2xl font-semibold text-[var(--color-ink)] sm:text-3xl">
                {attemptResult.quizTitle}
              </h1>
              <p className="text-sm text-[var(--color-ink-muted)] tabular-nums">
                Hoàn thành trong {minsSpent} phút {secsSpent} giây · Đúng trọn vẹn{' '}
                {attemptResult.correctCount}/{attemptResult.totalCount} câu (
                {attemptResult.totalEarned}/{attemptResult.totalMax} điểm quy đổi)
              </p>
              {activeQuiz.sourceType === 'clinic' && (
                <p className="text-sm font-medium text-[var(--color-sage-med)]">
                  {activeQuiz.id.startsWith('clinic-retry-')
                    ? 'Lượt ôn lại câu sai hoàn tất (không ghi đè điểm dự đoán khối B00).'
                    : 'Phiên tái khám đã tự động cập nhật tiến độ cho các ca bệnh trong Bệnh án lỗi sai.'}
                </p>
              )}
            </div>

            <motion.div
              initial={{ scale: 0.86, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ ...SPRING_SNAPPY, delay: 0.1 }}
              className="rounded-2xl bg-[var(--color-rose-tint)] px-6 py-4 text-center"
            >
              <p className="text-xs font-medium text-[var(--color-rose-med)]">
                Điểm thang 10
              </p>
              <p className="mt-1 font-mono text-4xl font-semibold text-[var(--color-rose-med)] tabular-nums">
                <CountUpNumber value={attemptResult.scoreOutOfTen} decimals={2} durationMs={800} />
              </p>
            </motion.div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-[var(--color-border-warm)] pt-5">
            {batchExplainProgress ? (
              <button
                type="button"
                onClick={() => {
                  batchRunIdRef.current += 1;
                  setBatchExplainProgress(null);
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--color-rose-med)]/40 bg-[var(--color-rose-tint)] px-4 py-2 text-xs font-semibold text-[var(--color-rose-med)] transition-colors hover:opacity-90 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>
                  Đang giải AI ({batchExplainProgress.done}/{batchExplainProgress.total})
                </span>
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              </button>
            ) : unexplainedWrongTargets.length > 0 ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_SNAPPY}
                onClick={() => {
                  setReviewFilter('wrong');
                  void handleBatchExplainWrong(unexplainedWrongTargets);
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--color-rose-med)]/35 bg-[var(--color-rose-tint)] px-4 py-2 text-xs font-semibold text-[var(--color-rose-med)] transition-colors hover:opacity-90 whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>AI giải tất cả câu sai ({unexplainedWrongTargets.length})</span>
              </motion.button>
            ) : null}

            {unsavedWrongItems.length > 0 && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.97 }}
                transition={SPRING_SNAPPY}
                onClick={() => {
                  if (onSaveManyToClinic) {
                    onSaveManyToClinic(unsavedWrongItems);
                  } else {
                    for (const item of unsavedWrongItems) onSaveToClinic(item);
                  }
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--color-sage-med)]/35 bg-[var(--color-sage-tint)] px-4 py-2 text-xs font-semibold text-[var(--color-sage-med)] transition-colors hover:opacity-90 whitespace-nowrap"
              >
                <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lưu tất cả câu sai ({unsavedWrongItems.length})</span>
              </motion.button>
            )}

            {onRetryWrongQuestions && filterCounts.wrong > 0 && (
              <button
                type="button"
                onClick={() => {
                  const wrongQs = activeQuiz.questions.filter(
                    (q) => !attemptResult.questionResults[q.id]?.isFullyCorrect
                  );
                  onRetryWrongQuestions(activeQuiz, wrongQs);
                }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[var(--color-rose-med)]/35 bg-[var(--color-rose-tint)] px-4 py-2 text-xs font-semibold text-[var(--color-rose-med)] hover:opacity-90 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ôn lại {filterCounts.wrong} câu sai</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Làm lại đề này</span>
            </button>

            <button
              type="button"
              onClick={onBackToOverview}
              className="min-h-[40px] rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
            >
              Về Tổng quan
            </button>
          </div>
        </motion.section>

        {/* Detailed Question Review with Filter Tabs & Quick Navigator */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-xl font-semibold text-[var(--color-ink)] sm:text-2xl">
              Chi tiết từng câu &amp; Giải đáp án
            </h2>

            {/* Filter Pills */}
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="tablist"
              aria-label="Lọc câu hỏi xem lại"
            >
              {filterOptions.map((opt) => {
                const active = reviewFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setReviewFilter(opt.id);
                      setReviewVisibleCount(REVIEW_PAGE_SIZE);
                    }}
                    className={`min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold transition-colors tabular-nums whitespace-nowrap ${
                      active
                        ? 'bg-[var(--color-rose-med)] text-white'
                        : 'border border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {opt.label} ({opt.count})
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact Jump Strip for Quick Navigation on Long Exams */}
          {activeQuiz.questions.length > 5 && (() => {
            const visibleIdSet = new Set(filteredReviewList.map((item) => item.question.id));
            return (
            <div className="rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-3">
              <div className="flex flex-wrap gap-1.5">
                {activeQuiz.questions.map((q, idx) => {
                  const qRes = attemptResult.questionResults[q.id];
                  const ok = Boolean(qRes?.isFullyCorrect);
                  const flagged = effectiveFlaggedIds.has(q.id);
                  const isVisible = visibleIdSet.has(q.id);
                  return (
                    <button
                      key={`jump-${q.id}`}
                      type="button"
                      onClick={() => {
                        if (!isVisible) setReviewFilter('all');
                        const targetList = isVisible ? filteredReviewList : activeQuiz.questions.map((qq, i) => ({ question: qq, originalIndex: i }));
                        const posInList = targetList.findIndex((item) => item.question.id === q.id);
                        if (posInList >= reviewVisibleCount) {
                          setReviewVisibleCount(posInList + 10);
                        }
                        window.requestAnimationFrame(() => {
                          window.requestAnimationFrame(() => {
                            const el = document.getElementById(`review-q-${q.id}`);
                            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          });
                        });
                      }}
                      title={`Nhảy tới Câu ${idx + 1} (${ok ? 'Đúng' : 'Cần xem lại'})`}
                      className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-semibold transition-all tabular-nums ${
                        ok
                          ? 'border border-[var(--color-sage-med)]/35 bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                          : 'border border-[var(--color-rose-med)]/40 bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                      } ${!isVisible ? 'opacity-45 hover:opacity-100' : 'hover:scale-105'}`}
                    >
                      {idx + 1}
                      {flagged && (
                        <span
                          aria-hidden="true"
                          className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[var(--color-amber-med)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            );
          })()}

          {filteredReviewList.length === 0 ? (
            <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-8 text-center">
              <p className="text-sm font-semibold text-[var(--color-ink)]">
                {reviewFilter === 'wrong'
                  ? 'Xuất sắc! Không có câu nào bị sai trong bộ đề này.'
                  : reviewFilter === 'flagged'
                    ? 'Bạn chưa đánh dấu phân vân câu nào trong đề này.'
                    : 'Tất cả câu hỏi đều đã có lời giải.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setReviewFilter('all');
                  setReviewVisibleCount(REVIEW_PAGE_SIZE);
                }}
                className="mt-3 text-xs font-semibold text-[var(--color-rose-med)] hover:underline"
              >
                Xem lại toàn bộ {activeQuiz.questions.length} câu
              </button>
            </div>
          ) : (
            <>
            {filteredReviewList.slice(0, reviewVisibleCount).map(({ question, originalIndex }) => {
              const qRes = attemptResult.questionResults[question.id] ?? {
                questionId: question.id,
                earnedPoints: 0,
                maxPoints: 1,
                isFullyCorrect: false,
                userAnswerSummary: '—',
                correctAnswerSummary: 'Chưa cập nhật',
              };
              const isSaved =
                savedClinicQuestionIds.has(question.id) ||
                savedClinicQuestionIds.has(normalizePromptKey(question));
              const isDraftOpen = clinicDraftId === question.id;
              const isFlagged = effectiveFlaggedIds.has(question.id);

              return (
                <div
                  key={question.id}
                  id={`review-q-${question.id}`}
                  className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                      {qRes.isFullyCorrect ? (
                        <span className="inline-flex items-center gap-1.5 text-[var(--color-sage-med)]">
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>
                            Câu {originalIndex + 1} · Chính xác ({qRes.earnedPoints}/{qRes.maxPoints}đ)
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-[var(--color-rose-med)]">
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          <span>
                            Câu {originalIndex + 1} · Cần xem lại ({qRes.earnedPoints}/{qRes.maxPoints}đ)
                          </span>
                        </span>
                      )}
                      {isFlagged && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--color-amber-tint)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-amber-med)]">
                          <Flag className="h-3 w-3" aria-hidden="true" />
                          <span>Phân vân</span>
                        </span>
                      )}
                    </div>

                    {isSaved ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <motion.button
                          key={`saved-${question.id}`}
                          type="button"
                          whileTap={{ scale: 0.94 }}
                          transition={SPRING_SNAPPY}
                          onClick={() => {
                            onRemoveFromClinic?.(question);
                            if (clinicDraftId === question.id) {
                              setClinicDraftId(null);
                            }
                          }}
                          title="Bấm lần nữa để gỡ khỏi Bệnh án"
                          aria-label="Đã lưu vào Bệnh án — bấm lần nữa để gỡ"
                          className="group relative inline-flex min-h-[34px] items-center gap-1.5 overflow-visible rounded-lg border border-[var(--color-sage-med)]/30 bg-[var(--color-sage-tint)] px-2.5 py-1 text-xs font-semibold text-[var(--color-sage-med)] transition-colors hover:border-[var(--color-rose-med)]/45 hover:bg-[var(--color-rose-tint)] hover:text-[var(--color-rose-med)] whitespace-nowrap"
                        >
                          <motion.span
                            aria-hidden="true"
                            initial={{ scale: 0.75, opacity: 0.7 }}
                            animate={{ scale: 1.75, opacity: 0 }}
                            transition={{ duration: 0.55, ease: EASE_SMOOTH }}
                            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--color-sage-med)]"
                          />
                          <motion.span
                            initial={{ scale: 0.5 }}
                            animate={{ scale: [0.5, 1.35, 1] }}
                            transition={{ duration: 0.36, ease: EASE_SMOOTH }}
                            className="inline-flex"
                          >
                            <Heart className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          </motion.span>
                          <span className="sm:group-hover:hidden">Đã lưu · Bấm để gỡ</span>
                          <span className="hidden sm:group-hover:inline">Gỡ khỏi Bệnh án</span>
                        </motion.button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isDraftOpen) {
                              setClinicDraftId(null);
                            } else {
                              const existingMeta =
                                savedClinicMetaMap?.[question.id] ??
                                savedClinicMetaMap?.[normalizePromptKey(question)];
                              setClinicDiagnosis(existingMeta?.diagnosis ?? 'Bị bẫy từ khóa');
                              setClinicNote(existingMeta?.note ?? '');
                              setClinicDraftId(question.id);
                            }
                          }}
                          className="min-h-[34px] rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)] whitespace-nowrap"
                        >
                          {isDraftOpen ? 'Đóng ghi chú' : '+ Lý do / Ghi chú'}
                        </button>
                      </div>
                    ) : (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => {
                          onSaveToClinic({
                            question,
                            userAnswerSummary: qRes.userAnswerSummary,
                            diagnosis: 'Bị bẫy từ khóa',
                            note: '',
                          });
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-rose-med)]/45 hover:bg-[var(--color-rose-tint)] hover:text-[var(--color-rose-med)] whitespace-nowrap"
                      >
                        <Stethoscope className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
                        <span>Lưu vào Bệnh án</span>
                      </motion.button>
                    )}
                  </div>

                  {/* Inline diagnosis/note editor */}
                  <AnimatePresence initial={false}>
                    {isDraftOpen && (
                      <motion.form
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.18, ease: EASE_SMOOTH }}
                        onSubmit={(e) => {
                          e.preventDefault();
                          onSaveToClinic({
                            question,
                            userAnswerSummary: qRes.userAnswerSummary,
                            diagnosis: clinicDiagnosis,
                            note: clinicNote,
                            preserveProgress: isSaved,
                          });
                          setClinicDraftId(null);
                          setClinicNote('');
                        }}
                        className="mt-3 space-y-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-4"
                      >
                        <p className="text-xs font-semibold text-[var(--color-ink)]">
                          Cập nhật chẩn đoán &amp; ghi chú cho câu này
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {DIAGNOSES.map((diag) => (
                            <button
                              key={diag}
                              type="button"
                              onClick={() => setClinicDiagnosis(diag)}
                              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                                clinicDiagnosis === diag
                                  ? 'bg-[var(--color-rose-med)] text-white'
                                  : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                              }`}
                            >
                              {diag}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={clinicNote}
                          onChange={(e) => setClinicNote(e.target.value)}
                          placeholder="Ghi chú nhanh mẹo tránh bẫy (không bắt buộc)..."
                          className="w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-ink)]"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="submit"
                            className="rounded-lg bg-[var(--color-rose-med)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
                          >
                            Lưu chẩn đoán
                          </button>
                          <button
                            type="button"
                            onClick={() => setClinicDraftId(null)}
                            className="px-3 py-1.5 text-xs font-medium text-[var(--color-ink-muted)]"
                          >
                            Đóng
                          </button>
                        </div>
                      </motion.form>
                    )}
                  </AnimatePresence>

                  {question.passage && (
                    <PassageCard
                      passage={question.passage}
                      title={question.passageTitle}
                      defaultExpanded={false}
                      compact
                      className="mt-3"
                    />
                  )}

                  <p className="mt-3 whitespace-pre-line text-base font-medium text-[var(--color-ink)] break-words">
                    <MathText text={question.prompt} />
                  </p>

                  {question.type === 'mcq' && question.options && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {question.options.map((opt, optIdx) => {
                        const userAns = reviewAnswers[question.id];
                        const selected =
                          userAns?.type === 'mcq' ? userAns.selectedOption : undefined;
                        const isCorrectOpt = question.correctOption === opt.label;
                        const isWrongSelected = selected === opt.label && !isCorrectOpt;

                        return (
                          <div
                            key={`${question.id}-${opt.label}-${optIdx}`}
                            className={`rounded-xl border px-3.5 py-2.5 text-sm ${
                              isCorrectOpt
                                ? 'border-[var(--color-sage-med)] bg-[var(--color-sage-tint)] font-medium text-[var(--color-sage-med)]'
                                : isWrongSelected
                                  ? 'border-[var(--color-rose-med)] bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                                  : 'border-[var(--color-border-warm)] bg-[var(--color-canvas)] text-[var(--color-ink-muted)]'
                            }`}
                          >
                            {opt.label}. <MathText text={opt.text} />
                            {isCorrectOpt && ' (Đúng)'}
                            {isWrongSelected && ' (Bạn chọn)'}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {question.type === 'true_false' && question.subItems && (
                    <div className="mt-3 space-y-2">
                      {question.subItems.map((sub, subIdx) => {
                        const userAns = reviewAnswers[question.id];
                        const userChoice =
                          userAns?.type === 'true_false'
                            ? userAns.selections[sub.label]
                            : undefined;
                        const matched = userChoice === sub.isTrue;
                        return (
                          <div
                            key={`${question.id}-${sub.label}-${subIdx}`}
                            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm ${
                              matched
                                ? 'border-[var(--color-sage-med)]/40 bg-[var(--color-sage-tint)]/60'
                                : 'border-[var(--color-rose-med)]/40 bg-[var(--color-rose-tint)]/60'
                            }`}
                          >
                            <span className="min-w-0 flex-1 break-words text-[var(--color-ink)]">
                              {sub.label}) <MathText text={sub.text} />
                            </span>
                            <span className="text-xs font-semibold tabular-nums text-[var(--color-ink-muted)]">
                              Bạn chọn: {userChoice === undefined ? '—' : userChoice ? 'Đúng' : 'Sai'} · Đáp án:{' '}
                              {sub.isTrue ? 'Đúng' : 'Sai'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {question.type === 'short_answer' && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div
                        className={`rounded-xl border px-3.5 py-2.5 text-sm ${
                          qRes.isFullyCorrect
                            ? 'border-[var(--color-sage-med)] bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                            : 'border-[var(--color-rose-med)] bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                        }`}
                      >
                        <span className="block text-[11px] font-medium opacity-80">
                          Bạn trả lời
                        </span>
                        <span className="font-mono font-semibold">
                          {qRes.userAnswerSummary}
                        </span>
                      </div>
                      <div className="rounded-xl border border-[var(--color-sage-med)]/45 bg-[var(--color-sage-tint)]/70 px-3.5 py-2.5 text-sm text-[var(--color-sage-med)]">
                        <span className="block text-[11px] font-medium opacity-80">
                          Đáp án chuẩn
                        </span>
                        <span className="font-mono font-semibold">
                          {qRes.correctAnswerSummary || 'Chưa cập nhật'}
                        </span>
                      </div>
                    </div>
                  )}

                  {renderExplanationBox(question, qRes.correctAnswerSummary)}
                </div>
              );
            })}
            {filteredReviewList.length > reviewVisibleCount && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setReviewVisibleCount((c) => c + REVIEW_PAGE_SIZE)}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)]"
                >
                  <span>
                    Xem thêm{' '}
                    {Math.min(
                      REVIEW_PAGE_SIZE,
                      filteredReviewList.length - reviewVisibleCount
                    )}{' '}
                    câu nữa ({reviewVisibleCount}/{filteredReviewList.length})
                  </span>
                </button>
              </div>
            )}
            </>
          )}
        </section>
      </div>
    );
  }

  // =========================================================================
  // ACTIVE TEST VIEW (Exam Mode & Practice Mode)
  // =========================================================================
  if (activeQuiz.questions.length === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-8 text-center">
        <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
          Bộ đề này hiện chưa có câu hỏi nào
        </h2>
        <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
          Hãy chọn bộ đề khác hoặc thêm câu hỏi mới trong Tạo đề tự động.
        </p>
        <button
          type="button"
          onClick={onBackToOverview}
          className="mt-4 rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white"
        >
          Về Tổng quan
        </button>
      </div>
    );
  }

  const safeIndex = Math.min(
    Math.max(0, currentIndex),
    Math.max(0, activeQuiz.questions.length - 1)
  );
  const currentQuestion = activeQuiz.questions[safeIndex];
  const currentAnswer = answers[currentQuestion.id];
  const submitSummary = getSubmitWarningSummary(
    activeQuiz.questions,
    answers,
    effectiveFlaggedIds
  );
  const totalDurationSeconds = Math.max(1, activeQuiz.durationMinutes) * 60;
  const timerUrgency =
    studyMode === 'exam'
      ? getTimerUrgency(secondsLeft, totalDurationSeconds)
      : 'normal';

  const isCurrentCheckedInPractice =
    studyMode === 'practice' && checkedQuestionIds.has(currentQuestion.id);
  const currentPracticeGrade = isCurrentCheckedInPractice
    ? gradeQuestion(currentQuestion, currentAnswer)
    : null;
  const currentIsAnswered = isQuestionAnswered(currentQuestion, currentAnswer);
  const isCurrentSavedClinic =
    savedClinicQuestionIds.has(currentQuestion.id) ||
    savedClinicQuestionIds.has(normalizePromptKey(currentQuestion));

  const renderPaletteGrid = (onSelectIdx: (idx: number) => void) => (
    <div className="grid grid-cols-5 gap-2">
      {activeQuiz.questions.map((q, idx) => {
        const answered = isQuestionAnswered(q, answers[q.id]);
        const flagged = isQuestionFlagged(q.id);
        const isCurrent = idx === safeIndex;
        const checkedPractice =
          studyMode === 'practice' && checkedQuestionIds.has(q.id);
        const practiceCorrect = checkedPractice
          ? gradeQuestion(q, answers[q.id]).isFullyCorrect
          : false;

        let tileClass =
          'bg-[var(--color-canvas)] text-[var(--color-ink-muted)] border border-[var(--color-border-warm)] hover:text-[var(--color-ink)]';
        if (isCurrent) {
          tileClass = 'bg-[var(--color-rose-med)] text-white shadow-sm';
        } else if (checkedPractice) {
          tileClass = practiceCorrect
            ? 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)] border border-[var(--color-sage-med)]/45'
            : 'bg-[var(--color-rose-tint)] text-[var(--color-rose-med)] border border-[var(--color-rose-med)]/45';
        } else if (answered) {
          tileClass =
            'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)] border border-[var(--color-sage-med)]/30';
        }

        return (
          <button
            key={q.id}
            type="button"
            onClick={() => onSelectIdx(idx)}
            aria-label={`Câu ${idx + 1}${answered ? ' - Đã làm' : ' - Chưa làm'}${flagged ? ' - Đã đánh dấu' : ''}`}
            className={`relative flex min-h-[44px] items-center justify-center rounded-lg font-mono text-xs font-semibold transition-colors tabular-nums sm:min-h-[40px] ${tileClass}`}
          >
            {idx + 1}
            {flagged && (
              <span
                aria-hidden="true"
                className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--color-amber-med)]"
              />
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Draft Restored Notice */}
      {draftRestoredBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-sage-med)]/35 bg-[var(--color-sage-tint)]/75 px-4 py-2.5 text-xs text-[var(--color-ink)]">
          <span>
            Đã tự động khôi phục bài làm dở ({submitSummary.answeredCount}/{submitSummary.totalCount} câu).
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleRetake}
              className="font-semibold text-[var(--color-rose-med)] hover:underline"
            >
              Làm mới từ đầu
            </button>
            <button
              type="button"
              onClick={() => setDraftRestoredBanner(false)}
              aria-label="Đóng thông báo khôi phục"
              className="rounded p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Test Header Bar + Mode Toggle + Live Progress Bar */}
      <div className="overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-lg font-semibold text-[var(--color-ink)] sm:text-xl truncate">
              {activeQuiz.title}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--color-ink-muted)] tabular-nums">
              {activeQuiz.subject} · Đã làm {submitSummary.answeredCount}/{submitSummary.totalCount} câu
              {submitSummary.flaggedCount > 0 ? ` · ${submitSummary.flaggedCount} phân vân` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Study Mode Segmented Toggle: Exam vs Practice */}
            <div
              className="inline-flex rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-0.5"
              role="group"
              aria-label="Chế độ làm bài"
            >
              <button
                type="button"
                onClick={() => setStudyMode('exam')}
                aria-pressed={studyMode === 'exam'}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  studyMode === 'exam'
                    ? 'bg-[var(--color-rose-med)] text-white'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <Timer className="h-3 w-3" aria-hidden="true" />
                <span>Thi thật</span>
              </button>
              <button
                type="button"
                onClick={() => setStudyMode('practice')}
                aria-pressed={studyMode === 'practice'}
                className={`inline-flex min-h-[34px] items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  studyMode === 'practice'
                    ? 'bg-[var(--color-sage-med)] text-white'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                <BookOpen className="h-3 w-3" aria-hidden="true" />
                <span>Luyện tập</span>
              </button>
            </div>

            {/* Timer with Urgency Cue */}
            <div
              aria-live={timerUrgency === 'critical' ? 'polite' : 'off'}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-sm font-semibold tabular-nums transition-colors ${
                studyMode === 'practice'
                  ? 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                  : timerUrgency === 'critical'
                    ? 'animate-pulse border border-[var(--color-rose-med)]/50 bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                    : timerUrgency === 'warning'
                      ? 'border border-[var(--color-amber-med)]/45 bg-[var(--color-amber-tint)] text-[var(--color-amber-med)]'
                      : 'bg-[var(--color-surface-soft)] text-[var(--color-ink)]'
              }`}
              title={
                studyMode === 'practice'
                  ? 'Chế độ luyện tập không giới hạn thời gian'
                  : 'Thời gian làm bài còn lại'
              }
            >
              <Clock
                className={`h-4 w-4 ${
                  studyMode === 'practice'
                    ? 'text-[var(--color-sage-med)]'
                    : timerUrgency === 'warning'
                      ? 'text-[var(--color-amber-med)]'
                      : 'text-[var(--color-rose-med)]'
                }`}
                aria-hidden="true"
              />
              <span>
                {studyMode === 'practice'
                  ? formatClock(elapsedSeconds)
                  : formatClock(secondsLeft)}
              </span>
            </div>

            {/* Mobile Quick Question Palette Button */}
            <button
              type="button"
              onClick={() => setIsMobilePaletteOpen(true)}
              aria-label="Mở nhanh danh sách câu hỏi"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] lg:hidden whitespace-nowrap"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
              <span className="tabular-nums">
                {submitSummary.answeredCount}/{submitSummary.totalCount}
              </span>
            </button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              transition={SPRING_SNAPPY}
              onClick={() => setIsSubmitConfirmOpen(true)}
              className="min-h-[40px] rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] sm:px-5 sm:text-sm whitespace-nowrap"
            >
              Nộp bài
            </motion.button>
          </div>
        </div>

        {/* Urgent Countdown Strip (< 1 minute in Exam Mode) */}
        {studyMode === 'exam' && timerUrgency === 'critical' && (
          <div className="bg-[var(--color-rose-tint)] px-4 py-1.5 text-center text-xs font-semibold text-[var(--color-rose-med)]">
            Sắp hết giờ ({formatClock(secondsLeft)}) — hệ thống sẽ tự động thu bài khi về 00:00!
          </div>
        )}

        <div className="h-1 w-full bg-[var(--color-surface-soft)]">
          <motion.div
            className={`h-full ${
              studyMode === 'practice'
                ? 'bg-[var(--color-sage-med)]'
                : 'bg-[var(--color-rose-med)]'
            }`}
            initial={false}
            animate={{
              width: `${Math.round(
                (submitSummary.answeredCount / Math.max(1, submitSummary.totalCount)) * 100
              )}%`,
            }}
            transition={SPRING_SNAPPY}
          />
        </div>
      </div>

      {/* Main Stage + Desktop Question Palette */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="surface-elevated overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 sm:p-8 lg:col-span-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentQuestion.id}
              initial={{ opacity: 0, x: slideDir * 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: slideDir * -20 }}
              transition={{ duration: 0.18, ease: EASE_SMOOTH }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--color-border-warm)] pb-4">
                <p className="text-xs font-semibold text-[var(--color-rose-med)] tabular-nums">
                  Câu {safeIndex + 1} / {activeQuiz.questions.length} ·{' '}
                  {currentQuestion.type === 'mcq'
                    ? 'Trắc nghiệm 4 lựa chọn'
                    : currentQuestion.type === 'true_false'
                      ? 'Đúng / Sai (4 ý)'
                      : 'Trả lời ngắn'}
                </p>

                <button
                  type="button"
                  onClick={() => toggleFlag(currentQuestion)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-[34px] whitespace-nowrap ${
                    isQuestionFlagged(currentQuestion.id)
                      ? 'bg-[var(--color-amber-tint)] text-[var(--color-amber-med)]'
                      : 'bg-[var(--color-surface-soft)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {isQuestionFlagged(currentQuestion.id)
                      ? 'Đã đánh dấu xem lại'
                      : 'Đánh dấu xem lại'}
                  </span>
                </button>
              </div>

              {currentQuestion.passage && (
                <PassageCard
                  passage={currentQuestion.passage}
                  title={currentQuestion.passageTitle}
                  defaultExpanded
                  className="mt-4"
                />
              )}

              <p className="mt-5 whitespace-pre-line text-base font-medium leading-relaxed text-[var(--color-ink)] break-words sm:text-lg">
                <MathText text={currentQuestion.prompt} />
              </p>

              {/* MCQ Options */}
              {currentQuestion.type === 'mcq' && currentQuestion.options && (
                <div className="mt-6 space-y-3" role="radiogroup" aria-label="Các phương án trả lời">
                  {currentQuestion.options.map((opt, optIdx) => {
                    const isSelected =
                      currentAnswer?.type === 'mcq' &&
                      currentAnswer.selectedOption === opt.label;
                    const isCorrectOpt = currentQuestion.correctOption === opt.label;
                    const showCheck = isCurrentCheckedInPractice;

                    let cardClass =
                      'border-[var(--color-border-warm)] bg-[var(--color-canvas)] text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)]';
                    let badgeClass =
                      'bg-[var(--color-surface)] text-[var(--color-ink-muted)] border border-[var(--color-border-warm)]';

                    if (showCheck && isCorrectOpt) {
                      cardClass =
                        'border-[var(--color-sage-med)] bg-[var(--color-sage-tint)] font-semibold text-[var(--color-sage-med)]';
                      badgeClass = 'bg-[var(--color-sage-med)] text-white';
                    } else if (showCheck && isSelected && !isCorrectOpt) {
                      cardClass =
                        'border-[var(--color-rose-med)] bg-[var(--color-rose-tint)] font-semibold text-[var(--color-rose-med)]';
                      badgeClass = 'bg-[var(--color-rose-med)] text-white';
                    } else if (isSelected) {
                      cardClass =
                        'border-[var(--color-rose-med)] bg-[var(--color-rose-tint)] font-semibold text-[var(--color-ink)]';
                      badgeClass = 'bg-[var(--color-rose-med)] text-white';
                    }

                    return (
                      <motion.button
                        key={`${currentQuestion.id}-${opt.label}-${optIdx}`}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={showCheck}
                        whileTap={showCheck ? undefined : { scale: 0.985 }}
                        transition={SPRING_SNAPPY}
                        onClick={() => selectMcqOption(currentQuestion.id, opt.label)}
                        className={`flex min-h-[52px] w-full items-start gap-3.5 rounded-xl border p-3.5 text-left text-sm transition-colors sm:p-4 disabled:cursor-default ${cardClass}`}
                      >
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${badgeClass}`}
                        >
                          {opt.label}
                        </span>
                        <span className="min-w-0 flex-1 pt-0.5 leading-relaxed break-words">
                          <MathText text={opt.text} />
                          {showCheck && isCorrectOpt && ' (Đáp án đúng)'}
                          {showCheck && isSelected && !isCorrectOpt && ' (Bạn chọn)'}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              )}

              {/* True/False 4 Sub-items (44px iOS touch targets) */}
              {currentQuestion.type === 'true_false' && currentQuestion.subItems && (
                <div className="mt-6 space-y-3">
                  {currentQuestion.subItems.map((sub, subIdx) => {
                    const val =
                      currentAnswer?.type === 'true_false'
                        ? currentAnswer.selections[sub.label]
                        : undefined;
                    const showCheck = isCurrentCheckedInPractice;
                    const matched = val === sub.isTrue;
                    return (
                      <div
                        key={`${currentQuestion.id}-${sub.label}-${subIdx}`}
                        className={`flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
                          showCheck
                            ? matched
                              ? 'border-[var(--color-sage-med)]/45 bg-[var(--color-sage-tint)]/55'
                              : 'border-[var(--color-rose-med)]/45 bg-[var(--color-rose-tint)]/55'
                            : 'border-[var(--color-border-warm)] bg-[var(--color-canvas)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm leading-relaxed text-[var(--color-ink)] break-words">
                            <span className="font-semibold">{sub.label})</span>{' '}
                            <MathText text={sub.text} />
                          </p>
                          {showCheck && (
                            <p className="mt-1 text-xs font-semibold text-[var(--color-ink-muted)]">
                              Đáp án chuẩn: {sub.isTrue ? 'Đúng' : 'Sai'}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={showCheck}
                            onClick={() =>
                              selectTrueFalseSub(currentQuestion.id, sub.label, true)
                            }
                            aria-pressed={val === true}
                            className={`min-h-[44px] flex-1 rounded-lg px-4 py-2 text-xs font-semibold transition-colors sm:min-h-[38px] sm:flex-none whitespace-nowrap disabled:cursor-default ${
                              val === true
                                ? 'bg-[var(--color-sage-med)] text-white'
                                : 'border border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                            }`}
                          >
                            Đúng
                          </button>
                          <button
                            type="button"
                            disabled={showCheck}
                            onClick={() =>
                              selectTrueFalseSub(currentQuestion.id, sub.label, false)
                            }
                            aria-pressed={val === false}
                            className={`min-h-[44px] flex-1 rounded-lg px-4 py-2 text-xs font-semibold transition-colors sm:min-h-[38px] sm:flex-none whitespace-nowrap disabled:cursor-default ${
                              val === false
                                ? 'bg-[var(--color-rose-med)] text-white'
                                : 'border border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                            }`}
                          >
                            Sai
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Short Answer Input */}
              {currentQuestion.type === 'short_answer' && (
                <div className="mt-6">
                  <label
                    htmlFor="short-answer-input"
                    className="block text-xs font-medium text-[var(--color-ink-muted)]"
                  >
                    Nhập đáp số của bạn (hỗ trợ cả dấu phẩy hoặc dấu chấm thập phân)
                  </label>
                  <input
                    id="short-answer-input"
                    type="text"
                    disabled={isCurrentCheckedInPractice}
                    value={
                      currentAnswer?.type === 'short_answer' ? currentAnswer.text : ''
                    }
                    onChange={(e) =>
                      setShortAnswerText(currentQuestion.id, e.target.value)
                    }
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        studyMode === 'practice' &&
                        !isCurrentCheckedInPractice &&
                        currentIsAnswered
                      ) {
                        e.preventDefault();
                        setCheckedQuestionIds((prev) => {
                          const next = new Set(prev);
                          next.add(currentQuestion.id);
                          return next;
                        });
                      }
                    }}
                    placeholder="Ví dụ: 900 hoặc 8,2"
                    className="mt-2 min-h-[46px] w-full max-w-sm rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-3 font-mono text-base text-[var(--color-ink)] focus:border-[var(--color-rose-med)] focus:outline-none disabled:opacity-80"
                  />
                </div>
              )}

              {/* Practice Mode: Check Question & Instant Review Panel */}
              {studyMode === 'practice' && (
                <div className="mt-6 border-t border-[var(--color-border-warm)] pt-4">
                  {!isCurrentCheckedInPractice ? (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={!currentIsAnswered}
                        onClick={() => {
                          setCheckedQuestionIds((prev) => {
                            const next = new Set(prev);
                            next.add(currentQuestion.id);
                            return next;
                          });
                        }}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--color-sage-med)] px-5 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[40px]"
                      >
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>Kiểm tra câu này</span>
                      </button>
                      {!currentIsAnswered && (
                        <p className="text-xs text-[var(--color-ink-muted)]">
                          {currentQuestion.type === 'true_false'
                            ? 'Chọn đủ 4 ý Đúng/Sai để kiểm tra đáp án ngay.'
                            : 'Chọn hoặc nhập đáp án của bạn trước khi kiểm tra.'}
                        </p>
                      )}
                    </div>
                  ) : currentPracticeGrade ? (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: EASE_SMOOTH }}
                      className="space-y-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          {currentPracticeGrade.isFullyCorrect ? (
                            <span className="inline-flex items-center gap-1.5 text-[var(--color-sage-med)]">
                              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                              <span>
                                Chính xác! (+{currentPracticeGrade.earnedPoints}/{currentPracticeGrade.maxPoints}đ)
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-[var(--color-rose-med)]">
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                              <span>
                                Chưa trọn vẹn ({currentPracticeGrade.earnedPoints}/{currentPracticeGrade.maxPoints}đ) · Đáp án chuẩn: {currentPracticeGrade.correctAnswerSummary}
                              </span>
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (isCurrentSavedClinic) {
                                onRemoveFromClinic?.(currentQuestion);
                              } else {
                                onSaveToClinic({
                                  question: currentQuestion,
                                  userAnswerSummary: currentPracticeGrade.userAnswerSummary,
                                  diagnosis: 'Bị bẫy từ khóa',
                                  note: '',
                                });
                              }
                            }}
                            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                              isCurrentSavedClinic
                                ? 'border-[var(--color-sage-med)]/35 bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                                : 'border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:border-[var(--color-rose-med)]/40 hover:text-[var(--color-rose-med)]'
                            }`}
                          >
                            {isCurrentSavedClinic ? (
                              <Heart className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            ) : (
                              <Stethoscope className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
                            )}
                            <span>
                              {isCurrentSavedClinic ? 'Đã lưu Bệnh án' : 'Lưu vào Bệnh án'}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setCheckedQuestionIds((prev) => {
                                const next = new Set(prev);
                                next.delete(currentQuestion.id);
                                return next;
                              });
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            <span>Thử lại câu này</span>
                          </button>
                        </div>
                      </div>

                      {renderExplanationBox(
                        currentQuestion,
                        currentPracticeGrade.correctAnswerSummary
                      )}
                    </motion.div>
                  ) : null}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Navigation Footer (44px touch targets on mobile) */}
          <div className="mt-7 flex items-center justify-between gap-3 border-t border-[var(--color-border-warm)] pt-5">
            <button
              type="button"
              disabled={safeIndex === 0}
              onClick={() => goToQuestion(Math.max(0, safeIndex - 1))}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] disabled:opacity-40 sm:min-h-[38px] whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Câu trước</span>
            </button>

            <div className="hidden items-center gap-1.5 text-[11px] text-[var(--color-ink-muted)] sm:flex">
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Phím tắt: A–D / 1–4 chọn · ←/→ đổi câu · F đánh dấu
                {studyMode === 'practice' ? ' · Enter kiểm tra' : ''}
              </span>
            </div>

            {safeIndex < activeQuiz.questions.length - 1 ? (
              <button
                type="button"
                onClick={() =>
                  goToQuestion(Math.min(activeQuiz.questions.length - 1, safeIndex + 1))
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--color-ink)] px-4 py-2 text-xs font-semibold text-[var(--color-canvas)] hover:opacity-90 sm:min-h-[38px] whitespace-nowrap"
              >
                <span>Câu tiếp theo</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsSubmitConfirmOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] sm:min-h-[38px] whitespace-nowrap"
              >
                <span>Nộp bài &amp; Xem điểm</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Desktop Question Palette (sticky & scrollable for 150+ questions) */}
        <aside className="hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 lg:col-span-4 lg:sticky lg:top-20 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
          <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
            Danh sách câu hỏi
          </h2>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
            Bấm số câu để chuyển nhanh
          </p>

          <div className="mt-4">{renderPaletteGrid(goToQuestion)}</div>

          <div className="mt-5 space-y-1.5 border-t border-[var(--color-border-warm)] pt-4 text-xs text-[var(--color-ink-muted)]">
            <p>· Đang chọn: Nền hồng đậm</p>
            <p>· Đã trả lời: Nền xanh lá dịu</p>
            <p>· Đánh dấu xem lại: Chấm vàng góc phải</p>
          </div>
        </aside>
      </div>

      {/* Mobile Compact Question Palette Drawer */}
      <AnimatePresence>
        {isMobilePaletteOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center lg:hidden"
            onClick={() => setIsMobilePaletteOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Danh sách câu hỏi"
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_SMOOTH }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[78vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 pb-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                    Danh sách câu hỏi
                  </h2>
                  <p className="text-xs text-[var(--color-ink-muted)] tabular-nums">
                    Đã làm {submitSummary.answeredCount}/{submitSummary.totalCount} · Chưa làm {submitSummary.unansweredCount}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobilePaletteOpen(false)}
                  aria-label="Đóng danh sách câu hỏi"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {renderPaletteGrid((idx) => {
                goToQuestion(idx);
                setIsMobilePaletteOpen(false);
              })}

              <div className="mt-4 flex flex-wrap gap-3 border-t border-[var(--color-border-warm)] pt-3 text-[11px] text-[var(--color-ink-muted)]">
                <span>· Hồng đậm: Đang mở</span>
                <span>· Xanh dịu: Đã làm</span>
                <span>· Chấm vàng: Phân vân</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Submit Confirmation Modal */}
      <AnimatePresence>
        {isSubmitConfirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            onClick={() => setIsSubmitConfirmOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="submit-confirm-title"
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ duration: 0.18, ease: EASE_SMOOTH }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    submitSummary.unansweredCount > 0 || submitSummary.flaggedCount > 0
                      ? 'bg-[var(--color-amber-tint)] text-[var(--color-amber-med)]'
                      : 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                  }`}
                >
                  {submitSummary.unansweredCount > 0 || submitSummary.flaggedCount > 0 ? (
                    <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h2
                    id="submit-confirm-title"
                    className="font-display text-lg font-semibold text-[var(--color-ink)]"
                  >
                    Xác nhận nộp bài?
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-muted)]">
                    {submitSummary.unansweredCount > 0
                      ? `Bạn vẫn còn ${submitSummary.unansweredCount} câu chưa trả lời. Kiểm tra lại trước khi chốt điểm nhé!`
                      : submitSummary.flaggedCount > 0
                        ? `Bạn đã hoàn thành tất cả câu hỏi, nhưng còn ${submitSummary.flaggedCount} câu đang đánh dấu phân vân.`
                        : 'Bạn đã hoàn thành toàn bộ câu hỏi. Sẵn sàng xem kết quả và lời giải chi tiết!'}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-3 text-center">
                <div>
                  <p className="text-[11px] text-[var(--color-ink-muted)]">Đã làm</p>
                  <p className="font-mono text-base font-semibold text-[var(--color-sage-med)] tabular-nums">
                    {submitSummary.answeredCount}/{submitSummary.totalCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--color-ink-muted)]">Bỏ trống</p>
                  <p
                    className={`font-mono text-base font-semibold tabular-nums ${
                      submitSummary.unansweredCount > 0
                        ? 'text-[var(--color-rose-med)]'
                        : 'text-[var(--color-ink)]'
                    }`}
                  >
                    {submitSummary.unansweredCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--color-ink-muted)]">Phân vân</p>
                  <p
                    className={`font-mono text-base font-semibold tabular-nums ${
                      submitSummary.flaggedCount > 0
                        ? 'text-[var(--color-amber-med)]'
                        : 'text-[var(--color-ink)]'
                    }`}
                  >
                    {submitSummary.flaggedCount}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                {submitSummary.firstUnansweredIndex >= 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      goToQuestion(submitSummary.firstUnansweredIndex);
                      setIsSubmitConfirmOpen(false);
                    }}
                    className="min-h-[42px] rounded-lg border border-[var(--color-amber-med)]/45 bg-[var(--color-amber-tint)] px-3.5 py-2 text-xs font-semibold text-[var(--color-amber-med)] hover:opacity-90"
                  >
                    Tới câu chưa làm (#{submitSummary.firstUnansweredIndex + 1})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsSubmitConfirmOpen(false)}
                  className="min-h-[42px] rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)]"
                >
                  Làm tiếp
                </button>
                <button
                  type="button"
                  onClick={executeSubmitTest}
                  className="min-h-[42px] rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
                >
                  Xác nhận nộp bài
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
