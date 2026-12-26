import type {
  MistakeCase,
  MistakeDiagnosis,
  QuestionType,
  ScoreHistoryEntry,
  Subject,
} from '../types/study';

export interface AccuracyBucket {
  key: string;
  label: string;
  earnedPoints: number;
  maxPoints: number;
  questionCount: number;
  fullyCorrectCount: number;
  accuracyPercent: number | null;
  activeMistakeCount: number;
}

export interface TopicWeaknessSummary {
  topicTitle: string;
  subject: Subject;
  attemptsCount: number;
  averageScoreOutOfTen: number;
  accuracyPercent: number;
}

export interface DiagnosisCount {
  diagnosis: MistakeDiagnosis;
  count: number;
}

export interface WeaknessAnalyticsReport {
  bySubject: AccuracyBucket[];
  byQuestionType: AccuracyBucket[];
  weakestSubject: AccuracyBucket | null;
  weakestQuestionType: AccuracyBucket | null;
  weakestTopics: TopicWeaknessSummary[];
  topDiagnoses: DiagnosisCount[];
  totalTrackedQuestions: number;
}

const CORE_SUBJECTS: Subject[] = ['Toán học', 'Hóa học', 'Sinh học'];

const QUESTION_TYPE_META: Array<{ type: QuestionType; label: string }> = [
  { type: 'mcq', label: 'Trắc nghiệm 4 lựa chọn' },
  { type: 'true_false', label: 'Đúng / Sai (4 ý)' },
  { type: 'short_answer', label: 'Trả lời ngắn' },
];

function createEmptyBucket(key: string, label: string): AccuracyBucket {
  return {
    key,
    label,
    earnedPoints: 0,
    maxPoints: 0,
    questionCount: 0,
    fullyCorrectCount: 0,
    accuracyPercent: null,
    activeMistakeCount: 0,
  };
}

function finalizeBucket(bucket: AccuracyBucket): AccuracyBucket {
  const accuracyPercent =
    bucket.maxPoints > 0
      ? Math.round((bucket.earnedPoints / bucket.maxPoints) * 100)
      : null;
  return {
    ...bucket,
    earnedPoints: Number(bucket.earnedPoints.toFixed(2)),
    maxPoints: Number(bucket.maxPoints.toFixed(2)),
    accuracyPercent,
  };
}

function pickWeakestBucket(buckets: AccuracyBucket[]): AccuracyBucket | null {
  const withAttempts = buckets.filter((b) => b.accuracyPercent !== null);
  if (withAttempts.length > 0) {
    return [...withAttempts].sort((a, b) => {
      const diff = (a.accuracyPercent ?? 100) - (b.accuracyPercent ?? 100);
      if (diff !== 0) return diff;
      if (b.activeMistakeCount !== a.activeMistakeCount) {
        return b.activeMistakeCount - a.activeMistakeCount;
      }
      return b.questionCount - a.questionCount;
    })[0];
  }

  const withMistakes = buckets.filter((b) => b.activeMistakeCount > 0);
  if (withMistakes.length > 0) {
    return [...withMistakes].sort(
      (a, b) => b.activeMistakeCount - a.activeMistakeCount
    )[0];
  }

  return null;
}

export function isClinicSessionQuizId(quizId: string): boolean {
  return quizId.startsWith('clinic-reexam-') || quizId.startsWith('clinic-retry-');
}

