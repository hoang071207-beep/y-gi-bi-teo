import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  Coffee,
  Download,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BackupMeta,
  EncouragementNote,
  MistakeCase,
  QuizPack,
  ScoreHistoryEntry,
  StudyProfile,
} from '../types/study';
import { getDaysSince, shouldShowBackupReminder } from '../utils/backupReminder';
import { getClinicStats } from '../utils/clinicLogic';
import {
  computeB00Estimate,
  computeWeaknessAnalytics,
  isClinicSessionQuizId,
} from '../utils/weaknessAnalytics';
import {
  CountUpNumber,
  EASE_SMOOTH,
  ScrollReveal,
  SpotlightCard,
  WarmAuroraBackdrop,
} from './MotionPrimitives';
import { PWAInstallButton } from './PWAInstallButton';
import { motion } from 'motion/react';

interface OverviewDashboardProps {
  profile: StudyProfile;
  onUpdateProfile: (next: StudyProfile) => void;
  quizzes: QuizPack[];
  mistakes: MistakeCase[];
  notes: EncouragementNote[];
  scoreHistory: ScoreHistoryEntry[];
  onAddNote: (note: Omit<EncouragementNote, 'id' | 'createdAt'>) => void;
  onStartQuiz: (quizId: string) => void;
  onDeleteQuiz: (quizId: string) => void;
  onOpenStudio: () => void;
  onOpenClinic: () => void;
  onOpenFlashcards: () => void;
  shiftMinutes: number;
  shiftSecondsLeft: number;
  isShiftRunning: boolean;
  shiftBanner: string | null;
  onChangeShiftMinutes: (minutes: number) => void;
  onToggleShiftRunning: () => void;
  onResetShift: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  backupMeta: BackupMeta;
  onDismissBackupReminder: () => void;
  onOpenSettings: () => void;
}

const HERO_IMG = '/src/assets/images/hero_warm_study_desk.webp';
const BEAR_IMG = '/src/assets/images/mascot_med_bear.webp';

