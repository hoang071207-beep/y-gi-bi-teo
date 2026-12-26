import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Flag,
  Heart,
  Layers,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  ClinicStatus,
  FlaggedQuestionItem,
  MistakeCase,
  Subject,
} from '../types/study';
import {
  filterMistakeCases,
  getClinicStats,
  GRADUATION_STREAK,
  selectQuickClinicQuestions,
} from '../utils/clinicLogic';
import { parseStructuredExplanation } from '../utils/aiExplainFormat';
import { MathText } from './MathText';
import { PassageCard } from './PassageCard';
import { EASE_SMOOTH, SPRING_SNAPPY } from './MotionPrimitives';

interface MistakeClinicProps {
  mistakes: MistakeCase[];
  flaggedQuestions: FlaggedQuestionItem[];
  onReviewCase: (caseId: string, passed: boolean) => void;
  onDeleteCase: (caseId: string) => void;
  onStartReexamQuiz: (casesToTest: MistakeCase[]) => void;
  onStartQuickClinic: (limit: 5 | 10, subjectFilter: Subject | 'Tất cả') => void;
  onClearFlaggedQuestion: (questionId: string) => void;
  onExplainCase: (caseId: string) => Promise<void>;
  onCreateFlashcardsFromClinic?: (cases: MistakeCase[]) => void;
}

const SUBJECT_FILTERS: Array<Subject | 'Tất cả'> = [
  'Tất cả',
  'Sinh học',
  'Hóa học',
  'Toán học',
  'Tiếng Anh',
  'Khác',
];

const STATUS_FILTERS: Array<ClinicStatus | 'Tất cả'> = [
  'Đang điều trị',
  'Đã xuất viện',
  'Tất cả',
];

const BEAR_IMG = '/src/assets/images/mascot_med_bear.webp';

