import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlashcardStudio } from './components/FlashcardStudio';
import { MistakeClinic } from './components/MistakeClinic';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OverviewDashboard } from './components/OverviewDashboard';
import { QuizDropStudio } from './components/QuizDropStudio';
import { QuizRunner } from './components/QuizRunner';
import { TopNav, type ActiveTab } from './components/TopNav';
import {
  INITIAL_STUDY_PROFILE,
  SEED_FLASHCARDS,
  SEED_MISTAKES,
  SEED_NOTES,
  SEED_QUIZZES,
  SEED_SCORE_HISTORY,
} from './data/seedData';
import type {
  EncouragementNote,
  FlashcardItem,
  MistakeCase,
  MistakeDiagnosis,
  QuizAttemptResult,
  QuizPack,
  QuizQuestion,
  ScoreHistoryEntry,
  StudyProfile,
} from './types/study';
import {
  getCachedAiExplanation,
  setCachedAiExplanation,
} from './utils/aiExplainCache';
import { createMistakeCase, recordMistakeReview } from './utils/clinicLogic';

const STORAGE_KEYS = {
  profile: 'tramony_profile_v1',
  quizzes: 'tramony_quizzes_v1',
  mistakes: 'tramony_mistakes_v1',
  notes: 'tramony_notes_v1',
  flashcards: 'tramony_flashcards_v1',
  scoreHistory: 'tramony_score_history_v1',
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [profile, setProfile] = useState<StudyProfile>(() =>
    loadFromStorage(STORAGE_KEYS.profile, INITIAL_STUDY_PROFILE)
  );
  const [quizzes, setQuizzes] = useState<QuizPack[]>(() =>
    loadFromStorage(STORAGE_KEYS.quizzes, SEED_QUIZZES)
  );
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

  const [activeQuiz, setActiveQuiz] = useState<QuizPack | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [appPasscode, setAppPasscode] = useState('');

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
  }, [profile]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.quizzes, JSON.stringify(quizzes));
  }, [quizzes]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.mistakes, JSON.stringify(mistakes));
  }, [mistakes]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(notes));
  }, [notes]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.flashcards, JSON.stringify(flashcards));
  }, [flashcards]);

  useEffect(() => {
    window.localStorage.setItem(
      STORAGE_KEYS.scoreHistory,
      JSON.stringify(scoreHistory)
    );
  }, [scoreHistory]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { requiresPasscode?: boolean } | null) => {
        if (active && data?.requiresPasscode) {
          setRequiresPasscode(true);
        }
      })
      .catch(() => {
        // Offline mode: ignore health probe failure
      });
    return () => {
      active = false;
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 4000);
  }, []);

  const savedClinicQuestionIds = useMemo(
    () => new Set(mistakes.map((m) => m.question.id)),
    [mistakes]
  );

  const handleSaveAndStartQuiz = (pack: QuizPack, startImmediately: boolean) => {
    setQuizzes((prev) => [pack, ...prev]);
    if (startImmediately) {
      setActiveQuiz(pack);
      setActiveTab('runner');
    } else {
      setActiveTab('overview');
      showToast(`Đã lưu bộ đề "${pack.title}" vào kho đề.`);
    }
  };

  const handleStartQuizById = (quizId: string) => {
    const found = quizzes.find((q) => q.id === quizId);
    if (!found) return;
    setActiveQuiz(found);
    setActiveTab('runner');
  };

  const handleDeleteQuiz = (quizId: string) => {
    setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
    if (activeQuiz?.id === quizId) setActiveQuiz(null);
  };

  const handleFinishAttempt = useCallback(
    (quiz: QuizPack, result: QuizAttemptResult) => {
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
      };
      setScoreHistory((prev) => [historyItem, ...prev.slice(0, 29)]);

      if (quiz.sourceType === 'clinic') {
        setMistakes((prev) =>
          prev.map((m) => {
            const qResult = result.questionResults[m.question.id];
            if (!qResult) return m;
            return recordMistakeReview(m, qResult.isFullyCorrect);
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

        // Automatically admit every wrong/incomplete question into MistakeClinic
        const wrongQuestions = quiz.questions.filter((q) => {
          const qRes = result.questionResults[q.id];
          return qRes && !qRes.isFullyCorrect;
        });

        if (wrongQuestions.length > 0) {
          setMistakes((prev) => {
            let nextList = [...prev];
            const now = new Date();
            for (const q of wrongQuestions) {
              const qRes = result.questionResults[q.id];
              const normalizedPrompt = q.prompt.trim().toLowerCase();
              const existingIdx = nextList.findIndex(
                (m) =>
                  m.question.id === q.id ||
                  m.question.prompt.trim().toLowerCase() === normalizedPrompt
              );
              if (existingIdx >= 0) {
                const updated = recordMistakeReview(nextList[existingIdx], false, now);
                nextList[existingIdx] = {
                  ...updated,
                  userAnswerSummary: qRes.userAnswerSummary,
                };
              } else {
                const defaultDiag: MistakeDiagnosis =
                  q.type === 'short_answer'
                    ? 'Tính ẩu'
                    : q.type === 'true_false'
                      ? 'Bị bẫy từ khóa'
                      : 'Quên lý thuyết';
                nextList = [
                  createMistakeCase({
                    question: q,
                    userAnswerSummary: qRes.userAnswerSummary,
                    diagnosis: defaultDiag,
                    note: `Tự động ghi nhận từ đề "${quiz.title}".`,
                    now,
                  }),
                  ...nextList,
                ];
              }
            }
            return nextList;
          });
          showToast(
            `Đã tự động đưa ${wrongQuestions.length} câu làm sai vào Bệnh án lỗi sai (nhắc ôn 1 → 3 → 7 ngày).`
          );
        }
      }
    },
    [showToast]
  );

  const handleSaveToClinic = (params: {
    question: QuizQuestion;
    userAnswerSummary: string;
    diagnosis: MistakeDiagnosis;
    note: string;
  }) => {
    setMistakes((prev) => {
      if (prev.some((m) => m.question.id === params.question.id)) {
        return prev;
      }
      const nextCase = createMistakeCase(params);
      return [nextCase, ...prev];
    });
    showToast('Đã lưu câu hỏi vào Bệnh án lỗi sai.');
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
      title: `Phiên chữa bệnh án (${casesToTest.length} câu)`,
      subject: 'Khác',
      durationMinutes: Math.max(3, casesToTest.length * 2),
      questions: casesToTest.map((c) => c.question),
      createdAt: new Date().toISOString(),
      sourceType: 'clinic',
    };
    setActiveQuiz(clinicPack);
    setActiveTab('runner');
  };

  const handleExplainQuestion = useCallback(
    async (question: QuizQuestion, correctAnswerSummary: string): Promise<string> => {
      // 1. Always check localStorage cache first before touching /api/explain-question
      const cachedLocal = getCachedAiExplanation(question, correctAnswerSummary);
      if (cachedLocal) {
        return cachedLocal;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (appPasscode.trim()) {
        headers['x-app-passcode'] = appPasscode.trim();
      }

      const response = await fetch('/api/explain-question', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: question.prompt,
          correctAnswerSummary,
          subject: question.subject,
        }),
      });
      const data = (await response.json()) as {
        explanation?: string;
        error?: string;
        code?: string;
      };
      if (response.status === 401 || data.code === 'PASSCODE_REQUIRED') {
        setRequiresPasscode(true);
      }
      if (!response.ok || !data.explanation) {
        throw new Error(data.error || 'Không thể tạo giải thích từ AI.');
      }

      // 2. Persist to localStorage cache + saved quizzes & mistake cases
      setCachedAiExplanation(question, correctAnswerSummary, data.explanation);
      setQuizzes((prev) =>
        prev.map((pack) => ({
          ...pack,
          questions: pack.questions.map((q) =>
            q.id === question.id ? { ...q, explanation: data.explanation } : q
          ),
        }))
      );
      setMistakes((prev) =>
        prev.map((m) =>
          m.question.id === question.id
            ? { ...m, question: { ...m.question, explanation: data.explanation } }
            : m
        )
      );
      return data.explanation;
    },
    [appPasscode]
  );

  const handleExplainClinicCase = useCallback(
    async (caseId: string) => {
      const target = mistakes.find((m) => m.id === caseId);
      if (!target) return;
      const q = target.question;
      const summary =
        q.type === 'mcq'
          ? `Đáp án ${q.correctOption}: ${
              q.options?.find((o) => o.label === q.correctOption)?.text ?? ''
            }`
          : q.type === 'true_false'
            ? (q.subItems?.map((s) => `${s.label}) ${s.isTrue ? 'Đúng' : 'Sai'}`).join(' · ') ?? '')
            : (q.correctAnswerText ?? '');
      const explanation = await handleExplainQuestion(q, summary);
      setMistakes((prev) =>
        prev.map((m) =>
          m.id === caseId ? { ...m, question: { ...m.question, explanation } } : m
        )
      );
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

  const handleImportFlashcardsFromQuiz = (quizId: string) => {
    const pack = quizzes.find((q) => q.id === quizId);
    if (!pack) return;
    const newCards: FlashcardItem[] = pack.questions.map((q, idx) => {
      let back = '';
      if (q.type === 'mcq') {
        const rightOpt = q.options?.find((o) => o.label === q.correctOption);
        back = `Đáp án ${q.correctOption}: ${rightOpt?.text ?? ''}`;
      } else if (q.type === 'true_false') {
        back =
          q.subItems
            ?.map((s) => `${s.label}) ${s.isTrue ? 'Đúng' : 'Sai'}`)
            .join(' · ') ?? '';
      } else {
        back = `Đáp số: ${q.correctAnswerText ?? ''}`;
      }
      if (q.explanation) back += ` — ${q.explanation}`;
      return {
        id: `fc-${Date.now()}-${idx}`,
        subject: q.subject,
        front: q.prompt,
        back,
        mastered: false,
        createdAt: new Date().toISOString(),
      };
    });
    setFlashcards((prev) => [...newCards, ...prev]);
    showToast(`Đã tạo ${newCards.length} thẻ ghi nhớ từ "${pack.title}".`);
  };

  const handleToggleFlashcardMastered = (id: string) => {
    setFlashcards((prev) =>
      prev.map((c) => (c.id === id ? { ...c, mastered: !c.mastered } : c))
    );
  };

  const handleDeleteFlashcard = (id: string) => {
    setFlashcards((prev) => prev.filter((c) => c.id !== id));
  };

  const handleRecordShiftComplete = useCallback((minutes: number) => {
    setProfile((prev) => ({
      ...prev,
      completedShifts: prev.completedShifts + 1,
      totalFocusMinutes: prev.totalFocusMinutes + minutes,
    }));
  }, []);

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile,
      quizzes,
      mistakes,
      notes,
      flashcards,
      scoreHistory,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tram-on-y-du-lieu-on-thi.json';
    link.click();
    URL.revokeObjectURL(url);
    showToast('Đã xuất tệp sao lưu dữ liệu ôn thi (.json).');
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        profile?: StudyProfile;
        quizzes?: QuizPack[];
        mistakes?: MistakeCase[];
        notes?: EncouragementNote[];
        flashcards?: FlashcardItem[];
        scoreHistory?: ScoreHistoryEntry[];
      };
      if (parsed.profile) setProfile(parsed.profile);
      if (Array.isArray(parsed.quizzes)) setQuizzes(parsed.quizzes);
      if (Array.isArray(parsed.mistakes)) setMistakes(parsed.mistakes);
      if (Array.isArray(parsed.notes)) setNotes(parsed.notes);
      if (Array.isArray(parsed.flashcards)) setFlashcards(parsed.flashcards);
      if (Array.isArray(parsed.scoreHistory)) setScoreHistory(parsed.scoreHistory);
      showToast('Đã khôi phục toàn bộ dữ liệu ôn thi thành công.');
    } catch {
      showToast('Tệp JSON không hợp lệ hoặc bị lỗi định dạng.');
    }
  };

  return (
    <div className="min-h-screen overflow-x-clip bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPrimaryCreate={() => setActiveTab('studio')}
      />

      {requiresPasscode && (
        <div className="mx-auto mt-3 max-w-[1200px] px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-4 py-2.5 text-xs">
            <span className="font-medium text-[var(--color-ink-muted)]">
              Máy chủ đang bật khóa mã truy cập cho tính năng AI (Offline vẫn dùng tự do):
            </span>
            <label className="flex items-center gap-2">
              <span className="font-semibold text-[var(--color-ink)]">Mã truy cập:</span>
              <input
                type="password"
                value={appPasscode}
                onChange={(e) => setAppPasscode(e.target.value)}
                placeholder="Nhập APP_PASSCODE..."
                className="w-40 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1 text-xs text-[var(--color-ink)] focus:border-[var(--color-rose-med)] focus:outline-none"
              />
            </label>
          </div>
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="mx-auto mt-4 max-w-[1200px] px-4 sm:px-6"
        >
          <div className="rounded-xl border border-[var(--color-sage-med)]/30 bg-[var(--color-sage-tint)] px-4 py-2.5 text-sm font-medium text-[var(--color-sage-med)]">
            {toastMsg}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1200px] px-4 pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-8 md:pb-10">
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
            onRecordShiftComplete={handleRecordShiftComplete}
            onExportBackup={handleExportBackup}
            onImportBackup={(file) => void handleImportBackup(file)}
          />
        )}

        {activeTab === 'studio' && (
          <QuizDropStudio
            onSaveAndStartQuiz={handleSaveAndStartQuiz}
            appPasscode={appPasscode}
            onPasscodeRequired={() => setRequiresPasscode(true)}
          />
        )}

        {activeTab === 'runner' && (
          <QuizRunner
            activeQuiz={activeQuiz}
            allQuizzes={quizzes}
            onSelectQuiz={handleStartQuizById}
            onFinishAttempt={handleFinishAttempt}
            onSaveToClinic={handleSaveToClinic}
            savedClinicQuestionIds={savedClinicQuestionIds}
            onExplainQuestion={handleExplainQuestion}
            onOpenStudio={() => setActiveTab('studio')}
            onBackToOverview={() => setActiveTab('overview')}
          />
        )}

        {activeTab === 'clinic' && (
          <MistakeClinic
            mistakes={mistakes}
            onReviewCase={handleReviewClinicCase}
            onDeleteCase={handleDeleteClinicCase}
            onStartReexamQuiz={handleStartReexamQuiz}
            onExplainCase={handleExplainClinicCase}
          />
        )}

        {activeTab === 'flashcards' && (
          <FlashcardStudio
            flashcards={flashcards}
            quizzes={quizzes}
            onAddFlashcard={handleAddFlashcard}
            onImportFromQuiz={handleImportFlashcardsFromQuiz}
            onToggleMastered={handleToggleFlashcardMastered}
            onDeleteFlashcard={handleDeleteFlashcard}
          />
        )}
      </main>

      <OfflineIndicator />
    </div>
  );
}