const SHIFT_PRESETS = [25, 45, 50];

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  profile,
  onUpdateProfile,
  quizzes,
  mistakes,
  notes,
  scoreHistory,
  onAddNote,
  onStartQuiz,
  onDeleteQuiz,
  onOpenStudio,
  onOpenClinic,
  onOpenFlashcards,
  shiftMinutes,
  shiftSecondsLeft,
  isShiftRunning,
  shiftBanner,
  onChangeShiftMinutes,
  onToggleShiftRunning,
  onResetShift,
  onExportBackup,
  onImportBackup,
  backupMeta,
  onDismissBackupReminder,
  onOpenSettings,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [bearImgFailed, setBearImgFailed] = useState(false);

  // Target goal editor
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [draftName, setDraftName] = useState(profile.studentName);
  const [draftSchool, setDraftSchool] = useState(profile.targetSchool);
  const [draftExamDate, setDraftExamDate] = useState(profile.examDate);
  const [draftScore, setDraftScore] = useState(String(profile.targetScore));
  const [shiftDraft, setShiftDraft] = useState(String(shiftMinutes));
  const [showAllHistory, setShowAllHistory] = useState(false);

  // Encouragement note state
  const [noteIndex, setNoteIndex] = useState(0);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [newNoteText, setNewNoteText] = useState('');
  const [newNoteAuthor, setNewNoteAuthor] = useState('Người đồng hành');
  const [newNoteCategory, setNewNoteCategory] =
    useState<EncouragementNote['category']>('Động viên');

  // Sync draft only when editor isn't actively open (avoids wiping user edits if shift completes in background)
  useEffect(() => {
    if (isEditingGoal) return;
    setDraftName(profile.studentName);
    setDraftSchool(profile.targetSchool);
    setDraftExamDate(profile.examDate);
    setDraftScore(String(profile.targetScore));
  }, [isEditingGoal, profile]);

  useEffect(() => {
    setShiftDraft(String(shiftMinutes));
  }, [shiftMinutes]);

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedScore = Number(draftScore.replace(',', '.'));
    onUpdateProfile({
      ...profile,
      studentName: draftName.trim() || 'Bác sĩ tương lai',
      targetSchool:
        draftSchool.trim() || 'Đại Học Y Dược Thành Phố Hồ Chí Minh',
      examDate: draftExamDate || profile.examDate,
      targetScore:
        !Number.isNaN(parsedScore) && parsedScore > 0 && parsedScore <= 30
          ? parsedScore
          : profile.targetScore,
    });
    setIsEditingGoal(false);
  };

  const handleSaveNewNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteText.trim()) return;
    onAddNote({
      text: newNoteText.trim(),
      author: newNoteAuthor.trim() || 'Người đồng hành',
      category: newNoteCategory,
    });
    setNewNoteText('');
    setShowNoteForm(false);
    setNoteIndex(0);
  };

  const examDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec((profile.examDate || '').trim());
  const targetExamMs = examDateMatch
    ? new Date(
        Number(examDateMatch[1]),
        Number(examDateMatch[2]) - 1,
        Number(examDateMatch[3])
      ).getTime()
    : Date.parse(profile.examDate);
  const todayLocalStart = new Date();
  todayLocalStart.setHours(0, 0, 0, 0);
  const daysRemaining = Number.isFinite(targetExamMs)
    ? Math.max(0, Math.round((targetExamMs - todayLocalStart.getTime()) / (1000 * 60 * 60 * 24)))
    : 0;
  const clinicStats = getClinicStats(mistakes);
  const currentNote = notes[noteIndex % Math.max(notes.length, 1)];
  const weaknessReport = useMemo(
    () => computeWeaknessAnalytics(scoreHistory, mistakes),
    [scoreHistory, mistakes]
  );
  const b00Estimate = useMemo(
    () => computeB00Estimate(scoreHistory, profile.targetScore),
    [scoreHistory, profile.targetScore]
  );
  const regularScoreHistory = useMemo(
    () => scoreHistory.filter((s) => !isClinicSessionQuizId(s.quizId)),
    [scoreHistory]
  );
  const showBackupReminder = shouldShowBackupReminder(backupMeta);
  const daysSinceBackup = getDaysSince(
    backupMeta.lastBackupAt || backupMeta.trackingStartedAt
  );
  const lastBackupDate = backupMeta.lastBackupAt ? new Date(backupMeta.lastBackupAt) : null;
  const hasValidLastBackup = Boolean(lastBackupDate && !Number.isNaN(lastBackupDate.getTime()));
  const lastBackupText = hasValidLastBackup
    ? `Sao lưu gần nhất: ${lastBackupDate!.toLocaleDateString('vi-VN')}`
    : 'Chưa từng xuất file sao lưu (.json)';

  const formattedTimer = `${String(Math.floor(shiftSecondsLeft / 60)).padStart(2, '0')}:${String(
    shiftSecondsLeft % 60
  ).padStart(2, '0')}`;

  return (
    <div className="space-y-8">
      {/* Gentle iPhone Safari Backup Reminder */}
      {showBackupReminder && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-amber-med)]/30 bg-[var(--color-amber-tint)] px-4 py-3 text-xs text-[var(--color-ink)]"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-amber-med)] sm:mt-0"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              Đã{' '}
              <span className="font-semibold tabular-nums">
                {daysSinceBackup ?? 7}+ ngày
              </span>{' '}
              bạn chưa xuất file <code className="font-mono">.json</code> dự phòng — hãy sao lưu nhẹ để tránh Safari trên iPhone tự dọn bộ nhớ nhé.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              className="rounded-lg bg-[var(--color-amber-med)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 whitespace-nowrap"
            >
              Sao lưu ngay
            </button>
            <button
              type="button"
              onClick={onDismissBackupReminder}
              aria-label="Tắt nhắc nhở sao lưu"
              className="rounded-lg p-1 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface)]/60 hover:text-[var(--color-ink)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Hero Split with Warm Ambient Aurora Backdrop */}
      <section className="relative grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <WarmAuroraBackdrop />
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: EASE_SMOOTH }}
          className="surface-elevated flex flex-col justify-between rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)]/95 p-6 backdrop-blur-[2px] sm:p-8 lg:col-span-7"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <p className="text-sm font-medium text-[var(--color-rose-med)]">
                  Khối B · Toán – Hóa – Sinh · {profile.targetSchool}
                </p>
                <svg
                  viewBox="0 0 84 22"
                  className="block h-5 w-16 shrink-0 text-[var(--color-rose-med)]"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M2 12 H18 L24 12 L29 4 L35 19 L41 8 L46 12 H82"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.2"
                  />
                  <path
                    d="M2 12 H18 L24 12 L29 4 L35 19 L41 8 L46 12 H82"
                    pathLength={160}
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="animate-ecg-path"
                  />
                </svg>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingGoal((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] transition-colors"
              >
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Chỉnh mục tiêu</span>
              </button>
            </div>

            <h1 className="font-display text-3xl font-semibold leading-tight text-[var(--color-ink)] sm:text-4xl">
              Chào {profile.studentName}, hôm nay mình ôn chắc từng câu một nhé
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[var(--color-ink-muted)]">
              Thả file đề thi hoặc bảng đáp án vào là có ngay bài kiểm tra tự chấm điểm, kèm sổ tay bệnh án gom lại những câu hay nhầm để ôn đúng lúc sắp quên.
            </p>

            {isEditingGoal && (
              <form
                onSubmit={handleSaveGoal}
                className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] p-4 sm:grid-cols-2"
              >
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Tên gọi thân mật
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Trường Y mục tiêu
                  <input
                    type="text"
                    value={draftSchool}
                    onChange={(e) => setDraftSchool(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Ngày thi dự kiến
                  <input
                    type="date"
                    value={draftExamDate}
                    onChange={(e) => setDraftExamDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Mục tiêu điểm (thang 30)
                  <input
                    type="text"
                    value={draftScore}
                    onChange={(e) => setDraftScore(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                  />
                </label>
                <div className="flex items-center gap-2 sm:col-span-2">
                  <button
                    type="submit"
                    className="rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
                  >
                    Lưu mục tiêu
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingGoal(false)}
                    className="rounded-lg px-3 py-2 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                  >
                    Đóng
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-4 pt-2">
            <button
              type="button"
              onClick={onOpenStudio}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Thả file tạo bài test ngay</span>
            </button>
            <button
              type="button"
              onClick={onOpenClinic}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
            >
              <span>Mở bệnh án lỗi sai ({clinicStats.activeCount})</span>
            </button>
            <button
              type="button"
              onClick={onOpenFlashcards}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
            >
              <span>Lật thẻ ghi nhớ</span>
            </button>
            <PWAInstallButton />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.08, ease: EASE_SMOOTH }}
          className="group overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] lg:col-span-5"
        >
          {!heroImgFailed ? (
            <img
              src={HERO_IMG}
              alt="Bàn học ôn thi ngành Y ấm áp với ống nghe, sổ tay sinh học và tách trà nóng"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="h-64 w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03] lg:h-full"
            />
          ) : (
            <div className="flex h-64 w-full flex-col items-center justify-center p-6 text-center lg:h-full">
              <Heart className="animate-heartbeat h-10 w-10 text-[var(--color-rose-med)]" aria-hidden="true" />
              <p className="mt-3 font-display text-lg font-medium text-[var(--color-ink)]">
                Bàn học nhỏ cho ước mơ blouse trắng
              </p>
            </div>
          )}
        </motion.div>
      </section>

      {/* 4-Column KPI Strip with Count-Up & Scroll Reveal */}
      <ScrollReveal delay={0.05}>
      <section
        aria-label="Chỉ số ôn thi"
        className="grid grid-cols-2 gap-4 lg:grid-cols-4"
      >
        <SpotlightCard className="card-interactive rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <Calendar className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Đếm ngược ngày thi</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <CountUpNumber
              value={daysRemaining}
              className="font-mono text-2xl font-semibold tabular-nums"
            />
            <span className="text-base font-medium text-[var(--color-ink-muted)]">ngày</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
            Mục tiêu {profile.targetScore} điểm
          </p>
        </SpotlightCard>

        <SpotlightCard className="card-interactive rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <BookOpen className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Kho đề đã tạo</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <CountUpNumber
              value={quizzes.length}
              className="font-mono text-2xl font-semibold tabular-nums"
            />
            <span className="text-base font-medium text-[var(--color-ink-muted)]">bộ đề</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
            Sẵn sàng làm bài ngay
          </p>
        </SpotlightCard>

        <SpotlightCard className="card-interactive rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <Heart className="animate-heartbeat h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Bệnh án lỗi sai</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <CountUpNumber
              value={clinicStats.activeCount}
              className="font-mono text-2xl font-semibold tabular-nums"
            />
            <span className="text-base font-medium text-[var(--color-ink-muted)]">ca</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
            {clinicStats.graduatedCount} ca đã xuất viện
          </p>
        </SpotlightCard>

        <SpotlightCard className="card-interactive rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <Coffee className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Ca trực đã xong</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <CountUpNumber
              value={profile.completedShifts}
              className="font-mono text-2xl font-semibold tabular-nums"
            />
            <span className="text-base font-medium text-[var(--color-ink-muted)]">ca</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
            {profile.totalFocusMinutes} phút tập trung
          </p>
        </SpotlightCard>
      </section>
      </ScrollReveal>

      {/* Bảng phân tích điểm yếu theo môn, dạng câu & chuyên đề */}
      <section
        aria-label="Bảng phân tích điểm yếu theo môn và dạng câu"
        className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[var(--color-rose-med)]" aria-hidden="true" />
              <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
                Phân tích điểm yếu theo môn &amp; dạng câu
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--color-ink-muted)] sm:text-sm">
              Tách riêng Toán / Hóa / Sinh và 3 định dạng đề 2025+ để biết rõ phần hay mất điểm nhất
            </p>
          </div>

          {(weaknessReport.weakestSubject || weaknessReport.weakestQuestionType) && (
            <div className="rounded-xl bg-[var(--color-rose-tint)] px-3.5 py-2 text-xs text-[var(--color-rose-med)]">
              <span className="font-semibold">Cần ưu tiên: </span>
              <span>
                {[
                  weaknessReport.weakestSubject &&
                  weaknessReport.weakestSubject.accuracyPercent !== null
                    ? `${weaknessReport.weakestSubject.label} (${weaknessReport.weakestSubject.accuracyPercent}%)`
                    : weaknessReport.weakestSubject?.label,
                  weaknessReport.weakestQuestionType &&
                  weaknessReport.weakestQuestionType.accuracyPercent !== null
                    ? `${weaknessReport.weakestQuestionType.label} (${weaknessReport.weakestQuestionType.accuracyPercent}%)`
                    : weaknessReport.weakestQuestionType?.label,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Theo môn học */}
          <div className="space-y-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
              Tỉ lệ làm đúng theo môn (Toán · Hóa · Sinh)
            </h3>
            <div className="space-y-3">
              {weaknessReport.bySubject.map((bucket) => {
                const isWeakest =
                  weaknessReport.weakestSubject?.key === bucket.key &&
                  bucket.accuracyPercent !== null;
                return (
                  <div key={bucket.key} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--color-ink)]">
                        {bucket.label}
                        {isWeakest && (
                          <span className="ml-2 rounded bg-[var(--color-rose-tint)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-rose-med)]">
                            Dễ mất điểm nhất
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[var(--color-ink-muted)] tabular-nums">
                        {bucket.accuracyPercent !== null
                          ? `${bucket.accuracyPercent}% (${bucket.earnedPoints}/${bucket.maxPoints}đ)`
                          : 'Chưa có lượt thi'}
                        {bucket.activeMistakeCount > 0 &&
                          ` · ${bucket.activeMistakeCount} ca bệnh`}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-soft)]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          bucket.accuracyPercent === null
                            ? 'w-0'
                            : bucket.accuracyPercent < 70
                              ? 'bg-[var(--color-rose-med)]'
                              : bucket.accuracyPercent < 85
                                ? 'bg-[var(--color-amber-med)]'
                                : 'bg-[var(--color-sage-med)]'
                        }`}
                        style={{
                          width: `${bucket.accuracyPercent ?? 0}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Theo 3 dạng câu */}
          <div className="space-y-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
              Tỉ lệ làm đúng theo 3 dạng câu
            </h3>
            <div className="space-y-3">
              {weaknessReport.byQuestionType.map((bucket) => {
                const isWeakest =
                  weaknessReport.weakestQuestionType?.key === bucket.key &&
                  bucket.accuracyPercent !== null;
                return (
                  <div key={bucket.key} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--color-ink)]">
                        {bucket.label}
                        {isWeakest && (
                          <span className="ml-2 rounded bg-[var(--color-rose-tint)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--color-rose-med)]">
                            Hay hụt điểm
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[var(--color-ink-muted)] tabular-nums">
                        {bucket.accuracyPercent !== null
                          ? `${bucket.accuracyPercent}% (${bucket.fullyCorrectCount}/${bucket.questionCount} câu trọn)`
                          : 'Chưa có dữ liệu chi tiết'}
                        {bucket.activeMistakeCount > 0 &&
                          ` · ${bucket.activeMistakeCount} ca bệnh`}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-surface-soft)]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          bucket.accuracyPercent === null
                            ? 'w-0'
                            : bucket.accuracyPercent < 70
                              ? 'bg-[var(--color-rose-med)]'
                              : bucket.accuracyPercent < 85
                                ? 'bg-[var(--color-amber-med)]'
                                : 'bg-[var(--color-sage-med)]'
                        }`}
                        style={{
                          width: `${bucket.accuracyPercent ?? 0}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Chuyên đề & Nguyên nhân mất điểm */}
        {(weaknessReport.weakestTopics.length > 0 ||
          weaknessReport.topDiagnoses.length > 0) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--color-border-warm)] pt-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[var(--color-ink-muted)]">
                Chuyên đề cần chú ý:
              </span>
              {weaknessReport.weakestTopics.slice(0, 3).map((topic) => (
                <span
                  key={topic.topicTitle}
                  className="max-w-full break-words rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1 text-[var(--color-ink)] tabular-nums"
                >
                  {topic.subject}:{' '}
                  <span className="font-medium">
                    {topic.topicTitle.length > 34
                      ? `${topic.topicTitle.slice(0, 34)}…`
                      : topic.topicTitle}
                  </span>{' '}
                  ({topic.averageScoreOutOfTen}/10)
                </span>
              ))}
              {weaknessReport.topDiagnoses.slice(0, 2).map((d) => (
                <span
                  key={d.diagnosis}
                  className="rounded-lg bg-[var(--color-amber-tint)] px-2.5 py-1 font-medium text-[var(--color-amber-med)] tabular-nums"
                >
                  {d.diagnosis}: {d.count} ca
                </span>
              ))}
            </div>

            {clinicStats.activeCount > 0 && (
              <button
                type="button"
                onClick={onOpenClinic}
                className="font-semibold text-[var(--color-rose-med)] hover:underline whitespace-nowrap"
              >
                Vào Khám nhanh bệnh án →
              </button>
            )}
          </div>
        )}

        {/* Ước tính tổng điểm Khối B00 (thang 30) */}
        <div className="mt-4 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-ink-muted)]">
                Ước tính tổng điểm Khối B00 (Thang 30)
              </h3>
              <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                Tính theo bài thi gần nhất của từng môn Toán · Hóa · Sinh
              </p>
            </div>
            <div className="text-right tabular-nums">
              <span className="font-mono text-lg font-semibold text-[var(--color-ink)]">
                {b00Estimate.estimatedTotal !== null ? b00Estimate.estimatedTotal : '—'}
              </span>
              <span className="text-xs text-[var(--color-ink-muted)]"> / 30đ</span>
              {b00Estimate.gapToTarget !== null && (
                <p
                  className={`text-[11px] font-medium ${
                    b00Estimate.gapToTarget <= 0
                      ? 'text-[var(--color-sage-med)]'
                      : 'text-[var(--color-rose-med)]'
                  }`}
                >
                  {b00Estimate.gapToTarget <= 0
                    ? `Vượt mục tiêu ${Math.abs(b00Estimate.gapToTarget)}đ`
                    : `Còn cách mục tiêu (${b00Estimate.targetScore}đ) ${b00Estimate.gapToTarget}đ`}
                </p>
              )}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {b00Estimate.subjects.map((item) => (
              <div
                key={item.subject}
                className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-center"
              >
                <p className="text-[11px] font-medium text-[var(--color-ink-muted)]">
                  {item.subject.replace(' học', '')}
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold text-[var(--color-ink)] tabular-nums">
                  {item.latestScore !== null ? `${item.latestScore}` : '—'}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Main Workspace: Left (Quiz Library + Shift Timer) & Right (Encouragement Medicine Box) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column */}
        <div className="space-y-6 lg:col-span-7">
          {/* Ca trực ôn thi */}
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
                  Ca trực ôn thi
                </h2>
                <p className="mt-0.5 text-sm text-[var(--color-ink-muted)]">
                  Chọn nhịp học vừa sức, xong ca nhớ uống nước và giãn vai
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="flex items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1"
                  role="group"
                  aria-label="Thời lượng ca trực"
                >
                  {SHIFT_PRESETS.map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => onChangeShiftMinutes(mins)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        shiftMinutes === mins
                          ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                          : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                      }`}
                    >
                      {mins}p
                    </button>
                  ))}
                </div>

                {/* Bộ tăng chỉnh thời gian tùy ý */}
                <div className="flex items-center gap-1 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-1.5 py-1">
                  <button
                    type="button"
                    onClick={() => onChangeShiftMinutes(Math.max(1, shiftMinutes - 5))}
                    aria-label="Giảm 5 phút"
                    className="rounded px-2 py-1 text-xs font-semibold text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
                  >
                    -5p
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={shiftDraft}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setShiftDraft(raw);
                      const val = Number(raw);
                      if (raw !== '' && !Number.isNaN(val) && val >= 1 && val <= 180) {
                        onChangeShiftMinutes(val);
                      }
                    }}
                    onBlur={() => setShiftDraft(String(shiftMinutes))}
                    aria-label="Số phút ca trực tùy chỉnh"
                    className="w-12 bg-transparent text-center font-mono text-base font-semibold text-[var(--color-ink)] tabular-nums focus:outline-none sm:text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => onChangeShiftMinutes(Math.min(180, shiftMinutes + 5))}
                    aria-label="Tăng 5 phút"
                    className="rounded px-2 py-1 text-xs font-semibold text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]"
                  >
                    +5p
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--color-border-warm)] pt-5">
              <div className="flex items-center gap-3.5">
                {/* Circular Breathing Progress Ring */}
                <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
                  {isShiftRunning && (
                    <motion.span
                      aria-hidden="true"
                      animate={{ scale: [1, 1.24, 1], opacity: [0.28, 0.62, 0.28] }}
                      transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                      className="pointer-events-none absolute inset-0 rounded-full bg-[var(--color-rose-med)]/25 blur-[4px]"
                    />
                  )}
                  <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90" aria-hidden="true">
                    <circle
                      cx="24"
                      cy="24"
                      r="19"
                      fill="none"
                      stroke="var(--color-border-warm)"
                      strokeWidth="3.5"
                    />
                    <motion.circle
                      cx="24"
                      cy="24"
                      r="19"
                      fill="none"
                      stroke="var(--color-rose-med)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 19}
                      animate={{
                        strokeDashoffset:
                          2 *
                          Math.PI *
                          19 *
                          Math.max(
                            0,
                            Math.min(1, shiftSecondsLeft / Math.max(1, shiftMinutes * 60))
                          ),
                      }}
                      transition={{ duration: 0.6, ease: EASE_SMOOTH }}
                    />
                  </svg>
                  <span
                    className={`absolute h-2.5 w-2.5 rounded-full transition-colors ${
                      isShiftRunning
                        ? 'animate-heartbeat bg-[var(--color-rose-med)]'
                        : 'bg-[var(--color-border-warm)]'
                    }`}
                  />
                </div>

                <div
                  className="font-mono text-4xl font-semibold tracking-tight text-[var(--color-ink)] tabular-nums"
                  aria-live="off"
                >
                  {formattedTimer}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onToggleShiftRunning}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
                >
                  {isShiftRunning ? (
                    <>
                      <Pause className="h-4 w-4" aria-hidden="true" />
                      <span>Tạm nghỉ</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden="true" />
                      <span>Bắt đầu ca học</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onResetShift}
                  aria-label="Đặt lại đồng hồ ca trực"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  <span>Đặt lại</span>
                </button>
              </div>
            </div>

            {shiftBanner && (
              <div className="mt-4 rounded-xl bg-[var(--color-sage-tint)] px-4 py-3 text-sm font-medium text-[var(--color-sage-med)]">
                {shiftBanner}
              </div>
            )}
          </div>

          {/* Kho đề thi đã lưu */}
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
                  Kho đề kiểm tra
                </h2>
                <p className="mt-0.5 text-sm text-[var(--color-ink-muted)]">
                  Chọn một bộ đề có sẵn hoặc tải đề mới của bạn lên
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenStudio}
                className="text-sm font-medium text-[var(--color-rose-med)] hover:underline whitespace-nowrap"
              >
                + Thêm đề mới
              </button>
            </div>

            {quizzes.length === 0 ? (
              <div className="mt-6 rounded-xl bg-[var(--color-surface-soft)] p-6 text-center">
                <p className="text-sm text-[var(--color-ink-muted)]">
                  Chưa có bộ đề nào trong thư viện. Thả file câu hỏi &amp; đáp án để bắt đầu nhé!
                </p>
                <button
                  type="button"
                  onClick={onOpenStudio}
                  className="mt-3 rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
                >
                  Tạo bài test đầu tiên
                </button>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--color-border-warm)]">
                {quizzes.map((quiz) => {
                  const subjectBadgeClass =
                    quiz.subject === 'Sinh học'
                      ? 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                      : quiz.subject === 'Hóa học'
                        ? 'bg-[var(--color-amber-tint)] text-[var(--color-amber-med)]'
                        : quiz.subject === 'Toán học'
                          ? 'bg-[var(--color-math-tint)] text-[var(--color-math-med)]'
                          : 'bg-[var(--color-surface-soft)] text-[var(--color-ink-muted)]';
                  return (
                  <li
                    key={quiz.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-2 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-base font-semibold text-[var(--color-ink)]">
                        {quiz.title}
                      </h3>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--color-ink-muted)] tabular-nums">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${subjectBadgeClass}`}
                        >
                          {quiz.subject}
                        </span>
                        <span>
                          · {quiz.questions.length} câu · {quiz.durationMinutes} phút
                          {quiz.lastScoreOutOfTen !== undefined
                            ? ` · Lần gần nhất ${quiz.lastScoreOutOfTen}/10`
                            : ''}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartQuiz(quiz.id)}
                        className="rounded-lg bg-[var(--color-rose-tint)] px-3.5 py-2 text-xs font-semibold text-[var(--color-rose-med)] transition-colors hover:bg-[var(--color-rose-med)] hover:text-white whitespace-nowrap"
                      >
                        Làm bài ngay
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Xóa bộ đề "${quiz.title}" khỏi kho đề? Hành động này không thể hoàn tác.`
                            )
                          ) {
                            onDeleteQuiz(quiz.id);
                          }
                        }}
                        aria-label={`Xóa bộ đề "${quiz.title}"`}
                        className="rounded-lg p-2 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-rose-med)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Right Column: Hộp thuốc tinh thần & Backup */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6">
            <div className="flex items-start gap-4">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)]">
                {!bearImgFailed ? (
                  <img
                    src={BEAR_IMG}
                    alt="Gấu bác sĩ nhỏ mặc áo blouse trắng cầm tách trà ấm"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setBearImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center">
                    <Heart className="h-6 w-6 text-[var(--color-rose-med)]" aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
                  Hộp thuốc tinh thần
                </h2>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  {currentNote
                    ? `${currentNote.category} · Gửi từ ${currentNote.author}`
                    : 'Góc nhỏ tiếp năng lượng mỗi lúc ôn bài'}
                </p>
              </div>
            </div>

            {currentNote && (
              <blockquote className="mt-5 rounded-xl bg-[var(--color-surface-soft)] p-4 text-sm leading-relaxed text-[var(--color-ink)]">
                “{currentNote.text}”
              </blockquote>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={notes.length === 0}
                onClick={() => setNoteIndex((i) => (i + 1) % Math.max(notes.length, 1))}
                className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] disabled:opacity-45 whitespace-nowrap"
              >
                {notes.length > 0
                  ? `Rút lời nhắn khác (${(noteIndex % notes.length) + 1}/${notes.length})`
                  : 'Chưa có lời nhắn'}
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowNoteForm((v) => !v)}
                  className="text-xs font-medium text-[var(--color-rose-med)] hover:underline whitespace-nowrap"
                >
                  {showNoteForm ? 'Đóng khung viết' : '+ Viết thêm lời nhắn'}
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:underline whitespace-nowrap"
                >
                  Sửa danh sách
                </button>
              </div>
            </div>

            {showNoteForm && (
              <form
                onSubmit={handleSaveNewNote}
                className="mt-4 space-y-3 border-t border-[var(--color-border-warm)] pt-4"
              >
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Lời nhắn gửi tặng bạn ấy
                  <textarea
                    rows={3}
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    placeholder="Ví dụ: Tối nay ôn xong sớm rồi ngủ trước 11h30 nhé..."
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                    required
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Người gửi
                    <input
                      type="text"
                      value={newNoteAuthor}
                      onChange={(e) => setNewNoteAuthor(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-1.5 text-xs text-[var(--color-ink)]"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Nhóm lời nhắn
                    <select
                      value={newNoteCategory}
                      onChange={(e) =>
                        setNewNoteCategory(
                          e.target.value as EncouragementNote['category']
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-1.5 text-xs text-[var(--color-ink)]"
                    >
                      <option value="Động viên">Động viên</option>
                      <option value="Nhắc sức khỏe">Nhắc sức khỏe</option>
                      <option value="Mẹo thi">Mẹo thi</option>
                    </select>
                  </label>
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-rose-med-hover)]"
                >
                  Lưu vào hộp thuốc
                </button>
              </form>
            )}
          </div>

          {/* Nhật ký điểm thi thử */}
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6">
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                  Nhật ký điểm thi thử
                </h2>
                <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                  Theo dõi nhịp tiến bộ qua từng đề đã làm
                </p>
              </div>
              {regularScoreHistory.length > 0 && (
                <p className="text-xs font-semibold text-[var(--color-rose-med)] tabular-nums">
                  TB{' '}
                  {(
                    regularScoreHistory.reduce((acc, s) => acc + s.scoreOutOfTen, 0) /
                    regularScoreHistory.length
                  ).toFixed(2)}
                  /10
                </p>
              )}
            </div>

            {scoreHistory.length === 0 ? (
              <p className="mt-4 text-xs text-[var(--color-ink-muted)]">
                Chưa có lượt nộp bài nào. Hoàn thành một bài kiểm tra để xem biểu đồ điểm tại đây.
              </p>
            ) : (
              <>
              <ul className="mt-4 divide-y divide-[var(--color-border-warm)]">
                {(showAllHistory ? scoreHistory : scoreHistory.slice(0, 4)).map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                        {entry.quizTitle}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--color-ink-muted)] tabular-nums">
                        {entry.subject} · Đúng {entry.correctCount}/{entry.totalCount} câu
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-[var(--color-sage-med)] tabular-nums shrink-0">
                      {entry.scoreOutOfTen}/10
                    </span>
                  </li>
                ))}
              </ul>
              {scoreHistory.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllHistory((v) => !v)}
                  className="mt-3 text-xs font-semibold text-[var(--color-rose-med)] hover:underline"
                >
                  {showAllHistory ? 'Thu gọn' : `Xem thêm (${scoreHistory.length} lượt)`}
                </button>
              )}
              </>
            )}
          </div>

          {/* Export / Import Study Pack */}
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6">
            <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
              Sao lưu &amp; Gửi tặng dữ liệu ôn tập
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-ink-muted)]">
              Bạn có thể chuẩn bị sẵn bộ đề, lời nhắn riêng rồi xuất ra một tệp JSON để gửi cho cô bạn nhập vào máy là dùng ngay.
            </p>
            <p className="mt-2 text-xs font-medium text-[var(--color-ink-muted)] tabular-nums">
              {lastBackupText}
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xuất dữ liệu (.json)</span>
              </button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nhập dữ liệu (.json)</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) onImportBackup(file);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
