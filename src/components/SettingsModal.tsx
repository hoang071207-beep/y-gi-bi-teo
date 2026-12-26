import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Download,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BackupMeta,
  EncouragementNote,
  StudyProfile,
  ThemeMode,
} from '../types/study';
import { AI_EXPLAIN_CACHE_KEY } from '../utils/aiExplainCache';
import { getDaysSince } from '../utils/backupReminder';
import { getStoredUserAiKeys, setStoredUserAiKeys } from '../utils/aiKeyStorage';
import { APP_VERSION } from '../version';
import { SPRING_SNAPPY } from './MotionPrimitives';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  profile: StudyProfile;
  onUpdateProfile: (next: StudyProfile) => void;
  notes: EncouragementNote[];
  onAddNote: (note: Omit<EncouragementNote, 'id' | 'createdAt'>) => void;
  onUpdateNote: (
    id: string,
    patch: Partial<Pick<EncouragementNote, 'text' | 'author' | 'category'>>
  ) => void;
  onDeleteNote: (id: string) => void;
  onResetDefaultNotes: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  backupMeta: BackupMeta;
  onExportBackup: () => void;
}

const SCHOOL_SUGGESTIONS = [
  'Đại Học Y Dược Thành Phố Hồ Chí Minh',
  'Đại học Y Hà Nội',
  'ĐH Y Khoa Phạm Ngọc Thạch',
  'ĐH Y Dược Cần Thơ',
  'Học viện Quân Y',
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  profile,
  onUpdateProfile,
  notes,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onResetDefaultNotes,
  theme,
  onToggleTheme,
  backupMeta,
  onExportBackup,
}) => {
  const [studentName, setStudentName] = useState(profile.studentName);
  const [targetSchool, setTargetSchool] = useState(profile.targetSchool);
  const [targetScore, setTargetScore] = useState(String(profile.targetScore));
  const [examDate, setExamDate] = useState(profile.examDate);
  const [profileSavedFlash, setProfileSavedFlash] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [userGeminiKeyDraft, setUserGeminiKeyDraft] = useState(
    () => getStoredUserAiKeys().geminiKey
  );
  const [userGroqKeyDraft, setUserGroqKeyDraft] = useState(
    () => getStoredUserAiKeys().groqKey
  );
  const [userOpenRouterKeyDraft, setUserOpenRouterKeyDraft] = useState(
    () => getStoredUserAiKeys().openRouterKey
  );
  const [keysSavedFlash, setKeysSavedFlash] = useState(false);
  const [cacheClearedFlash, setCacheClearedFlash] = useState(false);
  const flashTimerRef = useRef<number | null>(null);
  const keysFlashTimerRef = useRef<number | null>(null);
  const wasOpenRef = useRef(false);

  const [newNoteText, setNewNoteText] = useState('');
  const [newNoteAuthor, setNewNoteAuthor] = useState('Người đồng hành');
  const [newNoteCategory, setNewNoteCategory] =
    useState<EncouragementNote['category']>('Động viên');

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteText, setEditNoteText] = useState('');
  const [editNoteAuthor, setEditNoteAuthor] = useState('');
  const [editNoteCategory, setEditNoteCategory] =
    useState<EncouragementNote['category']>('Động viên');

  // Reset draft fields ONLY when modal transitions from closed -> open (prevents background shift completion wiping user input)
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setStudentName(profile.studentName);
      setTargetSchool(profile.targetSchool);
      setTargetScore(String(profile.targetScore));
      setExamDate(profile.examDate);
      const storedKeys = getStoredUserAiKeys();
      setUserGeminiKeyDraft(storedKeys.geminiKey);
      setUserGroqKeyDraft(storedKeys.groqKey);
      setUserOpenRouterKeyDraft(storedKeys.openRouterKey);
      setProfileSavedFlash(false);
      setKeysSavedFlash(false);
      setProfileError(null);
      setCacheClearedFlash(false);
      setEditingNoteId(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, profile]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      if (keysFlashTimerRef.current !== null) {
        window.clearTimeout(keysFlashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedScore = Number(targetScore.replace(',', '.'));
    if (Number.isNaN(parsedScore) || parsedScore <= 0 || parsedScore > 30) {
      setProfileError('Điểm mục tiêu phải nằm trong khoảng từ 0.1 đến 30.0.');
      setProfileSavedFlash(false);
      return;
    }
    setProfileError(null);
    setStoredUserAiKeys({
      geminiKey: userGeminiKeyDraft,
      groqKey: userGroqKeyDraft,
      openRouterKey: userOpenRouterKeyDraft,
    });
    onUpdateProfile({
      ...profile,
      studentName: studentName.trim() || 'Bác sĩ tương lai',
      targetSchool:
        targetSchool.trim() || 'Đại Học Y Dược Thành Phố Hồ Chí Minh',
      examDate: examDate || '2027-06-26',
      targetScore: Number(parsedScore.toFixed(2)),
    });
    setProfileSavedFlash(true);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setProfileSavedFlash(false), 2000);
  };

  const handleSaveUserAiKeys = () => {
    setStoredUserAiKeys({
      geminiKey: userGeminiKeyDraft,
      groqKey: userGroqKeyDraft,
      openRouterKey: userOpenRouterKeyDraft,
    });
    setKeysSavedFlash(true);
    if (keysFlashTimerRef.current !== null) {
      window.clearTimeout(keysFlashTimerRef.current);
    }
    keysFlashTimerRef.current = window.setTimeout(() => setKeysSavedFlash(false), 2000);
  };

  const handleAddNewNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteText.trim()) return;
    onAddNote({
      text: newNoteText.trim(),
      author: newNoteAuthor.trim() || 'Người đồng hành',
      category: newNoteCategory,
    });
    setNewNoteText('');
  };

  const startEditingNote = (note: EncouragementNote) => {
    setEditingNoteId(note.id);
    setEditNoteText(note.text);
    setEditNoteAuthor(note.author);
    setEditNoteCategory(note.category);
  };

  const saveEditingNote = (id: string) => {
    if (!editNoteText.trim()) return;
    onUpdateNote(id, {
      text: editNoteText.trim(),
      author: editNoteAuthor.trim() || 'Người đồng hành',
      category: editNoteCategory,
    });
    setEditingNoteId(null);
  };

  const daysSinceBackup = getDaysSince(backupMeta.lastBackupAt);
  const parsedLastBackup = backupMeta.lastBackupAt ? new Date(backupMeta.lastBackupAt) : null;
  const hasValidLastBackup = Boolean(
    parsedLastBackup && !Number.isNaN(parsedLastBackup.getTime())
  );
  const lastBackupLabel = hasValidLastBackup
    ? `${parsedLastBackup!.toLocaleDateString('vi-VN')} (${
        daysSinceBackup === 0 ? 'hôm nay' : `${daysSinceBackup ?? 0} ngày trước`
      })`
    : 'Chưa từng xuất file sao lưu';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="settings-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="settings-panel"
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.97 }}
            transition={SPRING_SNAPPY}
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:p-6"
          >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--color-border-warm)] pb-4">
          <div>
            <h2
              id="settings-modal-title"
              className="font-display text-xl font-semibold text-[var(--color-ink)] sm:text-2xl"
            >
              Cài đặt &amp; Cá nhân hóa
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
              Tùy chỉnh mục tiêu khối B00, giao diện ban đêm và Đơn thuốc tinh thần
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="rounded-lg p-2 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-6">
          {/* Warm Dark Mode toggle */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--color-surface)] text-[var(--color-rose-med)]">
                {theme === 'dark' ? (
                  <Moon className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Sun className="h-4 w-4" aria-hidden="true" />
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--color-ink)]">
                  Chế độ nền tối dịu mắt (Warm Dark Mode)
                </p>
                <p className="text-xs text-[var(--color-ink-muted)]">
                  Tông nâu ấm không chói mắt khi ôn bài buổi tối
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={onToggleTheme}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                theme === 'dark'
                  ? 'bg-[var(--color-rose-med)] text-white'
                  : 'border border-[var(--color-border-warm)] bg-[var(--color-surface)] text-[var(--color-ink)] hover:bg-[var(--color-canvas)]'
              }`}
            >
              {theme === 'dark' ? 'Đang bật nền tối' : 'Bật nền tối ấm'}
            </button>
          </section>

          {/* Student Profile & B00 Goal */}
          <section className="space-y-3">
            <h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">
              Mục tiêu sĩ tử khối B00
            </h3>
            <form
              onSubmit={handleSaveProfile}
              className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-4 sm:grid-cols-2"
            >
              <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Tên người học
                <input
                  type="text"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Ví dụ: Minh Anh"
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                />
              </label>

              <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Trường Y mục tiêu
                <input
                  type="text"
                  value={targetSchool}
                  onChange={(e) => setTargetSchool(e.target.value)}
                  placeholder="Ví dụ: Đại học Y Hà Nội"
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                />
              </label>

              <div className="flex flex-wrap gap-1.5 sm:col-span-2">
                {SCHOOL_SUGGESTIONS.map((school) => (
                  <button
                    key={school}
                    type="button"
                    onClick={() => setTargetSchool(school)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      targetSchool === school
                        ? 'bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                        : 'bg-[var(--color-surface-soft)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {school}
                  </button>
                ))}
              </div>

              <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Điểm mục tiêu khối B00 (thang 30)
                <input
                  type="text"
                  inputMode="decimal"
                  value={targetScore}
                  onChange={(e) => setTargetScore(e.target.value)}
                  placeholder="28.5"
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm font-mono text-[var(--color-ink)] tabular-nums"
                />
              </label>

              <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Ngày thi dự kiến
                <input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                />
              </label>

              {profileError && (
                <p className="text-xs font-medium text-[var(--color-rose-med)] sm:col-span-2">
                  {profileError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 sm:col-span-2">
                <button
                  type="button"
                  onClick={() => setExamDate('2027-06-26')}
                  className="text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:underline"
                >
                  Đặt mốc dự kiến THPT 2027 (26/06/2027)
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
                >
                  {profileSavedFlash ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Đã lưu thông tin</span>
                    </>
                  ) : (
                    <span>Lưu thông tin mục tiêu</span>
                  )}
                </button>
              </div>
            </form>

            {/* Kept outside <form> with type="text" + WebkitTextSecurity so browser password managers never autofill dots */}
            <div className="space-y-2.5 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--color-ink)]">
                    API Key AI cá nhân (tùy chọn, miễn phí)
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--color-ink-muted)]">
                    Chỉ lưu cục bộ trên trình duyệt của bạn. Nếu để trống, app dùng khóa mặc định trên máy chủ; nếu nhập, app ưu tiên dùng khóa riêng trước rồi tự xoay vòng khi hết lượt.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSaveUserAiKeys}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--color-sage-med)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 whitespace-nowrap"
                >
                  {keysSavedFlash ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Đã lưu khóa</span>
                    </>
                  ) : (
                    <span>Lưu khóa</span>
                  )}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Gemini API Key
                  <input
                    type="text"
                    name="tramony_custom_gemini_key"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={userGeminiKeyDraft}
                    onChange={(e) => setUserGeminiKeyDraft(e.target.value)}
                    placeholder="AIza... hoặc AQ..."
                    style={
                      userGeminiKeyDraft
                        ? ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)
                        : undefined
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs font-mono text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                  Groq API Key
                  <input
                    type="text"
                    name="tramony_custom_groq_key"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={userGroqKeyDraft}
                    onChange={(e) => setUserGroqKeyDraft(e.target.value)}
                    placeholder="gsk_..."
                    style={
                      userGroqKeyDraft
                        ? ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)
                        : undefined
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs font-mono text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-[11px] font-medium text-[var(--color-ink-muted)]">
                  OpenRouter API Key
                  <input
                    type="text"
                    name="tramony_custom_openrouter_key"
                    autoComplete="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={userOpenRouterKeyDraft}
                    onChange={(e) => setUserOpenRouterKeyDraft(e.target.value)}
                    placeholder="sk-or-v1-..."
                    style={
                      userOpenRouterKeyDraft
                        ? ({ WebkitTextSecurity: 'disc' } as React.CSSProperties)
                        : undefined
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs font-mono text-[var(--color-ink)]"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Manage Encouragement Notes ("Đơn thuốc tinh thần") */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                  Đơn thuốc tinh thần ({notes.length})
                </h3>
                <p className="text-xs text-[var(--color-ink-muted)]">
                  Tự thêm, chỉnh sửa hoặc xóa lời nhắn cổ vũ hiển thị ở trang Tổng quan
                </p>
              </div>
              <button
                type="button"
                onClick={onResetDefaultNotes}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Khôi phục mẫu</span>
              </button>
            </div>

            <form
              onSubmit={handleAddNewNote}
              className="space-y-2.5 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-3.5"
            >
              <textarea
                rows={2}
                value={newNoteText}
                onChange={(e) => setNewNoteText(e.target.value)}
                placeholder="Viết thêm lời nhắn mới cho bản thân hoặc người thương..."
                className="w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-ink)]"
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newNoteAuthor}
                  onChange={(e) => setNewNoteAuthor(e.target.value)}
                  placeholder="Người gửi"
                  aria-label="Người gửi lời nhắn"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-1.5 text-xs text-[var(--color-ink)]"
                />
                <select
                  value={newNoteCategory}
                  onChange={(e) =>
                    setNewNoteCategory(
                      e.target.value as EncouragementNote['category']
                    )
                  }
                  aria-label="Nhóm lời nhắn"
                  className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs text-[var(--color-ink)]"
                >
                  <option value="Động viên">Động viên</option>
                  <option value="Nhắc sức khỏe">Nhắc sức khỏe</option>
                  <option value="Mẹo thi">Mẹo thi</option>
                </select>
                <button
                  type="submit"
                  disabled={!newNoteText.trim()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--color-rose-med)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)] disabled:opacity-45 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thêm lời nhắn</span>
                </button>
              </div>
            </form>

            <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {notes.map((note) => {
                const isEditing = editingNoteId === note.id;
                return (
                  <li
                    key={note.id}
                    className="rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-3"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={editNoteText}
                          onChange={(e) => setEditNoteText(e.target.value)}
                          className="w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1.5 text-xs text-[var(--color-ink)]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editNoteAuthor}
                            onChange={(e) => setEditNoteAuthor(e.target.value)}
                            className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2.5 py-1 text-xs text-[var(--color-ink)]"
                          />
                          <select
                            value={editNoteCategory}
                            onChange={(e) =>
                              setEditNoteCategory(
                                e.target.value as EncouragementNote['category']
                              )
                            }
                            className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-2 py-1 text-xs text-[var(--color-ink)]"
                          >
                            <option value="Động viên">Động viên</option>
                            <option value="Nhắc sức khỏe">Nhắc sức khỏe</option>
                            <option value="Mẹo thi">Mẹo thi</option>
                          </select>
                          <button
                            type="button"
                            disabled={!editNoteText.trim()}
                            onClick={() => saveEditingNote(note.id)}
                            className="rounded-lg bg-[var(--color-sage-med)] px-3 py-1 text-xs font-semibold text-white disabled:opacity-45"
                          >
                            Lưu
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingNoteId(null)}
                            className="px-2 py-1 text-xs text-[var(--color-ink-muted)]"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-semibold text-[var(--color-rose-med)]">
                            {note.category} · {note.author}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-[var(--color-ink)]">
                            “{note.text}”
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditingNote(note)}
                            aria-label="Sửa lời nhắn"
                            className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteNote(note.id)}
                            aria-label="Xóa lời nhắn"
                            className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-rose-med)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Backup status & App version footer */}
          <section className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border-warm)] pt-4 text-xs text-[var(--color-ink-muted)]">
            <div>
              <p>
                Sao lưu gần nhất:{' '}
                <span className="font-semibold text-[var(--color-ink)]">
                  {lastBackupLabel}
                </span>
              </p>
              <p className="mt-0.5 font-mono text-[11px]">
                Trạm Ôn Y v{APP_VERSION}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem(AI_EXPLAIN_CACHE_KEY);
                    setCacheClearedFlash(true);
                  } catch {
                    // Ignore
                  }
                }}
                title="Chỉ xóa bộ nhớ đệm lời giải AI trên trình duyệt (không ảnh hưởng lời giải sẵn trong bộ đề)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] whitespace-nowrap"
              >
                <span>
                  {cacheClearedFlash ? 'Đã dọn cache AI trình duyệt' : 'Xóa cache AI trình duyệt'}
                </span>
              </button>
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xuất sao lưu (.json)</span>
              </button>
            </div>
          </section>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
