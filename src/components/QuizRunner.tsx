import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Heart,
  RotateCcw,
  Sparkles,
  Stethoscope,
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
import { gradeQuizAttempt, isQuestionAnswered } from '../utils/quizScoring';
import { normalizePromptKey } from '../utils/clinicLogic';
import { parseStructuredExplanation } from '../utils/aiExplainFormat';
import { MathText } from './MathText';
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
  onSaveToClinic: (params: {
    question: QuizQuestion;
    userAnswerSummary: string;
    diagnosis: MistakeDiagnosis;
    note: string;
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
  onExplainQuestion: (
    question: QuizQuestion,
    correctAnswerSummary: string,
    options?: { forceRefresh?: boolean }
  ) => Promise<string>;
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

export const QuizRunner: React.FC<QuizRunnerProps> = ({
  activeQuiz,
  allQuizzes,
  onSelectQuiz,
  onFinishAttempt,
  onSaveToClinic,
  onRemoveFromClinic,
  onSaveManyToClinic,
  savedClinicQuestionIds,
  onExplainQuestion,
  onOpenStudio,
  onBackToOverview,
  persistedFlaggedIds,
  onToggleFlagQuestion,
}) => {
  const [answers, setAnswers] = useState<Record<string, UserAnswer>>({});
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);

  const goToQuestion = (nextIdx: number) => {
    setSlideDir(nextIdx >= currentIndex ? 1 : -1);
    setCurrentIndex(nextIdx);
  };
  const [secondsLeft, setSecondsLeft] = useState(() =>
    activeQuiz ? Math.max(1, activeQuiz.durationMinutes) * 60 : 0
  );
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [attemptResult, setAttemptResult] = useState<QuizAttemptResult | null>(null);
  const [timerReadyForQuizId, setTimerReadyForQuizId] = useState<string | null>(() =>
    activeQuiz ? activeQuiz.id : null
  );

  // Per-question clinic save popover state
  const [clinicDraftId, setClinicDraftId] = useState<string | null>(null);
  const [clinicDiagnosis, setClinicDiagnosis] =
    useState<MistakeDiagnosis>('Bị bẫy từ khóa');
  const [clinicNote, setClinicNote] = useState('');
  const [aiExplanations, setAiExplanations] = useState<Record<string, string>>({});
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});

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

  // Reset runner ONLY when switching to a different quiz ID (not when explanation is cached on activeQuiz)
  useEffect(() => {
    if (!activeQuizId) {
      setTimerReadyForQuizId(null);
      return;
    }
    setAnswers({});
    setFlaggedIds(new Set());
    setCurrentIndex(0);
    setSecondsLeft(Math.max(1, activeQuizDuration) * 60);
    setElapsedSeconds(0);
    setAttemptResult(null);
    setClinicDraftId(null);
    setClinicNote('');
    setTimerReadyForQuizId(activeQuizId);
  }, [activeQuizId, activeQuizDuration]);

  // Countdown timer while test is in progress
  useEffect(() => {
    if (!activeQuiz || attemptResult || timerReadyForQuizId !== activeQuiz.id) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((e) => e + 1);
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeQuiz, attemptResult, timerReadyForQuizId]);

  // Auto-submit cleanly once timer reaches 0 (only after timer was initialized for this quiz)
  useEffect(() => {
    if (
      !activeQuiz ||
      attemptResult ||
      timerReadyForQuizId !== activeQuiz.id ||
      secondsLeft > 0
    ) {
      return;
    }
    const result = gradeQuizAttempt(activeQuiz, answersRef.current, elapsedRef.current);
    setAttemptResult(result);
    onFinishRef.current(activeQuiz, result);
  }, [activeQuiz, attemptResult, secondsLeft, timerReadyForQuizId]);

  if (!activeQuiz) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-8">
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
                className="rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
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

  const handleSubmitTest = () => {
    const result = gradeQuizAttempt(activeQuiz, answers, elapsedSeconds);
    setAttemptResult(result);
    onFinishAttempt(activeQuiz, result);
  };

  const handleRetake = () => {
    setAnswers({});
    setFlaggedIds(new Set());
    setCurrentIndex(0);
    setSecondsLeft(activeQuiz.durationMinutes * 60);
    setElapsedSeconds(0);
    setAttemptResult(null);
  };

  const selectMcqOption = (qId: string, option: OptionLabel) => {
    setAnswers((prev) => ({
      ...prev,
      [qId]: { type: 'mcq', selectedOption: option },
    }));
  };

  const selectTrueFalseSub = (qId: string, subLabel: SubItemLabel, value: boolean) => {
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
  };

  const setShortAnswerText = (qId: string, text: string) => {
    setAnswers((prev) => ({
      ...prev,
      [qId]: { type: 'short_answer', text },
    }));
  };

  const toggleFlag = (question: QuizQuestion) => {
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(question.id)) next.delete(question.id);
      else next.add(question.id);
      return next;
    });
    onToggleFlagQuestion?.(question, activeQuiz.title);
  };

  const isQuestionFlagged = (qId: string) =>
    persistedFlaggedIds ? persistedFlaggedIds.has(qId) : flaggedIds.has(qId);

  // Results View
  if (attemptResult) {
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

    return (
      <div className="space-y-8">
        <CelebrationConfetti trigger={attemptResult.scoreOutOfTen >= 8} />
        <motion.section
          initial={{ opacity: 0, y: 14, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.36, ease: EASE_SMOOTH }}
          className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 sm:p-8"
        >
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="space-y-2">
              <p className="text-sm font-medium text-[var(--color-rose-med)]">
                Kết quả bài kiểm tra · {activeQuiz.subject}
              </p>
              <h1 className="font-display text-3xl font-semibold text-[var(--color-ink)]">
                {attemptResult.quizTitle}
              </h1>
              <p className="text-sm text-[var(--color-ink-muted)] tabular-nums">
                Hoàn thành trong {minsSpent} phút {secsSpent} giây · Đúng trọn vẹn{' '}
                {attemptResult.correctCount}/{attemptResult.totalCount} câu (
                {attemptResult.totalEarned}/{attemptResult.totalMax} điểm quy đổi)
              </p>
              {activeQuiz.sourceType === 'clinic' && (
                <p className="text-sm font-medium text-[var(--color-sage-med)]">
                  Phiên tái khám đã tự động cập nhật tiến độ cho các ca bệnh trong Bệnh án lỗi sai.
                </p>
              )}
            </div>

            <motion.div
              initial={{ scale: 0.82, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ ...SPRING_SNAPPY, delay: 0.12 }}
              className="rounded-2xl bg-[var(--color-rose-tint)] px-6 py-4 text-center"
            >
              <p className="text-xs font-medium text-[var(--color-rose-med)]">
                Điểm thang 10
              </p>
              <p className="mt-1 font-mono text-4xl font-semibold text-[var(--color-rose-med)] tabular-nums">
                <CountUpNumber value={attemptResult.scoreOutOfTen} decimals={2} durationMs={850} />
              </p>
            </motion.div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--color-border-warm)] pt-5">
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
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-sage-med)]/35 bg-[var(--color-sage-tint)] px-4 py-2 text-xs font-semibold text-[var(--color-sage-med)] transition-colors hover:opacity-90 whitespace-nowrap"
              >
                <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lưu tất cả câu sai ({unsavedWrongItems.length})</span>
              </motion.button>
            )}
            <button
              type="button"
              onClick={handleRetake}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Làm lại đề này</span>
            </button>
            <button
              type="button"
              onClick={onBackToOverview}
              className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
            >
              Về Tổng quan
            </button>
          </div>
        </motion.section>

        {/* Detailed Question Review */}
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-semibold text-[var(--color-ink)]">
            Chi tiết từng câu &amp; Lưu lỗi sai
          </h2>

          {activeQuiz.questions.map((question, idx) => {
            const qRes = attemptResult.questionResults[question.id];
            const isSaved =
              savedClinicQuestionIds.has(question.id) ||
              savedClinicQuestionIds.has(normalizePromptKey(question));
            const isDraftOpen = clinicDraftId === question.id;

            return (
              <div
                key={question.id}
                className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {qRes.isFullyCorrect ? (
                      <span className="inline-flex items-center gap-1.5 text-[var(--color-sage-med)]">
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Câu {idx + 1} · Chính xác ({qRes.earnedPoints}/{qRes.maxPoints}đ)
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[var(--color-rose-med)]">
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Câu {idx + 1} · Cần xem lại ({qRes.earnedPoints}/{qRes.maxPoints}đ)
                        </span>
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
                        className="group relative inline-flex items-center gap-1.5 overflow-visible rounded-lg border border-[var(--color-sage-med)]/30 bg-[var(--color-sage-tint)] px-2.5 py-1 text-xs font-semibold text-[var(--color-sage-med)] transition-colors hover:border-[var(--color-rose-med)]/45 hover:bg-[var(--color-rose-tint)] hover:text-[var(--color-rose-med)] whitespace-nowrap"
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
                        <span className="group-hover:hidden">Đã lưu vào Bệnh án</span>
                        <span className="hidden group-hover:inline">Bấm để gỡ khỏi Bệnh án</span>
                      </motion.button>
                      <button
                        type="button"
                        onClick={() => {
                          setClinicDraftId(isDraftOpen ? null : question.id);
                          setClinicNote('');
                        }}
                        className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)] whitespace-nowrap"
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:border-[var(--color-rose-med)]/45 hover:bg-[var(--color-rose-tint)] hover:text-[var(--color-rose-med)] whitespace-nowrap"
                    >
                      <Stethoscope className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
                      <span>Lưu vào Bệnh án</span>
                    </motion.button>
                  )}
                </div>

                {/* Inline diagnosis/note editor directly under header (never hidden at bottom!) */}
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

                <p className="mt-3 text-base font-medium text-[var(--color-ink)] break-words">
                  <MathText text={question.prompt} />
                </p>

                {question.type === 'mcq' && question.options && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {question.options.map((opt, optIdx) => {
                      const userAns = answers[question.id];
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
                      const userAns = answers[question.id];
                      const userChoice =
                        userAns?.type === 'true_false'
                          ? userAns.selections[sub.label]
                          : undefined;
                      const matched = userChoice === sub.isTrue;
                      return (
                        <div
                          key={`${question.id}-${sub.label}-${subIdx}`}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-sm ${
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
                  <p className="mt-3 text-sm text-[var(--color-ink)]">
                    Bạn trả lời: <span className="font-semibold">{qRes.userAnswerSummary}</span> · Đáp án chuẩn:{' '}
                    <span className="font-semibold text-[var(--color-sage-med)]">
                      {qRes.correctAnswerSummary}
                    </span>
                  </p>
                )}

                {(question.explanation || aiExplanations[question.id]) ? (
                  (() => {
                    const rawExplain = aiExplanations[question.id] ?? question.explanation ?? '';
                    const sections = parseStructuredExplanation(rawExplain);
                    const hasLabels = sections.some((s) => Boolean(s.label));
                    const isLoadingThis = explainingId === question.id;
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

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-warm)]/60 pt-2">
                          <button
                            type="button"
                            disabled={isLoadingThis}
                            onClick={async () => {
                              setExplainingId(question.id);
                              setExplainErrors((prev) => ({ ...prev, [question.id]: '' }));
                              try {
                                const text = await onExplainQuestion(
                                  question,
                                  qRes.correctAnswerSummary,
                                  { forceRefresh: true }
                                );
                                setAiExplanations((prev) => ({ ...prev, [question.id]: text }));
                              } catch (err) {
                                setExplainErrors((prev) => ({
                                  ...prev,
                                  [question.id]:
                                    err instanceof Error
                                      ? err.message
                                      : 'Không thể lấy giải thích chi tiết từ AI.',
                                }));
                              } finally {
                                setExplainingId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-rose-med)] disabled:opacity-60"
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
                          {explainErrors[question.id] && (
                            <span className="text-[11px] text-[var(--color-rose-med)]">
                              {explainErrors[question.id]}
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
                  })()
                ) : (
                  <div className="mt-3">
                    <button
                      type="button"
                      disabled={explainingId === question.id}
                      onClick={async () => {
                        setExplainingId(question.id);
                        setExplainErrors((prev) => ({ ...prev, [question.id]: '' }));
                        try {
                          const text = await onExplainQuestion(
                            question,
                            qRes.correctAnswerSummary
                          );
                          setAiExplanations((prev) => ({ ...prev, [question.id]: text }));
                        } catch (err) {
                          setExplainErrors((prev) => ({
                            ...prev,
                            [question.id]:
                              err instanceof Error
                                ? err.message
                                : 'Không thể lấy giải thích từ AI.',
                          }));
                        } finally {
                          setExplainingId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] transition-all hover:border-[var(--color-rose-med)]/40 hover:bg-[var(--color-surface-soft)] active:scale-[0.98] disabled:opacity-60"
                    >
                      <Sparkles
                        className={`h-3.5 w-3.5 text-[var(--color-rose-med)] ${
                          explainingId === question.id ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {explainingId === question.id
                          ? 'Đang hỏi gia sư AI...'
                          : explainErrors[question.id]
                            ? 'Thử hỏi lại gia sư AI'
                            : 'Giải thích câu này bằng AI'}
                      </span>
                    </button>
                    {explainingId === question.id && (
                      <div
                        aria-live="polite"
                        className="animate-ai-shimmer mt-2 h-10 w-full rounded-xl border border-[var(--color-border-warm)]"
                      />
                    )}
                    {explainErrors[question.id] && (
                      <p className="mt-1.5 text-xs text-[var(--color-rose-med)]">
                        {explainErrors[question.id]}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>
    );
  }

  // Active Test View
  const currentQuestion = activeQuiz.questions[currentIndex];
  const currentAnswer = answers[currentQuestion.id];
  const answeredCount = activeQuiz.questions.filter((q) =>
    isQuestionAnswered(q, answers[q.id])
  ).length;
  const formattedTime = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(
    secondsLeft % 60
  ).padStart(2, '0')}`;

  return (
    <div className="space-y-6">
      {/* Test Header Bar + Live Progress Bar */}
      <div className="overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)]">
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[var(--color-ink)]">
            {activeQuiz.title}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--color-ink-muted)] tabular-nums">
            {activeQuiz.subject} · Đã làm {answeredCount}/{activeQuiz.questions.length} câu
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-surface-soft)] px-3.5 py-2 font-mono text-sm font-semibold text-[var(--color-ink)] tabular-nums">
            <Clock className="h-4 w-4 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>{formattedTime}</span>
          </div>
          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            transition={SPRING_SNAPPY}
            onClick={handleSubmitTest}
            className="rounded-lg bg-[var(--color-rose-med)] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
          >
            Nộp bài
          </motion.button>
        </div>
      </div>
      <div className="h-1 w-full bg-[var(--color-surface-soft)]">
        <motion.div
          className="h-full bg-[var(--color-rose-med)]"
          initial={false}
          animate={{
            width: `${Math.round(
              (answeredCount / Math.max(1, activeQuiz.questions.length)) * 100
            )}%`,
          }}
          transition={SPRING_SNAPPY}
        />
      </div>
      </div>

      {/* Main Stage + Question Palette */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="surface-elevated overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 sm:p-8 lg:col-span-8">
          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentQuestion.id}
            initial={{ opacity: 0, x: slideDir * 22 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDir * -22 }}
            transition={{ duration: 0.2, ease: EASE_SMOOTH }}
          >
          <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border-warm)] pb-4">
            <p className="text-xs font-semibold text-[var(--color-rose-med)] tabular-nums">
              Câu {currentIndex + 1} / {activeQuiz.questions.length} ·{' '}
              {currentQuestion.type === 'mcq'
                ? 'Trắc nghiệm 4 lựa chọn'
                : currentQuestion.type === 'true_false'
                  ? 'Đúng / Sai (4 ý)'
                  : 'Trả lời ngắn'}
            </p>

            <button
              type="button"
              onClick={() => toggleFlag(currentQuestion)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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

          <p className="mt-5 text-lg font-medium leading-relaxed text-[var(--color-ink)] break-words">
            <MathText text={currentQuestion.prompt} />
          </p>

          {/* MCQ Options */}
          {currentQuestion.type === 'mcq' && currentQuestion.options && (
            <div className="mt-6 space-y-3" role="radiogroup" aria-label="Các phương án trả lời">
              {currentQuestion.options.map((opt, optIdx) => {
                const isSelected =
                  currentAnswer?.type === 'mcq' &&
                  currentAnswer.selectedOption === opt.label;
                return (
                  <motion.button
                    key={`${currentQuestion.id}-${opt.label}-${optIdx}`}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    whileTap={{ scale: 0.985 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => selectMcqOption(currentQuestion.id, opt.label)}
                    className={`flex w-full items-start gap-3.5 rounded-xl border p-4 text-left text-sm transition-colors ${
                      isSelected
                        ? 'border-[var(--color-rose-med)] bg-[var(--color-rose-tint)] font-semibold text-[var(--color-ink)]'
                        : 'border-[var(--color-border-warm)] bg-[var(--color-canvas)] text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)]'
                    }`}
                  >
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-semibold ${
                        isSelected
                          ? 'bg-[var(--color-rose-med)] text-white'
                          : 'bg-[var(--color-surface)] text-[var(--color-ink-muted)] border border-[var(--color-border-warm)]'
                      }`}
                    >
                      {opt.label}
                    </span>
                    <span className="pt-0.5 leading-relaxed min-w-0 break-words">
                      <MathText text={opt.text} />
                    </span>
                  </motion.button>
                );
              })}
            </div>
          )}

          {/* True/False 4 Sub-items */}
          {currentQuestion.type === 'true_false' && currentQuestion.subItems && (
            <div className="mt-6 space-y-3">
              {currentQuestion.subItems.map((sub, subIdx) => {
                const val =
                  currentAnswer?.type === 'true_false'
                    ? currentAnswer.selections[sub.label]
                    : undefined;
                return (
                  <div
                    key={`${currentQuestion.id}-${sub.label}-${subIdx}`}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-4 sm:flex-row sm:items-center"
                  >
                    <p className="text-sm leading-relaxed text-[var(--color-ink)] min-w-0 break-words">
                      <span className="font-semibold">{sub.label})</span> <MathText text={sub.text} />
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          selectTrueFalseSub(currentQuestion.id, sub.label, true)
                        }
                        aria-pressed={val === true}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          val === true
                            ? 'bg-[var(--color-sage-med)] text-white'
                            : 'border border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                        }`}
                      >
                        Đúng
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          selectTrueFalseSub(currentQuestion.id, sub.label, false)
                        }
                        aria-pressed={val === false}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
                value={
                  currentAnswer?.type === 'short_answer' ? currentAnswer.text : ''
                }
                onChange={(e) =>
                  setShortAnswerText(currentQuestion.id, e.target.value)
                }
                placeholder="Ví dụ: 900 hoặc 8,2"
                className="mt-2 w-full max-w-sm rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-3 font-mono text-base text-[var(--color-ink)] focus:border-[var(--color-rose-med)] focus:outline-none"
              />
            </div>
          )}
          </motion.div>
          </AnimatePresence>

          {/* Navigation Footer */}
          <div className="mt-8 flex items-center justify-between border-t border-[var(--color-border-warm)] pt-5">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => goToQuestion(Math.max(0, currentIndex - 1))}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] disabled:opacity-40 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Câu trước</span>
            </button>

            {currentIndex < activeQuiz.questions.length - 1 ? (
              <button
                type="button"
                onClick={() =>
                  goToQuestion(Math.min(activeQuiz.questions.length - 1, currentIndex + 1))
                }
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-ink)] px-4 py-2 text-xs font-semibold text-[var(--color-canvas)] hover:opacity-90 whitespace-nowrap"
              >
                <span>Câu tiếp theo</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitTest}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
              >
                <span>Nộp bài &amp; Xem điểm</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Question Palette */}
        <aside className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 lg:col-span-4">
          <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
            Danh sách câu hỏi
          </h2>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
            Bấm số câu để chuyển nhanh
          </p>

          <div className="mt-4 grid grid-cols-5 gap-2">
            {activeQuiz.questions.map((q, idx) => {
              const answered = isQuestionAnswered(q, answers[q.id]);
              const flagged = isQuestionFlagged(q.id);
              const isCurrent = idx === currentIndex;

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => goToQuestion(idx)}
                  aria-label={`Câu ${idx + 1}${answered ? ' - Đã làm' : ' - Chưa làm'}${flagged ? ' - Đã đánh dấu' : ''}`}
                  className={`relative flex h-10 items-center justify-center rounded-lg font-mono text-xs font-semibold transition-colors tabular-nums ${
                    isCurrent
                      ? 'bg-[var(--color-rose-med)] text-white'
                      : answered
                        ? 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)] border border-[var(--color-sage-med)]/30'
                        : 'bg-[var(--color-canvas)] text-[var(--color-ink-muted)] border border-[var(--color-border-warm)] hover:text-[var(--color-ink)]'
                  }`}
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

          <div className="mt-5 space-y-1.5 border-t border-[var(--color-border-warm)] pt-4 text-xs text-[var(--color-ink-muted)]">
            <p>· Đang chọn: Nền hồng đậm</p>
            <p>· Đã trả lời: Nền xanh lá dịu</p>
            <p>· Đánh dấu xem lại: Chấm vàng góc phải</p>
          </div>
        </aside>
      </div>
    </div>
  );
};