export function computeWeaknessAnalytics(
  scoreHistory: ScoreHistoryEntry[],
  mistakes: MistakeCase[]
): WeaknessAnalyticsReport {
  const subjectMap = new Map<Subject, AccuracyBucket>([
    ['Toán học', createEmptyBucket('Toán học', 'Toán học')],
    ['Hóa học', createEmptyBucket('Hóa học', 'Hóa học')],
    ['Sinh học', createEmptyBucket('Sinh học', 'Sinh học')],
    ['Tiếng Anh', createEmptyBucket('Tiếng Anh', 'Tiếng Anh')],
    ['Khác', createEmptyBucket('Khác', 'Khác')],
  ]);

  const typeMap = new Map<QuestionType, AccuracyBucket>(
    QUESTION_TYPE_META.map((item) => [
      item.type,
      createEmptyBucket(item.type, item.label),
    ])
  );

  let totalTrackedQuestions = 0;

  const topicMap = new Map<
    string,
    { subject: Subject; totalScore: number; count: number }
  >();

  for (const entry of scoreHistory) {
    if (!isClinicSessionQuizId(entry.quizId)) {
      const topicKey = entry.quizTitle.trim() || entry.quizId;
      const existingTopic = topicMap.get(topicKey) ?? {
        subject: entry.subject,
        totalScore: 0,
        count: 0,
      };
      existingTopic.totalScore += entry.scoreOutOfTen;
      existingTopic.count += 1;
      topicMap.set(topicKey, existingTopic);
    }

    if (entry.questionStats && entry.questionStats.length > 0) {
      for (const stat of entry.questionStats) {
        totalTrackedQuestions += 1;
        const subjBucket = subjectMap.get(stat.subject) ?? subjectMap.get('Khác')!;
        subjBucket.earnedPoints += stat.earnedPoints;
        subjBucket.maxPoints += stat.maxPoints;
        subjBucket.questionCount += 1;
        if (stat.isFullyCorrect) subjBucket.fullyCorrectCount += 1;

        const typeBucket = typeMap.get(stat.type);
        if (typeBucket) {
          typeBucket.earnedPoints += stat.earnedPoints;
          typeBucket.maxPoints += stat.maxPoints;
          typeBucket.questionCount += 1;
          if (stat.isFullyCorrect) typeBucket.fullyCorrectCount += 1;
        }
      }
    } else if (entry.totalCount > 0) {
      totalTrackedQuestions += entry.totalCount;
      const subjBucket = subjectMap.get(entry.subject) ?? subjectMap.get('Khác')!;
      const estimatedEarned = (entry.scoreOutOfTen / 10) * entry.totalCount;
      subjBucket.earnedPoints += estimatedEarned;
      subjBucket.maxPoints += entry.totalCount;
      subjBucket.questionCount += entry.totalCount;
      subjBucket.fullyCorrectCount += entry.correctCount;
    }
  }

  const activeMistakes = mistakes.filter((m) => m.status === 'Đang điều trị');
  const diagnosisMap = new Map<MistakeDiagnosis, number>();

  for (const m of activeMistakes) {
    const subjBucket = subjectMap.get(m.question.subject) ?? subjectMap.get('Khác')!;
    subjBucket.activeMistakeCount += 1;

    const typeBucket = typeMap.get(m.question.type);
    if (typeBucket) {
      typeBucket.activeMistakeCount += 1;
    }

    diagnosisMap.set(m.diagnosis, (diagnosisMap.get(m.diagnosis) ?? 0) + 1);
  }

  const englishBucket = finalizeBucket(subjectMap.get('Tiếng Anh')!);
  const otherBucket = finalizeBucket(subjectMap.get('Khác')!);
  const bySubject: AccuracyBucket[] = CORE_SUBJECTS.map((subj) =>
    finalizeBucket(subjectMap.get(subj)!)
  );
  if (englishBucket.questionCount > 0 || englishBucket.activeMistakeCount > 0) {
    bySubject.push(englishBucket);
  }
  if (otherBucket.questionCount > 0 || otherBucket.activeMistakeCount > 0) {
    bySubject.push(otherBucket);
  }

  const byQuestionType: AccuracyBucket[] = QUESTION_TYPE_META.map((meta) =>
    finalizeBucket(typeMap.get(meta.type)!)
  );

  const weakestTopics: TopicWeaknessSummary[] = Array.from(topicMap.entries())
    .map(([topicTitle, info]) => {
      const avg = Number((info.totalScore / info.count).toFixed(2));
      return {
        topicTitle,
        subject: info.subject,
        attemptsCount: info.count,
        averageScoreOutOfTen: avg,
        accuracyPercent: Math.round((avg / 10) * 100),
      };
    })
    .sort((a, b) => a.averageScoreOutOfTen - b.averageScoreOutOfTen)
    .slice(0, 4);

  const topDiagnoses: DiagnosisCount[] = Array.from(diagnosisMap.entries())
    .map(([diagnosis, count]) => ({ diagnosis, count }))
    .sort((a, b) => b.count - a.count);

  return {
    bySubject,
    byQuestionType,
    weakestSubject: pickWeakestBucket(bySubject),
    weakestQuestionType: pickWeakestBucket(byQuestionType),
    weakestTopics,
    topDiagnoses,
    totalTrackedQuestions,
  };
}

export interface B00SubjectScore {
  subject: 'Toán học' | 'Hóa học' | 'Sinh học';
  latestScore: number | null;
  bestScore: number | null;
}

export interface B00EstimateSummary {
  subjects: B00SubjectScore[];
  estimatedTotal: number | null;
  subjectsCovered: number;
  targetScore: number;
  gapToTarget: number | null;
}

export function computeB00Estimate(
  scoreHistory: ScoreHistoryEntry[],
  targetScore: number
): B00EstimateSummary {
  const coreSubjects: Array<'Toán học' | 'Hóa học' | 'Sinh học'> = [
    'Toán học',
    'Hóa học',
    'Sinh học',
  ];

  const subjects: B00SubjectScore[] = coreSubjects.map((subj) => {
    const entries = scoreHistory.filter(
      (e) => e.subject === subj && !isClinicSessionQuizId(e.quizId)
    );
    if (entries.length === 0) {
      return { subject: subj, latestScore: null, bestScore: null };
    }
    const sorted = [...entries].sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
    const latestScore = sorted[0].scoreOutOfTen;
    const bestScore = Math.max(...entries.map((e) => e.scoreOutOfTen));
    return {
      subject: subj,
      latestScore: Number(latestScore.toFixed(2)),
      bestScore: Number(bestScore.toFixed(2)),
    };
  });

  const covered = subjects.filter((s) => s.latestScore !== null);
  const estimatedTotal =
    covered.length > 0
      ? Number(covered.reduce((sum, s) => sum + (s.latestScore ?? 0), 0).toFixed(2))
      : null;

  const gapToTarget =
    covered.length === 3 && estimatedTotal !== null
      ? Number((targetScore - estimatedTotal).toFixed(2))
      : null;

  return {
    subjects,
    estimatedTotal,
    subjectsCovered: covered.length,
    targetScore,
    gapToTarget,
  };
}
