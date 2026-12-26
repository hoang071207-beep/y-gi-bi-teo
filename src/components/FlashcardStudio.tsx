import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { FlashcardItem, QuizPack, Subject } from '../types/study';
import { parseBulkFlashcards } from '../utils/flashcardParser';
import { MathText } from './MathText';
import { EASE_SMOOTH, SPRING_GENTLE } from './MotionPrimitives';

interface FlashcardStudioProps {
  flashcards: FlashcardItem[];
  quizzes: QuizPack[];
  onAddFlashcard: (item: Omit<FlashcardItem, 'id' | 'createdAt' | 'mastered'>) => void;
  onAddBulkFlashcards: (
    items: Array<Omit<FlashcardItem, 'id' | 'createdAt' | 'mastered'>>
  ) => void;
  onImportFromQuiz: (quizId: string) => void;
  onToggleMastered: (id: string) => void;
  onDeleteFlashcard: (id: string) => void;
}

const SUBJECTS: Array<Subject | 'Tất cả'> = [
  'Tất cả',
  'Sinh học',
  'Hóa học',
  'Toán học',
  'Tiếng Anh',
  'Khác',
];

export const FlashcardStudio: React.FC<FlashcardStudioProps> = ({
  flashcards,
  quizzes,
  onAddFlashcard,
  onAddBulkFlashcards,
  onImportFromQuiz,
  onToggleMastered,
  onDeleteFlashcard,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<Subject | 'Tất cả'>('Tất cả');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'mastered' | 'all'>(
    'pending'
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [addMode, setAddMode] = useState<'single' | 'bulk'>('single');
  const [newSubject, setNewSubject] = useState<Subject>('Sinh học');
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [selectedQuizId, setSelectedQuizId] = useState(quizzes[0]?.id ?? '');
  const [slideDir, setSlideDir] = useState<1 | -1>(1);

  const parsedBulk = useMemo(
    () => parseBulkFlashcards(bulkText, newSubject),
    [bulkText, newSubject]
  );

  const subjectScopedCards = useMemo(() => {
    return flashcards.filter(
      (card) => subjectFilter === 'Tất cả' || card.subject === subjectFilter
    );
  }, [flashcards, subjectFilter]);

  const filteredCards = useMemo(() => {
    return subjectScopedCards.filter((card) => {
      if (statusFilter === 'pending' && card.mastered) return false;
      if (statusFilter === 'mastered' && !card.mastered) return false;
      return true;
    });
  }, [subjectScopedCards, statusFilter]);

  const safeIndex =
    filteredCards.length > 0 ? Math.min(currentIndex, filteredCards.length - 1) : 0;
  const currentCard = filteredCards[safeIndex];

  useEffect(() => {
    if (filteredCards.length === 0 && currentIndex !== 0) {
      setCurrentIndex(0);
    } else if (filteredCards.length > 0 && currentIndex >= filteredCards.length) {
      setCurrentIndex(filteredCards.length - 1);
    }
  }, [filteredCards.length, currentIndex]);

  useEffect(() => {
    setIsFlipped(false);
  }, [currentCard?.id, subjectFilter, statusFilter]);

  useEffect(() => {
    if (!quizzes.some((q) => q.id === selectedQuizId)) {
      setSelectedQuizId(quizzes[0]?.id ?? '');
    }
  }, [quizzes, selectedQuizId]);

  const masteredCount = flashcards.filter((c) => c.mastered).length;
  const scopedMasteredCount = subjectScopedCards.filter((c) => c.mastered).length;
  const scopedPendingCount = subjectScopedCards.length - scopedMasteredCount;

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
    setStatusFilter('pending');
    if (subjectFilter !== 'Tất cả' && subjectFilter !== newSubject) {
      setSubjectFilter('Tất cả');
    }
    setCurrentIndex(0);
  };

  const handleCreateBulk = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedBulk.items.length === 0) return;
    onAddBulkFlashcards(parsedBulk.items);
    setBulkText('');
    setShowAddForm(false);
    setStatusFilter('pending');
    setCurrentIndex(0);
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
        <div className="grid grid-cols-1 gap-6 rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 sm:p-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                {addMode === 'single' ? 'Viết thẻ mới' : 'Nhập nhanh nhiều thẻ'}
              </h2>
              <div
                className="flex items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1"
                role="group"
                aria-label="Chế độ tạo thẻ"
              >
                <button
                  type="button"
                  onClick={() => setAddMode('single')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    addMode === 'single'
                      ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  Từng thẻ
                </button>
                <button
                  type="button"
                  onClick={() => setAddMode('bulk')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    addMode === 'bulk'
                      ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <FilePlus2 className="h-3 w-3" aria-hidden="true" />
                  <span>Nhập hàng loạt</span>
                </button>
              </div>
            </div>

            {addMode === 'single' ? (
              <form onSubmit={handleCreateCard} className="space-y-3">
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
                      <option value="Tiếng Anh">Tiếng Anh</option>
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
            ) : (
              <form onSubmit={handleCreateBulk} className="space-y-3">
                <label className="block text-xs font-medium text-[var(--color-ink-muted)] sm:max-w-[220px]">
                  Áp dụng cho môn học
                  <select
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value as Subject)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm text-[var(--color-ink)]"
                  >
                    <option value="Sinh học">Sinh học</option>
                    <option value="Hóa học">Hóa học</option>
                    <option value="Toán học">Toán học</option>
                    <option value="Tiếng Anh">Tiếng Anh</option>
                    <option value="Khác">Khác</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Mỗi dòng một thẻ theo mẫu <code className="font-mono text-[var(--color-rose-med)]">Mặt trước | Mặt sau</code>
                  <textarea
                    rows={5}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={`Ví dụ:\nEnzyme nối các đoạn Okazaki? | ADN ligase\nCông thức tính pH acid mạnh | pH = -lg[H+]\nĐạo hàm của ln(x) | 1/x (với x > 0)`}
                    className="mt-1.5 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-3 font-mono text-xs leading-relaxed text-[var(--color-ink)]"
                  />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--color-ink-muted)] tabular-nums">
                    Phát hiện{' '}
                    <strong className="text-[var(--color-sage-med)]">
                      {parsedBulk.items.length} thẻ hợp lệ
                    </strong>
                    {parsedBulk.skippedLines > 0 && (
                      <span className="ml-1.5 text-[var(--color-amber-med)]">
                        (bỏ qua {parsedBulk.skippedLines} dòng thiếu dấu |)
                      </span>
                    )}
                  </span>
                  <button
                    type="submit"
                    disabled={parsedBulk.items.length === 0}
                    className="rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] disabled:opacity-45"
                  >
                    Thêm {parsedBulk.items.length} thẻ vào bộ nhớ
                  </button>
                </div>
              </form>
            )}
          </div>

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
          className="flex items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1 overflow-x-auto"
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
                  ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                  : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {subj}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1 overflow-x-auto"
          role="group"
          aria-label="Trạng thái thẻ"
        >
          <button
            type="button"
            onClick={() => {
              setStatusFilter('pending');
              setCurrentIndex(0);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              statusFilter === 'pending'
                ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            Chưa thuộc ({scopedPendingCount})
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('mastered');
              setCurrentIndex(0);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              statusFilter === 'mastered'
                ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            Đã thuộc ({scopedMasteredCount})
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setCurrentIndex(0);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              statusFilter === 'all'
                ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
            }`}
          >
            Tất cả ({subjectScopedCards.length})
          </button>
        </div>
      </div>

      {/* Interactive Flip Card */}
      {!currentCard ? (
        <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-10 text-center">
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
            {statusFilter === 'pending' && subjectScopedCards.length > 0
              ? 'Bạn đã thuộc hết các thẻ trong mục này rồi!'
              : statusFilter === 'mastered' && subjectScopedCards.length > 0
                ? 'Chưa có thẻ nào được đánh dấu đã thuộc trong mục này'
                : 'Chưa có thẻ ghi nhớ nào'}
          </h2>
          <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
            Chuyển sang “Tất cả” để xem toàn bộ hoặc nhập nhanh thêm thẻ mới.
          </p>
        </div>
      ) : (
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="surface-elevated rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-8">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-[var(--color-ink-muted)] tabular-nums">
                {currentCard.subject} · Thẻ {safeIndex + 1} / {filteredCards.length} ·{' '}
                {currentCard.mastered ? 'Đã thuộc' : 'Đang ghi nhớ'}
              </p>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('Bạn có chắc muốn xóa thẻ ghi nhớ này không?')) {
                    onDeleteFlashcard(currentCard.id);
                  }
                }}
                aria-label="Xóa thẻ này"
                className="rounded-lg p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-rose-med)]"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="perspective-1200 mt-5">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={currentCard.id}
                  initial={{ opacity: 0, x: slideDir * 22 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: slideDir * -22 }}
                  transition={{ duration: 0.22, ease: EASE_SMOOTH }}
                >
                  <button
                    type="button"
                    onClick={() => setIsFlipped((f) => !f)}
                    aria-pressed={isFlipped}
                    className="block w-full text-left focus-visible:outline-2 focus-visible:outline-[var(--color-rose-med)] rounded-xl"
                  >
                    <motion.span
                      animate={{ rotateY: isFlipped ? 180 : 0 }}
                      transition={SPRING_GENTLE}
                      className="preserve-3d relative grid min-h-[220px] w-full"
                    >
                      {/* Front Face */}
                      <span
                        aria-hidden={isFlipped}
                        style={{ transform: 'rotateY(0deg) translateZ(1px)' }}
                        className={`backface-hidden col-start-1 row-start-1 flex flex-col items-center justify-center rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] px-6 py-8 text-center transition-colors hover:border-[var(--color-rose-med)]/35 ${
                          isFlipped ? 'pointer-events-none' : ''
                        }`}
                      >
                        <span className="block text-xs font-semibold text-[var(--color-rose-med)]">
                          Câu hỏi / Khái niệm (Bấm để lật thẻ)
                        </span>
                        <span className="mt-3 block max-w-xl w-full whitespace-pre-line break-words text-lg font-medium leading-relaxed text-[var(--color-ink)]">
                          <MathText text={currentCard.front} />
                        </span>
                      </span>

                      {/* Back Face */}
                      <span
                        aria-hidden={!isFlipped}
                        style={{ transform: 'rotateY(180deg) translateZ(1px)' }}
                        className={`backface-hidden col-start-1 row-start-1 flex flex-col items-center justify-center rounded-xl border border-[var(--color-sage-med)]/30 bg-[var(--color-sage-tint)] px-6 py-8 text-center ${
                          !isFlipped ? 'pointer-events-none' : ''
                        }`}
                      >
                        <span className="block text-xs font-semibold text-[var(--color-sage-med)]">
                          Đáp án &amp; Mẹo ghi nhớ
                        </span>
                        <span className="mt-3 block max-w-xl w-full whitespace-pre-line break-words text-lg font-medium leading-relaxed text-[var(--color-ink)]">
                          <MathText text={currentCard.back} />
                        </span>
                      </span>
                    </motion.span>
                  </button>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeIndex === 0}
                  onClick={() => {
                    setSlideDir(-1);
                    setCurrentIndex(Math.max(0, safeIndex - 1));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] disabled:opacity-40 whitespace-nowrap"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Trước</span>
                </button>
                <button
                  type="button"
                  disabled={safeIndex >= filteredCards.length - 1}
                  onClick={() => {
                    setSlideDir(1);
                    setCurrentIndex(Math.min(filteredCards.length - 1, safeIndex + 1));
                  }}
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
