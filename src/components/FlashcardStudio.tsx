import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { FlashcardItem, QuizPack, Subject } from '../types/study';

interface FlashcardStudioProps {
  flashcards: FlashcardItem[];
  quizzes: QuizPack[];
  onAddFlashcard: (item: Omit<FlashcardItem, 'id' | 'createdAt' | 'mastered'>) => void;
  onImportFromQuiz: (quizId: string) => void;
  onToggleMastered: (id: string) => void;
  onDeleteFlashcard: (id: string) => void;
}

const SUBJECTS: Array<Subject | 'Tất cả'> = [
  'Tất cả',
  'Sinh học',
  'Hóa học',
  'Toán học',
  'Khác',
];

export const FlashcardStudio: React.FC<FlashcardStudioProps> = ({
  flashcards,
  quizzes,
  onAddFlashcard,
  onImportFromQuiz,
  onToggleMastered,
  onDeleteFlashcard,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<Subject | 'Tất cả'>('Tất cả');
  const [showMasteredOnly, setShowMasteredOnly] = useState<'pending' | 'all'>('pending');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newSubject, setNewSubject] = useState<Subject>('Sinh học');
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState(quizzes[0]?.id ?? '');

  const filteredCards = useMemo(() => {
    return flashcards.filter((card) => {
      if (subjectFilter !== 'Tất cả' && card.subject !== subjectFilter) return false;
      if (showMasteredOnly === 'pending' && card.mastered) return false;
      return true;
    });
  }, [flashcards, subjectFilter, showMasteredOnly]);

  const safeIndex =
    filteredCards.length > 0 ? Math.min(currentIndex, filteredCards.length - 1) : 0;
  const currentCard = filteredCards[safeIndex];

  useEffect(() => {
    setIsFlipped(false);
  }, [safeIndex, subjectFilter, showMasteredOnly]);

  const masteredCount = flashcards.filter((c) => c.mastered).length;

  const handleCreateCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    onAddFlashcard({
      subject: newSubject,
      front: newFront.trim(),
      back: newBack.trim(),
    });
    setNewFront('');
    setNewBack('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[var(--color-ink)]">
            Thẻ ghi nhớ nhanh (Active Recall)
          </h1>
          <p className="mt-1.5 text-sm text-[var(--color-ink-muted)] tabular-nums">
            Tổng {flashcards.length} thẻ · Đã thuộc {masteredCount} thẻ · Còn lại{' '}
            {flashcards.length - masteredCount} thẻ
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{showAddForm ? 'Đóng khung thêm thẻ' : 'Thêm thẻ ghi nhớ'}</span>
        </button>
      </div>

      {showAddForm && (
        <div className="grid grid-cols-1 gap-6 rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 lg:grid-cols-12">
          <form onSubmit={handleCreateCard} className="space-y-3 lg:col-span-7">
            <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
              Viết thẻ mới
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Môn học
                <select
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value as Subject)}
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm text-[var(--color-ink)]"
                >
                  <option value="Sinh học">Sinh học</option>
                  <option value="Hóa học">Hóa học</option>
                  <option value="Toán học">Toán học</option>
                  <option value="Khác">Khác</option>
                </select>
              </label>
              <label className="block text-xs font-medium text-[var(--color-ink-muted)] sm:col-span-2">
                Mặt trước (Câu hỏi / Khái niệm)
                <input
                  type="text"
                  value={newFront}
                  onChange={(e) => setNewFront(e.target.value)}
                  placeholder="Ví dụ: Điều kiện cân bằng Hardy-Weinberg?"
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm text-[var(--color-ink)]"
                  required
                />
              </label>
            </div>
            <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Mặt sau (Đáp án / Mẹo nhớ)
              <textarea
                rows={2}
                value={newBack}
                onChange={(e) => setNewBack(e.target.value)}
                placeholder="Quần thể lớn, giao phối ngẫu nhiên, không đột biến, không chọn lọc, không di nhập gen."
                className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm text-[var(--color-ink)]"
                required
              />
            </label>
            <button
              type="submit"
              className="rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
            >
              Lưu thẻ mới
            </button>
          </form>

          <div className="space-y-3 border-t border-[var(--color-border-warm)] pt-4 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
              Chuyển đề thi thành thẻ ghi nhớ
            </h2>
            <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
              Chọn một bộ đề trong kho để tách toàn bộ câu hỏi và đáp án thành thẻ lật ôn nhanh trước khi ngủ.
            </p>
            <select
              value={selectedQuizId}
              onChange={(e) => setSelectedQuizId(e.target.value)}
              aria-label="Chọn bộ đề để tạo thẻ"
              className="w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm text-[var(--color-ink)]"
            >
              {quizzes.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title} ({q.questions.length} câu)
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedQuizId}
              onClick={() => {
                if (selectedQuizId) onImportFromQuiz(selectedQuizId);
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] disabled:opacity-45"
            >
              <Layers className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
              <span>Tạo thẻ từ bộ đề này</span>
            </button>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-4">
        <div
          className="flex max-w-full items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1 overflow-x-auto"
          role="group"
          aria-label="Lọc thẻ theo môn"
        >
          {SUBJECTS.map((subj) => (
            <button
              key={subj}
              type="button"
              onClick={() => {
                setSubjectFilter(subj);
                setCurrentIndex(0);
              }}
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
          className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-[var(--color-surface-soft)] p-1"
          role="group"
          aria-label="Trạng thái thẻ"
        >
          <button
            type="button"
            onClick={() => {
              setShowMasteredOnly('pending');
              setCurrentIndex(0);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showMasteredOnly === 'pending'
                ? 'bg-white text-[var(--color-ink)] shadow-xs'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            Thẻ cần ôn
          </button>
          <button
            type="button"
            onClick={() => {
              setShowMasteredOnly('all');
              setCurrentIndex(0);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showMasteredOnly === 'all'
                ? 'bg-white text-[var(--color-ink)] shadow-xs'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            Tất cả thẻ
          </button>
        </div>
      </div>

      {/* Interactive Flip Card */}
      {!currentCard ? (
        <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 sm:p-10 text-center">
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
            {showMasteredOnly === 'pending' && flashcards.length > 0
              ? 'Bạn đã thuộc hết các thẻ trong mục này rồi!'
              : 'Chưa có thẻ ghi nhớ nào'}
          </h2>
          <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
            Chuyển sang “Tất cả thẻ” để ôn lại hoặc tạo thêm thẻ mới từ đề thi có sẵn.
          </p>
        </div>
      ) : (
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 break-words text-xs font-medium text-[var(--color-ink-muted)] tabular-nums">
                {currentCard.subject} · Thẻ {safeIndex + 1} / {filteredCards.length} ·{' '}
                {currentCard.mastered ? 'Đã thuộc' : 'Đang ghi nhớ'}
              </p>
              <button
                type="button"
                onClick={() => onDeleteFlashcard(currentCard.id)}
                aria-label="Xóa thẻ này"
                className="shrink-0 rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-rose-med)]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsFlipped((f) => !f)}
              className="mt-5 flex min-h-[210px] w-full flex-col items-center justify-center rounded-xl bg-[var(--color-surface-soft)] px-4 py-6 sm:px-6 sm:py-8 text-center transition-colors hover:bg-[var(--color-border-warm)]/45 focus-visible:outline-2 focus-visible:outline-[var(--color-rose-med)]"
            >
              <p className="text-xs font-semibold text-[var(--color-rose-med)]">
                {isFlipped ? 'Đáp án & Mẹo ghi nhớ' : 'Câu hỏi / Khái niệm (Bấm để lật thẻ)'}
              </p>
              <p className="mt-3 w-full max-w-xl min-w-0 break-words text-base sm:text-lg font-medium leading-relaxed text-[var(--color-ink)]">
                {isFlipped ? currentCard.back : currentCard.front}
              </p>
            </button>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] disabled:opacity-40 whitespace-nowrap"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Trước</span>
                </button>
                <button
                  type="button"
                  disabled={safeIndex >= filteredCards.length - 1}
                  onClick={() =>
                    setCurrentIndex((i) => Math.min(filteredCards.length - 1, i + 1))
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] disabled:opacity-40 whitespace-nowrap"
                >
                  <span>Sau</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => onToggleMastered(currentCard.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  currentCard.mastered
                    ? 'border border-[var(--color-border-warm)] bg-[var(--color-canvas)] text-[var(--color-ink-muted)]'
                    : 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)] hover:bg-[var(--color-sage-med)] hover:text-white'
                }`}
              >
                {currentCard.mastered ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Đưa về cần ôn lại</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Đánh dấu đã thuộc</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
