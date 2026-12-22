import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Heart,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ClinicStatus, MistakeCase, Subject } from '../types/study';
import { getCachedAiExplanation } from '../utils/aiExplainCache';
import {
  filterMistakeCases,
  formatNextReviewStatus,
  getClinicStats,
  GRADUATION_STREAK,
} from '../utils/clinicLogic';

interface MistakeClinicProps {
  mistakes: MistakeCase[];
  onReviewCase: (caseId: string, passed: boolean) => void;
  onDeleteCase: (caseId: string) => void;
  onStartReexamQuiz: (casesToTest: MistakeCase[]) => void;
  onExplainCase: (caseId: string) => Promise<void>;
}

const SUBJECT_FILTERS: Array<Subject | 'Tất cả'> = [
  'Tất cả',
  'Sinh học',
  'Hóa học',
  'Toán học',
  'Khác',
];

const STATUS_FILTERS: Array<ClinicStatus | 'Tất cả'> = [
  'Đang điều trị',
  'Đã xuất viện',
  'Tất cả',
];

const BEAR_IMG = '/src/assets/images/mascot_med_bear_1797948464664.jpg';

export const MistakeClinic: React.FC<MistakeClinicProps> = ({
  mistakes,
  onReviewCase,
  onDeleteCase,
  onStartReexamQuiz,
  onExplainCase,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<Subject | 'Tất cả'>('Tất cả');
  const [statusFilter, setStatusFilter] = useState<ClinicStatus | 'Tất cả'>(
    'Đang điều trị'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [bearError, setBearError] = useState(false);
  const [explainingId, setExplainingId] = useState<string | null>(null);
  const [explainErr, setExplainErr] = useState<Record<string, string>>({});

  const stats = getClinicStats(mistakes);
  const filtered = filterMistakeCases(mistakes, {
    subject: subjectFilter,
    status: statusFilter,
    searchQuery,
  });

  const activeCases = mistakes.filter((m) => m.status === 'Đang điều trị');

  return (
    <div className="space-y-8">
      {/* Header & Primary Action */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold text-[var(--color-ink)] sm:text-3xl">
            Bệnh án lỗi sai
          </h1>
          <p className="mt-1.5 text-sm text-[var(--color-ink-muted)] tabular-nums">
            Đang điều trị: {stats.activeCount} ca · Cần tái khám hôm nay:{' '}
            {stats.dueCount} ca · Đã xuất viện: {stats.graduatedCount} ca
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
            Mọi câu làm sai được tự động ghi nhận và nhắc ôn ngắt quãng theo nhịp 1 ngày → 3 ngày → 7 ngày.
          </p>
        </div>

        <button
          type="button"
          disabled={activeCases.length === 0}
          onClick={() => onStartReexamQuiz(activeCases)}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] disabled:opacity-45 whitespace-nowrap"
        >
          <Play className="h-4 w-4" aria-hidden="true" />
          <span>Chữa bệnh ngay ({activeCases.length} ca)</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div
            className="flex max-w-full items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1 overflow-x-auto"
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
                    ? 'bg-white text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                {subj}
              </button>
            ))}
          </div>

          <div
            className="flex max-w-full items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1 overflow-x-auto"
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
                    ? 'bg-white text-[var(--color-ink)] shadow-xs'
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
        <div className="flex flex-col items-center rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-8 text-center sm:p-10">
          <div className="h-24 w-24 overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]">
            {!bearError ? (
              <img
                src={BEAR_IMG}
                alt="Gấu bác sĩ nhỏ đang nghỉ ngơi"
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
            Mỗi khi làm bài kiểm tra, các câu sai sẽ tự động được đưa vào đây để hệ thống nhắc ôn ngắt quãng (1 → 3 → 7 ngày) cho tới khi vững hoàn toàn.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const isGraduated = item.status === 'Đã xuất viện';
            const correctText =
              item.question.type === 'mcq'
                ? `Đáp án ${item.question.correctOption}: ${
                    item.question.options?.find(
                      (o) => o.label === item.question.correctOption
                    )?.text ?? ''
                  }`
                : item.question.type === 'true_false'
                  ? item.question.subItems
                      ?.map((s) => `${s.label}) ${s.isTrue ? 'Đúng' : 'Sai'}`)
                      .join(' · ')
                  : item.question.correctAnswerText;

            const cachedOrSavedExplanation = getCachedAiExplanation(
              item.question,
              correctText
            );
            const scheduleStatus = formatNextReviewStatus(item);

            return (
              <article
                key={item.id}
                className="min-w-0 rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-xs font-medium text-[var(--color-ink-muted)] tabular-nums">
                      {item.question.subject} · {item.diagnosis} ·{' '}
                      <span
                        className={
                          isGraduated
                            ? 'font-semibold text-[var(--color-sage-med)]'
                            : 'font-semibold text-[var(--color-rose-med)]'
                        }
                      >
                        {item.status} ({item.consecutiveCorrect}/{GRADUATION_STREAK})
                      </span>
                    </p>
                    <p className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--color-ink-muted)] tabular-nums">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{scheduleStatus} · Nhịp ôn 1 → 3 → 7 ngày</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onDeleteCase(item.id)}
                    aria-label={`Xóa ca bệnh "${item.question.prompt.slice(0, 30)}"`}
                    className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-rose-med)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <h3 className="mt-2.5 break-words text-base font-semibold leading-relaxed text-[var(--color-ink)]">
                  {item.question.prompt}
                </h3>

                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-[var(--color-border-warm)] pt-3 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--color-ink-muted)]">
                      Lỗi từng mắc
                    </p>
                    <p className="mt-0.5 break-words text-[var(--color-rose-med)]">
                      {item.userAnswerSummary}
                    </p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--color-ink-muted)]">
                      Kiến thức chuẩn
                    </p>
                    <p className="mt-0.5 break-words font-medium text-[var(--color-sage-med)]">
                      {correctText}
                    </p>
                  </div>
                </div>

                {(item.note || cachedOrSavedExplanation) && (
                  <div className="mt-3 break-words rounded-xl bg-[var(--color-surface-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--color-ink)]">
                    {item.note && (
                      <p>
                        <span className="font-semibold">Ghi chú của bạn: </span>
                        {item.note}
                      </p>
                    )}
                    {cachedOrSavedExplanation && (
                      <p className={item.note ? 'mt-1' : ''}>
                        <span className="font-semibold">Giải thích: </span>
                        {cachedOrSavedExplanation}
                      </p>
                    )}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {!isGraduated && (
                    <>
                      <button
                        type="button"
                        onClick={() => onStartReexamQuiz([item])}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-rose-med)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] transition-colors whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Chữa bệnh ngay</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onReviewCase(item.id, true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-sage-tint)] px-3.5 py-2 text-xs font-semibold text-[var(--color-sage-med)] hover:bg-[var(--color-sage-med)] hover:text-white transition-colors whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Đã nhớ chắc (+1 lần)</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => onReviewCase(item.id, false)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isGraduated ? 'Ôn lại ca này' : 'Vẫn nhầm (đặt lại 0/3)'}</span>
                  </button>

                  {!cachedOrSavedExplanation && (
                    <button
                      type="button"
                      disabled={explainingId === item.id}
                      onClick={async () => {
                        setExplainingId(item.id);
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
                          setExplainingId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] disabled:opacity-50 whitespace-nowrap"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
                      <span>
                        {explainingId === item.id ? 'Đang giải thích...' : 'Giải thích bằng AI'}
                      </span>
                    </button>
                  )}
                </div>

                {explainErr[item.id] && (
                  <p className="mt-2 text-xs text-[var(--color-rose-med)]">
                    {explainErr[item.id]}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
