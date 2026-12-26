import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ChillMiniPlayer } from './components/ChillMiniPlayer';
import { EASE_SMOOTH, ScrollProgressBar } from './components/MotionPrimitives';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewDashboard } from './components/OverviewDashboard';
import { TopNav, type ActiveTab } from './components/TopNav';

const FlashcardStudio = lazy(() =>
  import('./components/FlashcardStudio').then((m) => ({ default: m.FlashcardStudio }))
);
const MistakeClinic = lazy(() =>
  import('./components/MistakeClinic').then((m) => ({ default: m.MistakeClinic }))
);
const QuizDropStudio = lazy(() =>
  import('./components/QuizDropStudio').then((m) => ({ default: m.QuizDropStudio }))
);
const QuizRunner = lazy(() =>
  import('./components/QuizRunner').then((m) => ({ default: m.QuizRunner }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
import {
  INITIAL_STUDY_PROFILE,
  SEED_FLASHCARDS,
  SEED_MISTAKES,
  SEED_NOTES,
  SEED_QUIZZES,
  SEED_SCORE_HISTORY,
} from './data/seedData';
import type {
  BackupMeta,
  EncouragementNote,
  FlaggedQuestionItem,
  FlashcardItem,
  MistakeCase,
  MistakeDiagnosis,
  QuestionAttemptStat,
  QuizAttemptResult,
  QuizPack,
  QuizQuestion,
  ScoreHistoryEntry,
  StudyProfile,
  Subject,
  ThemeMode,
} from './types/study';
import {
  normalizePromptKey,
  recordMistakeReview,
  selectQuickClinicQuestions,
  upsertMistakeCase,
} from './utils/clinicLogic';
import {
  getCachedAiExplanation,
  setCachedAiExplanation,
} from './utils/aiExplainCache';
import { buildOptionsContext } from './utils/aiExplainFormat';
import { mergeSeedItemsById } from './utils/seedMerge';
import { validateBackupPayload } from './utils/backupValidation';
import { buildAiRequestHeaders } from './utils/aiKeyStorage';
import {
  resolveMatchingAttemptResult,
  shouldClearAttemptOnStartQuiz,
} from './utils/quizSession';
import { clearQuizDraft, loadAnyQuizDraft } from './utils/quizDraft';
import { APP_VERSION } from './version';

const STORAGE_KEYS = {
  profile: 'tramony_profile_v1',
  quizzes: 'tramony_quizzes_v1',
  mistakes: 'tramony_mistakes_v1',
  notes: 'tramony_notes_v1',
  flashcards: 'tramony_flashcards_v1',
  scoreHistory: 'tramony_score_history_v1',
  flagged: 'tramony_flagged_v1',
  theme: 'tramony_theme_v1',
  backupMeta: 'tramony_backup_meta_v1',
  seenSeedIds: 'tramony_seen_seed_ids_v1',
};

function safeSetStorage(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadInitialBackupMeta(
  quizzes: QuizPack[],
  scoreHistory: ScoreHistoryEntry[],
  mistakes: MistakeCase[]
): BackupMeta {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.backupMeta);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BackupMeta>;
      if (parsed && typeof parsed.trackingStartedAt === 'string') {
        return {
          lastBackupAt: parsed.lastBackupAt,
          dismissedAt: parsed.dismissedAt,
          trackingStartedAt: parsed.trackingStartedAt,
        };
      }
    }
    const hadExistingProfile = Boolean(
      window.localStorage.getItem(STORAGE_KEYS.profile)
    );
    if (hadExistingProfile) {
      const timestamps = [
        ...quizzes.map((q) => q.createdAt),
        ...scoreHistory.map((s) => s.submittedAt),
        ...mistakes.map((m) => m.createdAt),
      ]
        .map((iso) => new Date(iso).getTime())
        .filter((ts) => !Number.isNaN(ts));
      if (timestamps.length > 0) {
        return {
          trackingStartedAt: new Date(Math.min(...timestamps)).toISOString(),
        };
      }
    }
  } catch {
    // Fallback to current timestamp
  }
  return { trackingStartedAt: new Date().toISOString() };
}

function buildFlashcardFromQuestion(
  q: QuizQuestion,
  extra?: { note?: string; explanationOverride?: string }
): { front: string; back: string } {
  let front = q.prompt.trim();
  let back = '';

  if (q.type === 'mcq') {
    const rightOpt = q.options?.find((o) => o.label === q.correctOption);
    back = q.correctOption
      ? `Đáp án ${q.correctOption}: ${rightOpt?.text ?? ''}`
      : 'Đáp án: Chưa cập nhật';
  } else if (q.type === 'true_false') {
    if (q.subItems && q.subItems.length > 0) {
      const statements = q.subItems
        .map((s) => `${s.label}) ${s.text}`)
        .join('\n');
      front = `${front}\n${statements}`;
      back = q.subItems
        .map((s) => `${s.label}) ${s.isTrue ? 'Đúng' : 'Sai'} — ${s.text}`)
        .join('\n');
    } else {
      back = 'Đáp án: Chưa cập nhật';
    }
  } else {
    back = `Đáp số: ${q.correctAnswerText || 'Chưa cập nhật'}`;
  }

  const note = extra?.note?.trim();
  const explain = (extra?.explanationOverride ?? q.explanation ?? '').trim();
  if (note) back += `\nMẹo: ${note}`;
  else if (explain) back += `\n${explain}`;

  return { front, back };
}

const SESSION_TAB_KEY = 'tramony_active_tab_session_v1';
const SESSION_CLINIC_PACK_KEY = 'tramony_active_clinic_pack_v1';

export default function App() {
  const [quizzes, setQuizzes] = useState<QuizPack[]>(() =>
    loadFromStorage(STORAGE_KEYS.quizzes, SEED_QUIZZES)
  );
  const [activeQuiz, setActiveQuiz] = useState<QuizPack | null>(() => {
    const draft = loadAnyQuizDraft();
    if (!draft) return null;
    const savedList = loadFromStorage(STORAGE_KEYS.quizzes, SEED_QUIZZES);
    const matchedSaved = savedList.find((q) => q.id === draft.quizId);
    if (matchedSaved) return matchedSaved;
    try {
      const rawClinic = window.sessionStorage.getItem(SESSION_CLINIC_PACK_KEY);
      if (rawClinic) {
        const clinicPack = JSON.parse(rawClinic) as QuizPack;
        if (clinicPack && clinicPack.id === draft.quizId) {
          return clinicPack;
        }
      }
    } catch {
      // Ignore sessionStorage errors
    }
    return null;
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    try {
      const saved = window.sessionStorage.getItem(SESSION_TAB_KEY);
      if (
        saved === 'overview' ||
        saved === 'studio' ||
        saved === 'runner' ||
        saved === 'clinic' ||
        saved === 'flashcards'
      ) {
        return saved;
      }
    } catch {
      // Ignore sessionStorage errors
    }
    return 'overview';
  });

  useEffect(() => {
    try {
      window.sessionStorage.setItem(SESSION_TAB_KEY, activeTab);
    } catch {
      // Ignore sessionStorage errors
    }
  }, [activeTab]);

  const [profile, setProfile] = useState<StudyProfile>(() => {
    const merged: StudyProfile = {
      ...INITIAL_STUDY_PROFILE,
      ...loadFromStorage(STORAGE_KEYS.profile, INITIAL_STUDY_PROFILE),
    };
    const MIGRATION_KEY = 'tramony_default_ump_295_v1';
    try {
      if (!window.localStorage.getItem(MIGRATION_KEY)) {
        if (merged.targetSchool === 'Đại học Y Hà Nội') {
          merged.targetSchool = INITIAL_STUDY_PROFILE.targetSchool;
        }
        if (merged.targetScore === 28.5) {
          merged.targetScore = INITIAL_STUDY_PROFILE.targetScore;
        }
        window.localStorage.setItem(MIGRATION_KEY, '1');
      }
    } catch {
      // Ignore storage errors
    }
    return merged;
  });
  const [mistakes, setMistakes] = useState<MistakeCase[]>(() =>
    loadFromStorage(STORAGE_KEYS.mistakes, SEED_MISTAKES)
  );
  const [notes, setNotes] = useState<EncouragementNote[]>(() =>
    loadFromStorage(STORAGE_KEYS.notes, SEED_NOTES)
  );
  const [flashcards, setFlashcards] = useState<FlashcardItem[]>(() =>
    loadFromStorage(STORAGE_KEYS.flashcards, SEED_FLASHCARDS)
  );
  const [scoreHistory, setScoreHistory] = useState<ScoreHistoryEntry[]>(() =>
    loadFromStorage(STORAGE_KEYS.scoreHistory, SEED_SCORE_HISTORY)
  );
  const [flaggedQuestions, setFlaggedQuestions] = useState<FlaggedQuestionItem[]>(
    () => loadFromStorage(STORAGE_KEYS.flagged, [])
  );
  const [theme, setTheme] = useState<ThemeMode>(() =>
    loadFromStorage(STORAGE_KEYS.theme, 'light')
  );
  const [backupMeta, setBackupMeta] = useState<BackupMeta>(() =>
    loadInitialBackupMeta(
      loadFromStorage(STORAGE_KEYS.quizzes, SEED_QUIZZES),
      loadFromStorage(STORAGE_KEYS.scoreHistory, SEED_SCORE_HISTORY),
      loadFromStorage(STORAGE_KEYS.mistakes, SEED_MISTAKES)
    )
  );

  const [activeQuizResult, setActiveQuizResult] = useState<QuizAttemptResult | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const storageFullWarnedRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const persistWithQuotaCheck = useCallback(
    (key: string, value: string) => {
      const ok = safeSetStorage(key, value);
      if (!ok && !storageFullWarnedRef.current) {
        storageFullWarnedRef.current = true;
        showToast(
          'Bộ nhớ trình duyệt gần đầy — hãy vào Tổng quan > Xuất file .json để sao lưu dữ liệu.'
        );
      }
    },
    [showToast]
  );

  useEffect(() => {
    try {
      if (activeQuiz?.sourceType === 'clinic') {
        window.sessionStorage.setItem(
          SESSION_CLINIC_PACK_KEY,
          JSON.stringify(activeQuiz)
        );
      } else {
        window.sessionStorage.removeItem(SESSION_CLINIC_PACK_KEY);
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }, [activeQuiz]);

  // Lifted Shift Timer state (wall-clock driven so background tabs & locked iPhone screens stay accurate)
  const [shiftMinutes, setShiftMinutes] = useState(45);
  const [shiftSecondsLeft, setShiftSecondsLeft] = useState(45 * 60);
  const [isShiftRunning, setIsShiftRunning] = useState(false);
  const [shiftBanner, setShiftBanner] = useState<string | null>(null);
  const shiftSecondsLeftRef = useRef(shiftSecondsLeft);
  shiftSecondsLeftRef.current = shiftSecondsLeft;

  useEffect(() => {
    if (!isShiftRunning) return;
    const endAtMs = Date.now() + shiftSecondsLeftRef.current * 1000;
    const syncShiftClock = () => {
      setShiftSecondsLeft(Math.max(0, Math.ceil((endAtMs - Date.now()) / 1000)));
    };
    const timer = window.setInterval(syncShiftClock, 1000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncShiftClock();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isShiftRunning]);

  useEffect(() => {
    if (!isShiftRunning || shiftSecondsLeft > 0) return;
    setIsShiftRunning(false);
    setProfile((prev) => ({
      ...prev,
      completedShifts: prev.completedShifts + 1,
      totalFocusMinutes: prev.totalFocusMinutes + shiftMinutes,
    }));
    setShiftBanner(
      `Hoàn thành ca trực ${shiftMinutes} phút! Nhớ uống một ngụm nước ấm và thư giãn mắt 5 phút nhé.`
    );
    setShiftSecondsLeft(shiftMinutes * 60);
  }, [isShiftRunning, shiftSecondsLeft, shiftMinutes]);

  const handleChangeShiftMinutes = useCallback((mins: number) => {
    const clamped = Math.max(1, Math.min(180, Math.round(mins) || 25));
    setIsShiftRunning(false);
    setShiftMinutes(clamped);
    setShiftSecondsLeft(clamped * 60);
    setShiftBanner(null);
  }, []);

  const handleToggleShiftRunning = useCallback(() => {
    setShiftBanner(null);
    setIsShiftRunning((r) => !r);
  }, []);

  const handleResetShift = useCallback(() => {
    setIsShiftRunning(false);
    setShiftSecondsLeft(shiftMinutes * 60);
    setShiftBanner(null);
  }, [shiftMinutes]);

  // Merge newly added seed items by ID on app update without overwriting user data
  useEffect(() => {
    const seenIds = loadFromStorage<string[]>(STORAGE_KEYS.seenSeedIds, []);
    const quizMerge = mergeSeedItemsById(quizzes, SEED_QUIZZES, seenIds);
    const noteMerge = mergeSeedItemsById(notes, SEED_NOTES, quizMerge.nextSeenSeedIds);
    const cardMerge = mergeSeedItemsById(
      flashcards,
      SEED_FLASHCARDS,
      noteMerge.nextSeenSeedIds
    );
    if (quizMerge.addedCount > 0) setQuizzes(quizMerge.items);
    if (noteMerge.addedCount > 0) setNotes(noteMerge.items);
    if (cardMerge.addedCount > 0) setFlashcards(cardMerge.items);
    if (cardMerge.nextSeenSeedIds.length !== seenIds.length) {
      safeSetStorage(
        STORAGE_KEYS.seenSeedIds,
        JSON.stringify(cardMerge.nextSeenSeedIds)
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Check /version.json for new deployments
  useEffect(() => {
    let cancelled = false;
    const checkVersion = async () => {
      try {
        const res = await fetch('/version.json', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { version?: string };
        if (!cancelled && data.version && data.version !== APP_VERSION) {
          setAvailableVersion(data.version);
        }
      } catch {
        // Ignore offline errors
      }
    };
    void checkVersion();
    const onFocus = () => void checkVersion();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.profile, JSON.stringify(profile));
  }, [profile, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.quizzes, JSON.stringify(quizzes));
  }, [quizzes, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.mistakes, JSON.stringify(mistakes));
  }, [mistakes, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.notes, JSON.stringify(notes));
  }, [notes, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.flashcards, JSON.stringify(flashcards));
  }, [flashcards, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.scoreHistory, JSON.stringify(scoreHistory));
  }, [scoreHistory, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.flagged, JSON.stringify(flaggedQuestions));
  }, [flaggedQuestions, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.theme, JSON.stringify(theme));
    document.documentElement.classList.toggle('dark', theme === 'dark');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#181311' : '#fcf9f6');
    }
  }, [theme, persistWithQuotaCheck]);

  useEffect(() => {
    persistWithQuotaCheck(STORAGE_KEYS.backupMeta, JSON.stringify(backupMeta));
  }, [backupMeta, persistWithQuotaCheck]);

  useEffect(() => {
    try {
      window.localStorage.removeItem('tramony_app_passcode_v1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  const savedClinicQuestionIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of mistakes) {
      set.add(m.question.id);
      set.add(normalizePromptKey(m.question));
    }
    return set;
  }, [mistakes]);

  const savedClinicMetaMap = useMemo(() => {
    const map: Record<string, { diagnosis: MistakeDiagnosis; note: string }> = {};
    for (const m of mistakes) {
      const entry = { diagnosis: m.diagnosis, note: m.note };
      map[m.question.id] = entry;
      map[normalizePromptKey(m.question)] = entry;
    }
    return map;
  }, [mistakes]);

  const persistedFlaggedIds = useMemo(
    () => new Set(flaggedQuestions.map((f) => f.question.id)),
    [flaggedQuestions]
  );

  const handleSaveAndStartQuiz = (pack: QuizPack, startImmediately: boolean) => {
    setQuizzes((prev) => [pack, ...prev]);
    if (startImmediately) {
      setActiveQuiz(pack);
      setActiveQuizResult(null);
      setActiveTab('runner');
    } else {
      setActiveTab('overview');
      showToast(`Đã lưu bộ đề "${pack.title}" vào kho đề.`);
    }
  };

  const handleStartQuizById = (quizId: string) => {
    const found = quizzes.find((q) => q.id === quizId);
    if (!found) return;
    if (
      shouldClearAttemptOnStartQuiz({
        currentQuizId: activeQuiz?.id ?? null,
        nextQuizId: found.id,
        savedResult: activeQuizResult,
      })
    ) {
      setActiveQuizResult(null);
    }
    setActiveQuiz(found);
    setActiveTab('runner');
  };

  const handleDeleteQuiz = (quizId: string) => {
    clearQuizDraft(quizId);
    setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    if (activeQuiz?.id === quizId) {
      setActiveQuiz(null);
      setActiveQuizResult(null);
    }
  };

  const handleFinishAttempt = useCallback(
    (quiz: QuizPack, result: QuizAttemptResult) => {
      setActiveQuizResult(result);
      const questionStats: QuestionAttemptStat[] = quiz.questions.map((q) => {
        const res = result.questionResults[q.id];
        return {
          questionId: q.id,
          subject: q.subject,
          type: q.type,
          earnedPoints: res?.earnedPoints ?? 0,
          maxPoints: res?.maxPoints ?? 1,
          isFullyCorrect: res?.isFullyCorrect ?? false,
        };
      });

      const historyItem: ScoreHistoryEntry = {
        id: `hist-${Date.now()}`,
        quizId: quiz.id,
        quizTitle: quiz.title,
        subject: quiz.subject,
        scoreOutOfTen: result.scoreOutOfTen,
        correctCount: result.correctCount,
        totalCount: result.totalCount,
        elapsedSeconds: result.elapsedSeconds,
        submittedAt: result.submittedAt,
        questionStats,
      };
      setScoreHistory((prev) => [historyItem, ...prev.slice(0, 49)]);

      if (quiz.sourceType === 'clinic') {
        setMistakes((prev) =>
          prev.map((m) => {
            const qResult = result.questionResults[m.question.id];
            if (!qResult) return m;
            return recordMistakeReview(m, qResult.isFullyCorrect);
          })
        );
        setFlaggedQuestions((prev) =>
          prev.filter((item) => {
            const qResult = result.questionResults[item.question.id];
            if (!qResult) return true;
            return !qResult.isFullyCorrect;
          })
        );
      } else {
        setQuizzes((prev) =>
          prev.map((q) =>
            q.id === quiz.id
              ? {
                  ...q,
                  lastScoreOutOfTen: result.scoreOutOfTen,
                  attemptsCount: (q.attemptsCount ?? 0) + 1,
                }
              : q
          )
        );
      }
    },
    []
  );

  const handleSaveToClinic = (params: {
    question: QuizQuestion;
    userAnswerSummary: string;
    diagnosis: MistakeDiagnosis;
    note: string;
    preserveProgress?: boolean;
  }) => {
    setMistakes((prev) => upsertMistakeCase(prev, params));
    showToast(
      params.preserveProgress
        ? 'Đã cập nhật chẩn đoán & ghi chú trong Bệnh án.'
        : 'Đã lưu câu hỏi vào Bệnh án lỗi sai.'
    );
  };

  const handleRemoveFromClinic = (question: QuizQuestion) => {
    const key = normalizePromptKey(question);
    setMistakes((prev) =>
      prev.filter(
        (m) => m.question.id !== question.id && normalizePromptKey(m.question) !== key
      )
    );
    showToast('Đã gỡ câu hỏi khỏi Bệnh án lỗi sai.');
  };

  const handleSaveManyToClinic = (
    items: Array<{
      question: QuizQuestion;
      userAnswerSummary: string;
      diagnosis: MistakeDiagnosis;
      note: string;
    }>
  ) => {
    if (items.length === 0) return;
    setMistakes((prev) => {
      let next = prev;
      for (const item of items) {
        next = upsertMistakeCase(next, item);
      }
      return next;
    });
    showToast(`Đã lưu ${items.length} câu cần xem lại vào Bệnh án lỗi sai.`);
  };

  const handleReviewClinicCase = (caseId: string, passed: boolean) => {
    setMistakes((prev) =>
      prev.map((m) => (m.id === caseId ? recordMistakeReview(m, passed) : m))
    );
  };

  const handleDeleteClinicCase = (caseId: string) => {
    setMistakes((prev) => prev.filter((m) => m.id !== caseId));
  };

  const handleStartReexamQuiz = (casesToTest: MistakeCase[]) => {
    if (casesToTest.length === 0) return;
    const clinicPack: QuizPack = {
      id: `clinic-reexam-${Date.now()}`,
      title: `Phiên tái khám bệnh án (${casesToTest.length} câu)`,
      subject: 'Khác',
      durationMinutes: Math.max(3, casesToTest.length * 2),
      questions: casesToTest.map((c) => c.question),
      createdAt: new Date().toISOString(),
      sourceType: 'clinic',
    };
    setActiveQuiz(clinicPack);
    setActiveQuizResult(null);
    setActiveTab('runner');
  };

  const handleStartQuickClinic = (
    limit: 5 | 10,
    subjectFilter: Subject | 'Tất cả'
  ) => {
    const selection = selectQuickClinicQuestions({
      mistakes,
      flaggedQuestions,
      limit,
      subjectFilter,
    });
    if (selection.questions.length === 0) {
      showToast('Hiện chưa có câu đến hạn ôn hoặc câu phân vân để rút nhanh.');
      return;
    }
    const quickPack: QuizPack = {
      id: `clinic-reexam-quick-${Date.now()}`,
      title: `Khám nhanh ${selection.questions.length} câu (~${limit === 5 ? 5 : 10} phút)`,
      subject: subjectFilter === 'Tất cả' ? 'Khác' : subjectFilter,
      durationMinutes: limit === 5 ? 5 : 10,
      questions: selection.questions,
      createdAt: new Date().toISOString(),
      sourceType: 'clinic',
    };
    setActiveQuiz(quickPack);
    setActiveQuizResult(null);
    setActiveTab('runner');
  };

  const handleRetryWrongQuestions = useCallback(
    (quiz: QuizPack, wrongQuestions: QuizQuestion[]) => {
      if (wrongQuestions.length === 0) return;
      const retryPack: QuizPack = {
        id: `clinic-retry-${Date.now()}`,
        title: `Ôn câu sai: ${quiz.title} (${wrongQuestions.length} câu)`,
        subject: quiz.subject,
        durationMinutes: Math.max(3, wrongQuestions.length * 2),
        questions: wrongQuestions,
        createdAt: new Date().toISOString(),
        sourceType: 'clinic',
      };
      setActiveQuiz(retryPack);
      setActiveQuizResult(null);
      setActiveTab('runner');
    },
    []
  );

  const handleToggleFlagQuestion = (question: QuizQuestion, quizTitle: string) => {
    setFlaggedQuestions((prev) => {
      const exists = prev.some((f) => f.question.id === question.id);
      if (exists) {
        return prev.filter((f) => f.question.id !== question.id);
      }
      return [
        {
          question,
          flaggedAt: new Date().toISOString(),
          quizTitle,
        },
        ...prev,
      ];
    });
  };

  const handleClearFlaggedQuestion = (questionId: string) => {
    setFlaggedQuestions((prev) =>
      prev.filter((f) => f.question.id !== questionId)
    );
  };

  const handleExplainQuestion = useCallback(
    async (
      question: QuizQuestion,
      correctAnswerSummary: string,
      options?: { forceRefresh?: boolean }
    ): Promise<string> => {
      const forceRefresh = Boolean(options?.forceRefresh);
      const cached = forceRefresh
        ? null
        : getCachedAiExplanation(question, correctAnswerSummary);
      let explanation = cached;
      if (!explanation) {
        const response = await fetch('/api/explain-question', {
          method: 'POST',
          headers: buildAiRequestHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            prompt: question.prompt,
            passage: question.passage,
            correctAnswerSummary,
            subject: question.subject,
            optionsContext: buildOptionsContext(question),
            questionType: question.type,
            forceRefresh,
          }),
        });
        const rawBody = await response.text();
        let data: { explanation?: string; error?: string } = {};
        try {
          data = rawBody ? (JSON.parse(rawBody) as typeof data) : {};
        } catch {
          // Non-JSON response from proxy/server
        }
        if (!response.ok || !data.explanation) {
          throw new Error(
            data.error ||
              `Máy chủ AI đang bận hoặc gặp sự cố (${response.status}). Vui lòng thử lại sau.`
          );
        }
        explanation = data.explanation;
        setCachedAiExplanation(question, correctAnswerSummary, explanation);
      }
      // Cache explanation on matching saved quizzes, activeQuiz, mistake cases, and flagged questions
      const targetPromptKey = normalizePromptKey(question);
      setActiveQuiz((prev) =>
        prev
          ? {
              ...prev,
              questions: prev.questions.map((q) =>
                q.id === question.id ? { ...q, explanation } : q
              ),
            }
          : prev
      );
      setQuizzes((prev) =>
        prev.map((pack) => ({
          ...pack,
          questions: pack.questions.map((q) =>
            q.id === question.id ? { ...q, explanation } : q
          ),
        }))
      );
      setMistakes((prev) =>
        prev.map((m) =>
          m.question.id === question.id || normalizePromptKey(m.question) === targetPromptKey
            ? { ...m, question: { ...m.question, explanation } }
            : m
        )
      );
      setFlaggedQuestions((prev) =>
        prev.map((f) =>
          f.question.id === question.id || normalizePromptKey(f.question) === targetPromptKey
            ? { ...f, question: { ...f.question, explanation } }
            : f
        )
      );
      return explanation;
    },
    []
  );

  const handleExplainClinicCase = useCallback(
    async (caseId: string) => {
      const target = mistakes.find((m) => m.id === caseId);
      if (!target) return;
      const q = target.question;
      const summary =
        q.type === 'mcq'
          ? q.correctOption
            ? `Đáp án ${q.correctOption}: ${
                q.options?.find((o) => o.label === q.correctOption)?.text ?? ''
              }`
            : 'Chưa cập nhật'
          : q.type === 'true_false'
            ? (q.subItems?.map((s) => `${s.label}) ${s.isTrue ? 'Đúng' : 'Sai'}`).join(' · ') ?? '')
            : (q.correctAnswerText || 'Chưa cập nhật');
      await handleExplainQuestion(q, summary);
    },
    [mistakes, handleExplainQuestion]
  );

  const handleAddNote = (note: Omit<EncouragementNote, 'id' | 'createdAt'>) => {
    const newItem: EncouragementNote = {
      ...note,
      id: `note-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setNotes((prev) => [newItem, ...prev]);
    showToast('Đã thêm lời nhắn mới vào Hộp thuốc tinh thần.');
  };

  const handleUpdateNote = (
    id: string,
    patch: Partial<Pick<EncouragementNote, 'text' | 'author' | 'category'>>
  ) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...patch } : n))
    );
    showToast('Đã cập nhật lời nhắn trong Đơn thuốc tinh thần.');
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const handleResetDefaultNotes = () => {
    setNotes(SEED_NOTES);
    showToast('Đã khôi phục danh sách lời nhắn mẫu.');
  };

  const handleAddFlashcard = (
    item: Omit<FlashcardItem, 'id' | 'createdAt' | 'mastered'>
  ) => {
    const next: FlashcardItem = {
      ...item,
      id: `fc-${Date.now()}`,
      mastered: false,
      createdAt: new Date().toISOString(),
    };
    setFlashcards((prev) => [next, ...prev]);
    showToast('Đã thêm thẻ ghi nhớ mới.');
  };

  const handleAddBulkFlashcards = (
    items: Array<Omit<FlashcardItem, 'id' | 'createdAt' | 'mastered'>>
  ) => {
    if (items.length === 0) return;
    const nowIso = new Date().toISOString();
    const baseTs = Date.now();
    const nextCards: FlashcardItem[] = items.map((item, idx) => ({
      ...item,
      id: `fc-bulk-${baseTs}-${idx}`,
      mastered: false,
      createdAt: nowIso,
    }));
    setFlashcards((prev) => [...nextCards, ...prev]);
    showToast(`Đã thêm nhanh ${nextCards.length} thẻ ghi nhớ mới.`);
  };

  const handleImportFlashcardsFromQuiz = (quizId: string) => {
    const pack = quizzes.find((q) => q.id === quizId);
    if (!pack) return;
    const existingFronts = new Set(
      flashcards.map((c) => c.front.trim().toLowerCase().replace(/\s+/g, ' '))
    );
    const nowIso = new Date().toISOString();
    const baseTs = Date.now();
    const newCards: FlashcardItem[] = [];

    pack.questions.forEach((q, idx) => {
      const { front, back } = buildFlashcardFromQuestion(q);
      const frontKey = front.trim().toLowerCase().replace(/\s+/g, ' ');
      const promptKey = q.prompt.trim().toLowerCase().replace(/\s+/g, ' ');
      if (existingFronts.has(frontKey) || existingFronts.has(promptKey)) return;
      existingFronts.add(frontKey);
      existingFronts.add(promptKey);

      newCards.push({
        id: `fc-${baseTs}-${idx}`,
        subject: q.subject,
        front,
        back,
        mastered: false,
        createdAt: nowIso,
      });
    });

    if (newCards.length === 0) {
      showToast(`Tất cả câu hỏi trong "${pack.title}" đều đã có thẻ ghi nhớ.`);
      return;
    }
    setFlashcards((prev) => [...newCards, ...prev]);
    showToast(`Đã tạo ${newCards.length} thẻ ghi nhớ từ "${pack.title}".`);
  };

  const handleCreateSingleFlashcard = useCallback(
    (question: QuizQuestion, explanationText?: string) => {
      const { front, back } = buildFlashcardFromQuestion(question, {
        explanationOverride: explanationText,
      });
      const frontKey = front.trim().toLowerCase().replace(/\s+/g, ' ');
      const promptKey = question.prompt.trim().toLowerCase().replace(/\s+/g, ' ');
      const alreadyExists = flashcards.some((c) => {
        const key = c.front.trim().toLowerCase().replace(/\s+/g, ' ');
        return key === frontKey || key === promptKey;
      });
      if (alreadyExists) {
        showToast('Câu hỏi này đã có trong Thẻ ghi nhớ rồi.');
        return;
      }

      setFlashcards((prev) => {
        const exists = prev.some((c) => {
          const key = c.front.trim().toLowerCase().replace(/\s+/g, ' ');
          return key === frontKey || key === promptKey;
        });
        if (exists) return prev;
        return [
          {
            id: `fc-q-${Date.now()}`,
            subject: question.subject,
            front,
            back,
            mastered: false,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ];
      });
      showToast('Đã tạo 1 thẻ ghi nhớ mới từ câu hỏi & lời giải.');
    },
    [flashcards, showToast]
  );

  const handleToggleFlashcardMastered = (id: string) => {
    setFlashcards((prev) =>
      prev.map((c) => (c.id === id ? { ...c, mastered: !c.mastered } : c))
    );
  };

  const handleDeleteFlashcard = (id: string) => {
    setFlashcards((prev) => prev.filter((c) => c.id !== id));
  };

  const handleCreateFlashcardsFromClinic = (cases: MistakeCase[]) => {
    if (cases.length === 0) return;
    const existingFronts = new Set(
      flashcards.map((c) => c.front.trim().toLowerCase().replace(/\s+/g, ' '))
    );
    const nowIso = new Date().toISOString();
    const baseTs = Date.now();
    const newCards: FlashcardItem[] = [];

    cases.forEach((item, idx) => {
      const q = item.question;
      const { front, back } = buildFlashcardFromQuestion(q, { note: item.note });
      const frontKey = front.trim().toLowerCase().replace(/\s+/g, ' ');
      const promptKey = q.prompt.trim().toLowerCase().replace(/\s+/g, ' ');
      if (existingFronts.has(frontKey) || existingFronts.has(promptKey)) return;
      existingFronts.add(frontKey);
      existingFronts.add(promptKey);

      newCards.push({
        id: `fc-clinic-${baseTs}-${idx}`,
        subject: q.subject,
        front,
        back,
        mastered: false,
        createdAt: nowIso,
      });
    });

    if (newCards.length === 0) {
      showToast('Các ca đang điều trị đều đã có thẻ ghi nhớ rồi.');
      return;
    }
    setFlashcards((prev) => [...newCards, ...prev]);
    showToast(`Đã tạo ${newCards.length} thẻ ghi nhớ từ Bệnh án lỗi sai.`);
  };

  const handleExportBackup = () => {
    const exportedAt = new Date().toISOString();
    const payload = {
      appVersion: APP_VERSION,
      exportedAt,
      profile,
      quizzes,
      mistakes,
      notes,
      flashcards,
      scoreHistory,
      flaggedQuestions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tram-on-y-du-lieu-on-thi.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupMeta((prev) => ({
      trackingStartedAt: prev.trackingStartedAt || exportedAt,
      lastBackupAt: exportedAt,
      dismissedAt: undefined,
    }));
    showToast('Đã xuất tệp dữ liệu ôn thi (.json) và cập nhật mốc sao lưu.');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const validation = validateBackupPayload(JSON.parse(text));
      if (!validation.ok) {
        showToast(validation.error);
        return;
      }
      const parsed = validation.data as unknown as {
        profile?: StudyProfile;
        quizzes?: QuizPack[];
        mistakes?: MistakeCase[];
        notes?: EncouragementNote[];
        flashcards?: FlashcardItem[];
        scoreHistory?: ScoreHistoryEntry[];
        flaggedQuestions?: FlaggedQuestionItem[];
      };
      if (parsed.profile) {
        setProfile({ ...INITIAL_STUDY_PROFILE, ...parsed.profile });
      }
      if (Array.isArray(parsed.quizzes)) {
        setQuizzes(parsed.quizzes);
        if (activeQuiz) {
          const matched = parsed.quizzes.find((q) => q.id === activeQuiz.id) ?? null;
          setActiveQuiz(matched);
        }
      }
      setActiveQuizResult(null);
      clearQuizDraft();
      if (Array.isArray(parsed.mistakes)) setMistakes(parsed.mistakes);
      if (Array.isArray(parsed.notes)) setNotes(parsed.notes);
      if (Array.isArray(parsed.flashcards)) setFlashcards(parsed.flashcards);
      if (Array.isArray(parsed.scoreHistory)) setScoreHistory(parsed.scoreHistory);
      if (Array.isArray(parsed.flaggedQuestions)) {
        setFlaggedQuestions(parsed.flaggedQuestions);
      }
      showToast('Đã khôi phục toàn bộ dữ liệu ôn thi thành công.');
    } catch {
      showToast('Tệp JSON không hợp lệ hoặc bị lỗi định dạng.');
    }
  };

  const handleDismissBackupReminder = () => {
    setBackupMeta((prev) => ({
      ...prev,
      dismissedAt: new Date().toISOString(),
    }));
  };

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-dvh bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <ScrollProgressBar />
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPrimaryCreate={() => setActiveTab('studio')}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      {availableVersion && (
        <div
          role="status"
          className="mx-auto mt-3 max-w-[1200px] px-4 sm:px-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-rose-med)]/30 bg-[var(--color-rose-tint)] px-4 py-2 text-xs text-[var(--color-ink)]">
            <span>
              Đã có phiên bản mới (<strong>v{availableVersion}</strong>) — dữ liệu học tập của bạn vẫn được giữ nguyên.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if ('serviceWorker' in navigator) {
                    let reloaded = false;
                    const reloadOnce = () => {
                      if (reloaded) return;
                      reloaded = true;
                      window.location.reload();
                    };
                    navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, {
                      once: true,
                    });
                    const fallbackTimer = window.setTimeout(reloadOnce, 2500);
                    void navigator.serviceWorker
                      .getRegistration()
                      .then(async (reg) => {
                        if (!reg) {
                          window.clearTimeout(fallbackTimer);
                          reloadOnce();
                          return;
                        }
                        await reg.update().catch(() => {});
                        if (reg.waiting) {
                          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
                        } else if (!reg.installing) {
                          window.clearTimeout(fallbackTimer);
                          reloadOnce();
                        }
                      })
                      .catch(() => {
                        window.clearTimeout(fallbackTimer);
                        reloadOnce();
                      });
                  } else {
                    window.location.reload();
                  }
                }}
                className="rounded-lg bg-[var(--color-rose-med)] px-3 py-1 font-semibold text-white hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
              >
                Tải lại ngay
              </button>
              <button
                type="button"
                onClick={() => setAvailableVersion(null)}
                className="px-2 py-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]"
              >
                Để sau
              </button>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {toastMsg && (
          <motion.div
            key="app-toast"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.22, ease: EASE_SMOOTH }}
            className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4"
          >
            <div className="pointer-events-auto rounded-full border border-[var(--color-sage-med)]/35 bg-[var(--color-surface)]/95 px-4 py-2 text-xs font-semibold text-[var(--color-sage-med)] shadow-lg backdrop-blur-md sm:text-sm">
              {toastMsg}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="mx-auto max-w-[1200px] px-4 pt-8 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6">
        <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.24, ease: EASE_SMOOTH }}
        >
        <Suspense
          fallback={
            <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-8 text-sm text-[var(--color-ink-muted)]">
              Đang tải không gian học...
            </div>
          }
        >
        {activeTab === 'overview' && (
          <OverviewDashboard
            profile={profile}
            onUpdateProfile={setProfile}
            quizzes={quizzes}
            mistakes={mistakes}
            notes={notes}
            scoreHistory={scoreHistory}
            onAddNote={handleAddNote}
            onStartQuiz={handleStartQuizById}
            onDeleteQuiz={handleDeleteQuiz}
            onOpenStudio={() => setActiveTab('studio')}
            onOpenClinic={() => setActiveTab('clinic')}
            onOpenFlashcards={() => setActiveTab('flashcards')}
            shiftMinutes={shiftMinutes}
            shiftSecondsLeft={shiftSecondsLeft}
            isShiftRunning={isShiftRunning}
            shiftBanner={shiftBanner}
            onChangeShiftMinutes={handleChangeShiftMinutes}
            onToggleShiftRunning={handleToggleShiftRunning}
            onResetShift={handleResetShift}
            onExportBackup={handleExportBackup}
            onImportBackup={(file) => void handleImportBackup(file)}
            backupMeta={backupMeta}
            onDismissBackupReminder={handleDismissBackupReminder}
            onOpenSettings={() => setIsSettingsOpen(true)}
          />
        )}

        {activeTab === 'studio' && (
          <QuizDropStudio onSaveAndStartQuiz={handleSaveAndStartQuiz} />
        )}

        {activeTab === 'runner' && (
          <QuizRunner
            activeQuiz={activeQuiz}
            allQuizzes={quizzes}
            onSelectQuiz={handleStartQuizById}
            onFinishAttempt={handleFinishAttempt}
            onRetryWrongQuestions={handleRetryWrongQuestions}
            savedAttemptResult={resolveMatchingAttemptResult(activeQuiz, activeQuizResult)}
            onClearAttemptResult={() => setActiveQuizResult(null)}
            onSaveToClinic={handleSaveToClinic}
            onRemoveFromClinic={handleRemoveFromClinic}
            onSaveManyToClinic={handleSaveManyToClinic}
            savedClinicQuestionIds={savedClinicQuestionIds}
            savedClinicMetaMap={savedClinicMetaMap}
            onExplainQuestion={handleExplainQuestion}
            onCreateSingleFlashcard={handleCreateSingleFlashcard}
            onOpenStudio={() => setActiveTab('studio')}
            onBackToOverview={() => setActiveTab('overview')}
            persistedFlaggedIds={persistedFlaggedIds}
            onToggleFlagQuestion={handleToggleFlagQuestion}
          />
        )}

        {activeTab === 'clinic' && (
          <MistakeClinic
            mistakes={mistakes}
            flaggedQuestions={flaggedQuestions}
            onReviewCase={handleReviewClinicCase}
            onDeleteCase={handleDeleteClinicCase}
            onStartReexamQuiz={handleStartReexamQuiz}
            onStartQuickClinic={handleStartQuickClinic}
            onClearFlaggedQuestion={handleClearFlaggedQuestion}
            onExplainCase={handleExplainClinicCase}
            onCreateFlashcardsFromClinic={handleCreateFlashcardsFromClinic}
          />
        )}

        {activeTab === 'flashcards' && (
          <FlashcardStudio
            flashcards={flashcards}
            quizzes={quizzes}
            onAddFlashcard={handleAddFlashcard}
            onAddBulkFlashcards={handleAddBulkFlashcards}
            onImportFromQuiz={handleImportFlashcardsFromQuiz}
            onToggleMastered={handleToggleFlashcardMastered}
            onDeleteFlashcard={handleDeleteFlashcard}
          />
        )}
        </Suspense>
        </motion.div>
        </AnimatePresence>
      </main>

      <OfflineIndicator />
      <ChillMiniPlayer shiftRunning={isShiftRunning} />

      <Suspense fallback={null}>
        <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        profile={profile}
        onUpdateProfile={setProfile}
        notes={notes}
        onAddNote={handleAddNote}
        onUpdateNote={handleUpdateNote}
        onDeleteNote={handleDeleteNote}
        onResetDefaultNotes={handleResetDefaultNotes}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        backupMeta={backupMeta}
        onExportBackup={handleExportBackup}
      />
      </Suspense>
    </div>
    </MotionConfig>
  );
}