export const MistakeClinic: React.FC<MistakeClinicProps> = ({
  mistakes,
  flaggedQuestions,
  onReviewCase,
  onDeleteCase,
  onStartReexamQuiz,
  onStartQuickClinic,
  onClearFlaggedQuestion,
  onExplainCase,
  onCreateFlashcardsFromClinic,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<Subject | 'Tất cả'>('Tất cả');
  const [statusFilter, setStatusFilter] = useState<ClinicStatus | 'Tất cả'>(
    'Đang điều trị'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [bearError, setBearError] = useState(false);
  const [explainingIds, setExplainingIds] = useState<Set<string>>(new Set());
  const [explainErr, setExplainErr] = useState<Record<string, string>>({});

  const stats = getClinicStats(mistakes);
  const filtered = filterMistakeCases(mistakes, {
    subject: subjectFilter,
    status: statusFilter,
    searchQuery,
  });

  const activeCases = mistakes.filter((m) => m.status === 'Đang điều trị');
  const scopedFlagged = useMemo(
    () =>
      flaggedQuestions.filter(
        (f) => subjectFilter === 'Tất cả' || f.question.subject === subjectFilter
      ),
    [flaggedQuestions, subjectFilter]
  );
  const quick5Preview = useMemo(
    () =>
      selectQuickClinicQuestions({
        mistakes,
        flaggedQuestions,
        limit: 5,
        subjectFilter,
      }),
    [mistakes, flaggedQuestions, subjectFilter]
  );
  const quick10Preview = useMemo(
    () =>
      selectQuickClinicQuestions({
        mistakes,
        flaggedQuestions,
        limit: 10,
        subjectFilter,
      }),
    [mistakes, flaggedQuestions, subjectFilter]
  );

  return (
    <div className="space-y-8">
      {/* Header & Primary Action */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[var(--color-ink)]">
            Bệnh án lỗi sai
          </h1>
          <p className="mt-1.5 text-sm text-[var(--color-ink-muted)] tabular-nums">
            Đang điều trị: {stats.activeCount} ca · Cần tái khám hôm nay:{' '}
            {stats.dueCount} ca · Phân vân: {flaggedQuestions.length} câu · Đã xuất viện:{' '}
            {stats.graduatedCount} ca
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onCreateFlashcardsFromClinic && activeCases.length > 0 && (
            <button
              type="button"
              onClick={() => onCreateFlashcardsFromClinic(activeCases)}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
              <span>Tạo thẻ từ {activeCases.length} ca</span>
            </button>
          )}
          <button
            type="button"
            disabled={activeCases.length === 0}
            onClick={() => onStartReexamQuiz(activeCases)}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] disabled:opacity-45 whitespace-nowrap"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Tái khám tất cả ({activeCases.length} ca)</span>
          </button>
        </div>
      </div>

      {/* Chế độ Khám nhanh 5–10 phút */}
      <section
        aria-label="Chế độ khám nhanh 5 đến 10 phút"
        className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-4 sm:p-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-[var(--color-rose-med)]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                Khám nhanh 5–10 phút
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
              Rút gọn ưu tiên câu sai đến hạn ôn + câu từng đánh dấu phân vân
              {subjectFilter !== 'Tất cả' ? ` (đang lọc môn ${subjectFilter})` : ''} để làm nhanh trên điện thoại lúc nghỉ giải lao.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:flex sm:shrink-0 sm:items-center">
            <button
              type="button"
              disabled={quick5Preview.questions.length === 0}
              onClick={() => onStartQuickClinic(5, subjectFilter)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--color-rose-tint)] px-4 py-2.5 text-xs font-semibold text-[var(--color-rose-med)] transition-colors hover:bg-[var(--color-rose-med)] hover:text-white disabled:opacity-45 whitespace-nowrap"
            >
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Rút nhanh {Math.min(5, quick5Preview.questions.length) || 5} câu (~5 phút)
              </span>
            </button>
            <button
              type="button"
              disabled={quick10Preview.questions.length === 0}
              onClick={() => onStartQuickClinic(10, subjectFilter)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-soft)] disabled:opacity-45 whitespace-nowrap"
            >
              <Clock className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
              <span>
                Rút nhanh {Math.min(10, quick10Preview.questions.length) || 10} câu (~10 phút)
              </span>
            </button>
          </div>
        </div>

        {scopedFlagged.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-warm)] pt-3 text-xs text-[var(--color-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Flag className="h-3.5 w-3.5 text-[var(--color-amber-med)]" aria-hidden="true" />
              <span>
                Đang có <strong className="text-[var(--color-ink)]">{scopedFlagged.length}</strong> câu từng đánh dấu phân vân
                {subjectFilter !== 'Tất cả' ? ` (môn ${subjectFilter})` : ''} sẽ được ưu tiên đưa vào lượt khám nhanh.
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                const scopeLabel =
                  subjectFilter !== 'Tất cả'
                    ? `${scopedFlagged.length} câu phân vân môn ${subjectFilter}`
                    : `tất cả ${scopedFlagged.length} câu phân vân`;
                if (!window.confirm(`Xóa dấu phân vân của ${scopeLabel}?`)) return;
                scopedFlagged.forEach((f) => onClearFlaggedQuestion(f.question.id));
              }}
              className="text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-rose-med)] hover:underline whitespace-nowrap"
            >
              {subjectFilter !== 'Tất cả' ? `Xóa dấu phân vân (${subjectFilter})` : 'Xóa dấu phân vân'}
            </button>
          </div>
        )}
      </section>

      {/* Filter Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1 overflow-x-auto"
            role="group"
            aria-label="Lọc theo môn học"
          >
            {SUBJECT_FILTERS.map((subj) => (
              <button
                key={subj}
                type="button"
                onClick={() => setSubjectFilter(subj)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  subjectFilter === subj
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                {subj}
              </button>
            ))}
          </div>

          <div
            className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[var(--color-surface-soft)] p-1"
            role="group"
            aria-label="Lọc theo trạng thái điều trị"
          >
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <label className="relative block w-full lg:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--color-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo từ khóa câu hỏi..."
            className="w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] py-2 pl-9 pr-3 text-xs text-[var(--color-ink)] focus:border-[var(--color-rose-med)] focus:outline-none"
          />
        </label>
      </div>

      {/* Mistake Charts List */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-10 text-center">
          <div className="h-24 w-24 overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]">
            {!bearError ? (
              <img
                src={BEAR_IMG}
                alt="Gấu bác sĩ nhỏ đang nghỉ ngơi"
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setBearError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Heart className="h-8 w-8 text-[var(--color-rose-med)]" aria-hidden="true" />
              </div>
            )}
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-[var(--color-ink)]">
            Không có ca bệnh nào trong mục này
          </h2>
          <p className="mt-1 max-w-md text-sm text-[var(--color-ink-muted)]">
            Khi làm bài kiểm tra, bạn có thể bấm “Lưu vào Bệnh án” ở các câu bị nhầm để hệ thống nhắc ôn lại đúng 3 lần cho tới khi chắc chắn.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <AnimatePresence mode="popLayout" initial={false}>
          {filtered.map((item) => {
            const isGraduated = item.status === 'Đã xuất viện';
            const correctText =
              item.question.type === 'mcq'
                ? item.question.correctOption
                  ? `Đáp án ${item.question.correctOption}: ${
                      item.question.options?.find(
                        (o) => o.label === item.question.correctOption
                      )?.text ?? ''
                    }`
                  : 'Chưa cập nhật'
                : item.question.type === 'true_false'
                  ? item.question.subItems
                      ?.map((s) => `${s.label}) ${s.isTrue ? 'Đúng' : 'Sai'}`)
                      .join(' · ')
                  : item.question.correctAnswerText || 'Chưa cập nhật';

            return (
              <motion.article
                key={item.id}
                layout
                initial={{ opacity: 0, y: 12, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.18 } }}
                transition={{ duration: 0.25, ease: EASE_SMOOTH }}
                className="relative overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)] tabular-nums">
                      <span>{item.question.subject} · {item.diagnosis} ·</span>
                      {isGraduated ? (
                        <motion.span
                          key={`stamp-${item.id}`}
                          initial={{ scale: 1.55, rotate: -14, opacity: 0 }}
                          animate={{ scale: 1, rotate: -3, opacity: 1 }}
                          transition={SPRING_SNAPPY}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--color-sage-med)]/45 bg-[var(--color-sage-tint)] px-2 py-0.5 text-[11px] font-bold tracking-wide text-[var(--color-sage-med)] uppercase"
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>Đã xuất viện ({item.consecutiveCorrect}/{GRADUATION_STREAK})</span>
                        </motion.span>
                      ) : (
                        <span className="font-semibold text-[var(--color-rose-med)]">
                          {item.status} ({item.consecutiveCorrect}/{GRADUATION_STREAK})
                        </span>
                      )}
                    </div>
                    {/* 3-segment recovery progress bar */}
                    <div className="flex items-center gap-1" aria-hidden="true">
                      {[0, 1, 2].map((step) => (
                        <motion.span
                          key={step}
                          initial={false}
                          animate={{
                            scaleX: step < item.consecutiveCorrect ? 1 : 0.92,
                            opacity: step < item.consecutiveCorrect ? 1 : 0.35,
                          }}
                          transition={SPRING_SNAPPY}
                          className={`h-1.5 w-7 rounded-full ${
                            step < item.consecutiveCorrect
                              ? 'bg-[var(--color-sage-med)]'
                              : 'bg-[var(--color-border-warm)]'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm('Xóa ca bệnh này khỏi Bệnh án lỗi sai?')) {
                        onDeleteCase(item.id);
                      }
                    }}
                    aria-label={`Xóa ca bệnh "${item.question.prompt.slice(0, 30)}"`}
                    className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-rose-med)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {item.question.passage && (
                  <PassageCard
                    passage={item.question.passage}
                    title={item.question.passageTitle}
                    defaultExpanded={false}
                    compact
                    className="mt-3"
                  />
                )}

                <h3 className="mt-2.5 whitespace-pre-line text-base font-semibold leading-relaxed text-[var(--color-ink)] break-words">
                  <MathText text={item.question.prompt} />
                </h3>

                {item.question.type === 'true_false' &&
                  item.question.subItems &&
                  item.question.subItems.length > 0 && (
                    <ul className="mt-2.5 space-y-1.5 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-3 text-xs">
                      {item.question.subItems.map((sub) => (
                        <li
                          key={sub.label}
                          className="flex items-start justify-between gap-3 leading-relaxed text-[var(--color-ink)]"
                        >
                          <span className="min-w-0 flex-1 break-words">
                            <span className="font-semibold text-[var(--color-ink-muted)]">
                              {sub.label}){' '}
                            </span>
                            <MathText text={sub.text} />
                          </span>
                          <span
                            className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              sub.isTrue
                                ? 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                                : 'bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                            }`}
                          >
                            {sub.isTrue ? 'Đúng' : 'Sai'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[var(--color-border-warm)] pt-3 text-sm sm:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-[var(--color-ink-muted)]">
                      Lỗi từng mắc
                    </p>
                    <p className="mt-0.5 text-[var(--color-rose-med)]">
                      {item.userAnswerSummary}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-[var(--color-ink-muted)]">
                      Kiến thức chuẩn
                    </p>
                    <p className="mt-0.5 font-medium text-[var(--color-sage-med)] break-words">
                      <MathText text={correctText ?? ''} />
                    </p>
                  </div>
                </div>

                {(item.note || item.question.explanation) && (
                  <div className="mt-3 space-y-2 rounded-xl bg-[var(--color-surface-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--color-ink)]">
                    {item.note && (
                      <p>
                        <span className="font-semibold">Ghi chú của bạn: </span>
                        {item.note}
                      </p>
                    )}
                    {item.question.explanation && (() => {
                      const sections = parseStructuredExplanation(item.question.explanation);
                      const hasLabels = sections.some((s) => Boolean(s.label));
                      if (!hasLabels) {
                        return (
                          <p className="whitespace-pre-line break-words">
                            <span className="font-semibold">Giải thích: </span>
                            <MathText text={item.question.explanation} />
                          </p>
                        );
                      }
                      return (
                        <div className="space-y-1.5">
                          {sections.map((sec, sIdx) => (
                            <div key={sIdx}>
                              {sec.label && (
                                <p className="font-semibold text-[var(--color-rose-med)]">
                                  {sec.label}:
                                </p>
                              )}
                              {sec.lines.map((line, lIdx) => (
                                <p key={lIdx} className="pl-1">
                                  <MathText text={line} />
                                </p>
                              ))}
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {!isGraduated && (
                    <button
                      type="button"
                      onClick={() => onReviewCase(item.id, true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-sage-tint)] px-3.5 py-2 text-xs font-semibold text-[var(--color-sage-med)] hover:bg-[var(--color-sage-med)] hover:text-white transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Đã nhớ chắc (+1 lần)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onReviewCase(item.id, false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isGraduated ? 'Ôn lại ca này' : 'Vẫn nhầm (đặt lại 0/3)'}</span>
                  </button>

                  {!item.question.explanation && (
                    <button
                      type="button"
                      disabled={explainingIds.has(item.id)}
                      onClick={async () => {
                        setExplainingIds((prev) => new Set(prev).add(item.id));
                        setExplainErr((p) => ({ ...p, [item.id]: '' }));
                        try {
                          await onExplainCase(item.id);
                        } catch (err) {
                          setExplainErr((p) => ({
                            ...p,
                            [item.id]:
                              err instanceof Error
                                ? err.message
                                : 'Không thể tạo giải thích.',
                          }));
                        } finally {
                          setExplainingIds((prev) => {
                            const next = new Set(prev);
                            next.delete(item.id);
                            return next;
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] disabled:opacity-50 whitespace-nowrap"
                    >
                      <Sparkles
                        className={`h-3.5 w-3.5 text-[var(--color-rose-med)] ${
                          explainingIds.has(item.id) ? 'animate-spin' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {explainingIds.has(item.id) ? 'Đang giải thích...' : 'Giải thích bằng AI'}
                      </span>
                    </button>
                  )}
                </div>

                {explainErr[item.id] && (
                  <p className="mt-2 text-xs text-[var(--color-rose-med)]">
                    {explainErr[item.id]}
                  </p>
                )}
              </motion.article>
            );
          })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};
