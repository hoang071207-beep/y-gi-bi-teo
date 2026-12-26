export type Subject = 'Sinh học' | 'Hóa học' | 'Toán học' | 'Tiếng Anh' | 'Khác';

export type QuestionType = 'mcq' | 'true_false' | 'short_answer';

export type OptionLabel = 'A' | 'B' | 'C' | 'D';

export type SubItemLabel = 'a' | 'b' | 'c' | 'd';

export interface McqOption {
  label: OptionLabel;
  text: string;
}

export interface TrueFalseSubItem {
  label: SubItemLabel;
  text: string;
  isTrue: boolean;
}

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  /** Optional shared reading passage / cloze text / flyer / leaflet attached to this question. */
  passage?: string;
  /** Optional heading or instruction for the shared reading passage. */
  passageTitle?: string;
  options?: McqOption[];
  correctOption?: OptionLabel;
  subItems?: TrueFalseSubItem[];
  correctAnswerText?: string;
  explanation?: string;
  subject: Subject;
  answerMissing?: boolean;
}

export interface QuizPack {
  id: string;
  title: string;
  subject: Subject;
  durationMinutes: number;
  questions: QuizQuestion[];
  createdAt: string;
  sourceType: 'file' | 'paste' | 'ai' | 'sample' | 'clinic';
  lastScoreOutOfTen?: number;
  attemptsCount?: number;
}

export type UserAnswer =
  | { type: 'mcq'; selectedOption?: OptionLabel }
  | { type: 'true_false'; selections: Partial<Record<SubItemLabel, boolean>> }
  | { type: 'short_answer'; text: string };

export interface QuestionGradeResult {
  questionId: string;
  earnedPoints: number;
  maxPoints: number;
  isFullyCorrect: boolean;
  correctSubCount?: number;
  userAnswerSummary: string;
  correctAnswerSummary: string;
}

export interface QuizAttemptResult {
  quizId: string;
  quizTitle: string;
  submittedAt: string;
  elapsedSeconds: number;
  totalEarned: number;
  totalMax: number;
  scoreOutOfTen: number;
  correctCount: number;
  totalCount: number;
  questionResults: Record<string, QuestionGradeResult>;
  /** Snapshot of the user's submitted answers so per-question review stays intact across tab switches. */
  answers?: Record<string, UserAnswer>;
}

export type MistakeDiagnosis =
  | 'Quên lý thuyết'
  | 'Bị bẫy từ khóa'
  | 'Tính ẩu'
  | 'Thiếu giờ';

export type ClinicStatus = 'Đang điều trị' | 'Đã xuất viện';

export interface MistakeCase {
  id: string;
  question: QuizQuestion;
  userAnswerSummary: string;
  diagnosis: MistakeDiagnosis;
  note: string;
  consecutiveCorrect: number;
  status: ClinicStatus;
  createdAt: string;
  lastReviewedAt?: string;
  nextReviewAt: string;
}

export interface EncouragementNote {
  id: string;
  text: string;
  author: string;
  category: 'Động viên' | 'Nhắc sức khỏe' | 'Mẹo thi';
  createdAt: string;
}

export interface StudyProfile {
  studentName: string;
  targetSchool: string;
  examDate: string;
  targetScore: number;
  completedShifts: number;
  totalFocusMinutes: number;
}

export interface FlashcardItem {
  id: string;
  subject: Subject;
  front: string;
  back: string;
  mastered: boolean;
  createdAt: string;
}

export interface QuestionAttemptStat {
  questionId: string;
  subject: Subject;
  type: QuestionType;
  earnedPoints: number;
  maxPoints: number;
  isFullyCorrect: boolean;
}

export interface ScoreHistoryEntry {
  id: string;
  quizId: string;
  quizTitle: string;
  subject: Subject;
  scoreOutOfTen: number;
  correctCount: number;
  totalCount: number;
  elapsedSeconds: number;
  submittedAt: string;
  questionStats?: QuestionAttemptStat[];
}

export interface FlaggedQuestionItem {
  question: QuizQuestion;
  flaggedAt: string;
  quizTitle?: string;
}

export interface BackupMeta {
  lastBackupAt?: string;
  dismissedAt?: string;
  trackingStartedAt: string;
}

export type ThemeMode = 'light' | 'dark';

