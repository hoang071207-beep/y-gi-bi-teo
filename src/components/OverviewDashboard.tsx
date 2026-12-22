import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Coffee,
  Download,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  EncouragementNote,
  MistakeCase,
  QuizPack,
  ScoreHistoryEntry,
  StudyProfile,
} from '../types/study';
import { getClinicStats } from '../utils/clinicLogic';
import { PWAInstallButton } from './PWAInstallButton';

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
  onRecordShiftComplete: (minutes: number) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
}

const HERO_IMG = '/src/assets/images/hero_warm_study_desk_1797948465007.jpg';
const BEAR_IMG = '/src/assets/images/mascot_med_bear_1797948464664.jpg';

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
  onRecordShiftComplete,
  onExportBackup,
  onImportBackup,
}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [bearImgFailed, setBearImgFailed] = useState(false);

  // Target goal editor
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [draftName, setDraftName] = useState(profile.studentName);
  const [draftSchool, setDraftSchool] = useState(profile.targetSchool);
  const [draftExamDate, setDraftExamDate] = useState(profile.examDate);
  const [draftScore, setDraftScore] = useState(String(profile.targetScore));

  // Pomodoro shift state
  const [shiftMinutes, setShiftMinutes] = useState(45);
  const [secondsLeft, setSecondsLeft] = useState(45 * 60);
  const [isRunning, setIsRunning] = useState(false);
  const [shiftBanner, setShiftBanner] = useState<string | null>(null);

  // Encouragement note state
  const [noteIndex, setNoteIndex] = useState(0);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [newNoteText, setNewNoteText] = useState('');
  const [newNoteAuthor, setNewNoteAuthor] = useState('Người đồng hành');
  const [newNoteCategory, setNewNoteCategory] =
    useState<EncouragementNote['category']>('Động viên');

  useEffect(() => {
    setDraftName(profile.studentName);
    setDraftSchool(profile.targetSchool);
    setDraftExamDate(profile.examDate);
    setDraftScore(String(profile.targetScore));
  }, [profile]);

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsRunning(false);
          onRecordShiftComplete(shiftMinutes);
          setShiftBanner(
            `Hoàn thành ca trực ${shiftMinutes} phút! Nhớ uống một ngụm nước ấm và thư giãn mắt 5 phút nhé.`
          );
          return shiftMinutes * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, shiftMinutes, onRecordShiftComplete]);

  const handleSelectPreset = (mins: number) => {
    setIsRunning(false);
    setShiftMinutes(mins);
    setSecondsLeft(mins * 60);
    setShiftBanner(null);
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedScore = Number(draftScore.replace(',', '.'));
    onUpdateProfile({
      ...profile,
      studentName: draftName.trim() || 'Bác sĩ tương lai',
      targetSchool: draftSchool.trim() || 'Đại học Y Hà Nội',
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

  const daysRemaining = Math.max(
    0,
    Math.ceil(
      (new Date(profile.examDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
    )
  );
  const clinicStats = getClinicStats(mistakes);
  const currentNote = notes[noteIndex % Math.max(notes.length, 1)];

  const formattedTimer = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(
    secondsLeft % 60
  ).padStart(2, '0')}`;

  return (
    <div className="space-y-8">
      {/* Hero Split */}
      <section className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        <div className="flex flex-col justify-between rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6 sm:p-8 lg:col-span-7">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-[var(--color-rose-med)]">
                Khối B · Toán – Hóa – Sinh · {profile.targetSchool}
              </p>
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
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-white px-3 py-2 text-sm text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Trường Y mục tiêu
                  <input
                    type="text"
                    value={draftSchool}
                    onChange={(e) => setDraftSchool(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-white px-3 py-2 text-sm text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Ngày thi dự kiến
                  <input
                    type="date"
                    value={draftExamDate}
                    onChange={(e) => setDraftExamDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-white px-3 py-2 text-sm text-[var(--color-ink)]"
                  />
                </label>
                <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                  Mục tiêu điểm (thang 30)
                  <input
                    type="text"
                    value={draftScore}
                    onChange={(e) => setDraftScore(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-white px-3 py-2 text-sm text-[var(--color-ink)]"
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
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface-soft)] lg:col-span-5">
          {!heroImgFailed ? (
            <img
              src={HERO_IMG}
              alt="Bàn học ôn thi ngành Y ấm áp với ống nghe, sổ tay sinh học và tách trà nóng"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="h-64 w-full object-cover lg:h-full"
            />
          ) : (
            <div className="flex h-64 w-full flex-col items-center justify-center p-6 text-center lg:h-full">
              <Heart className="h-10 w-10 text-[var(--color-rose-med)]" aria-hidden="true" />
              <p className="mt-3 font-display text-lg font-medium text-[var(--color-ink)]">
                Bàn học nhỏ cho ước mơ blouse trắng
              </p>
            </div>
          )}
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <section
        aria-label="Chỉ số ôn thi"
        className="grid grid-cols-2 gap-4 lg:grid-cols-4"
      >
        <div className="rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <Calendar className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Đếm ngược ngày thi</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <span className="font-mono text-2xl font-semibold tabular-nums">{daysRemaining}</span>
            <span className="text-base font-medium text-[var(--color-ink-muted)]">ngày</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
            Mục tiêu {profile.targetScore} điểm
          </p>
        </div>

        <div className="rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <BookOpen className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Kho đề đã tạo</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <span className="font-mono text-2xl font-semibold tabular-nums">{quizzes.length}</span>
            <span className="text-base font-medium text-[var(--color-ink-muted)]">bộ đề</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
            Sẵn sàng làm bài ngay
          </p>
        </div>

        <div className="rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <Heart className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Bệnh án lỗi sai</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <span className="font-mono text-2xl font-semibold tabular-nums">{clinicStats.activeCount}</span>
            <span className="text-base font-medium text-[var(--color-ink-muted)]">ca</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
            {clinicStats.graduatedCount} ca đã xuất viện
          </p>
        </div>

        <div className="rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
            <Coffee className="h-3.5 w-3.5 text-[var(--color-rose-med)]" aria-hidden="true" />
            <span>Ca trực đã xong</span>
          </div>
          <p className="mt-2 flex items-baseline gap-1.5 text-[var(--color-ink)]">
            <span className="font-mono text-2xl font-semibold tabular-nums">{profile.completedShifts}</span>
            <span className="text-base font-medium text-[var(--color-ink-muted)]">ca</span>
          </p>
          <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
            {profile.totalFocusMinutes} phút tập trung
          </p>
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
              <div
                className="flex items-center gap-1 rounded-lg bg-[var(--color-surface-soft)] p-1"
                role="group"
                aria-label="Thời lượng ca trực"
              >
                {SHIFT_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleSelectPreset(mins)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      shiftMinutes === mins
                        ? 'bg-white text-[var(--color-ink)] shadow-xs'
                        : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {mins} phút
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--color-border-warm)] pt-5">
              <div
                className="font-mono text-4xl font-semibold tracking-tight text-[var(--color-ink)] tabular-nums"
                aria-live="off"
              >
                {formattedTimer}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShiftBanner(null);
                    setIsRunning((r) => !r);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
                >
                  {isRunning ? (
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
                  onClick={() => handleSelectPreset(shiftMinutes)}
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
                {quizzes.map((quiz) => (
                  <li
                    key={quiz.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-2 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-base font-semibold text-[var(--color-ink)]">
                        {quiz.title}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--color-ink-muted)] tabular-nums">
                        {quiz.subject} · {quiz.questions.length} câu · {quiz.durationMinutes} phút
                        {quiz.lastScoreOutOfTen !== undefined
                          ? ` · Lần gần nhất ${quiz.lastScoreOutOfTen}/10`
                          : ''}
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
                        onClick={() => onDeleteQuiz(quiz.id)}
                        aria-label={`Xóa bộ đề "${quiz.title}"`}
                        className="rounded-lg p-2 text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-rose-med)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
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
                onClick={() => setNoteIndex((i) => (i + 1) % Math.max(notes.length, 1))}
                className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
              >
                Rút lời nhắn khác ({(noteIndex % Math.max(notes.length, 1)) + 1}/{notes.length})
              </button>
              <button
                type="button"
                onClick={() => setShowNoteForm((v) => !v)}
                className="text-xs font-medium text-[var(--color-rose-med)] hover:underline whitespace-nowrap"
              >
                {showNoteForm ? 'Đóng khung viết' : '+ Viết thêm lời nhắn'}
              </button>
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
                    className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-white px-3 py-2 text-sm text-[var(--color-ink)]"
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
                      className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-white px-3 py-1.5 text-xs text-[var(--color-ink)]"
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
                      className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-white px-3 py-1.5 text-xs text-[var(--color-ink)]"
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
              {scoreHistory.length > 0 && (
                <p className="text-xs font-semibold text-[var(--color-rose-med)] tabular-nums">
                  TB{' '}
                  {(
                    scoreHistory.reduce((acc, s) => acc + s.scoreOutOfTen, 0) /
                    scoreHistory.length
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
              <ul className="mt-4 divide-y divide-[var(--color-border-warm)]">
                {scoreHistory.slice(0, 4).map((entry) => (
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
            )}
          </div>

          {/* Export / Import Study Pack */}
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-6">
            <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
              Sao lưu &amp; Cài app trên iPhone
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--color-ink-muted)]">
              Xuất tệp sao lưu định kỳ để tránh Safari iPhone tự dọn bộ nhớ tạm nếu lâu ngày không mở, hoặc gửi tặng bộ đề cho bạn học.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Xuất sao lưu (JSON)</span>
              </button>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Khôi phục dữ liệu (JSON)</span>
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
              <PWAInstallButton />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
