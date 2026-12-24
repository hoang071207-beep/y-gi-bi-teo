import type { OptionLabel, QuizQuestion, SubItemLabel } from '../types/study';

export interface AnswerKeyEntry {
  number: number;
  correctOption?: OptionLabel;
  trueFalseMap?: Partial<Record<SubItemLabel, boolean>>;
  correctAnswerText?: string;
  explanation?: string;
}

export function isQuestionMissingAnswer(q: QuizQuestion): boolean {
  if (q.type === 'mcq') {
    return !q.correctOption || !['A', 'B', 'C', 'D'].includes(q.correctOption);
  }
  if (q.type === 'short_answer') {
    return !q.correctAnswerText || !q.correctAnswerText.trim();
  }
  if (q.type === 'true_false') {
    return !q.subItems || q.subItems.length === 0;
  }
  return false;
}

export function countMissingAnswers(questions: QuizQuestion[]): number {
  return questions.filter(isQuestionMissingAnswer).length;
}

function parseTrueFalseToken(val: string): boolean | null {
  const norm = val.trim().toLowerCase();
  if (['đ', 'd', 'đúng', 'dung', 'true', 't'].includes(norm)) return true;
  if (['s', 'sai', 'false', 'f'].includes(norm)) return false;
  return null;
}

/**
 * Parses standalone Vietnamese answer-key text (from .txt, .docx table, or pasted lines):
 * Supports:
 * - MCQ pairs: "1.A 2.B 3.C", "Câu 1: D", "1 - B", "1) C"
 * - True/False sequences: "1. Đ - S - Đ - S", "Câu 2: a-Đ b-S c-Đ d-S"
 * - Short answer values: "Câu 3: 12,5", "4. -0.25"
 */
export function parseAnswerKeyText(raw: string): AnswerKeyEntry[] {
  const byNumber = new Map<number, AnswerKeyEntry>();
  const cleaned = raw.replace(/\r\n/g, '\n');

  // 1. Line-by-line structured patterns (True/False or single-question lines)
  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    // Check True/False labeled format: "Câu 1: a-Đ b-S c-Đ d-S" or "1. a) Đúng, b) Sai..."
    const tfLineMatch = line.match(/^(?:câu\s*)?(\d{1,3})\s*[.:\-)]?\s*(.+)$/i);
    if (tfLineMatch) {
      const num = Number(tfLineMatch[1]);
      const rest = tfLineMatch[2].trim();

      // Pattern A: explicit a/b/c/d labels
      const subMatches = [
        ...rest.matchAll(/\b([abcd])\s*[.):\-–]?\s*(đúng|dung|sai|true|false|[đdsf])\b/gi),
      ];
      if (subMatches.length >= 2) {
        const tfMap: Partial<Record<SubItemLabel, boolean>> = {};
        for (const sm of subMatches) {
          const lbl = sm[1].toLowerCase() as SubItemLabel;
          const boolVal = parseTrueFalseToken(sm[2]);
          if (boolVal !== null) tfMap[lbl] = boolVal;
        }
        if (Object.keys(tfMap).length >= 2) {
          byNumber.set(num, { number: num, trueFalseMap: tfMap });
          continue;
        }
      }

      // Pattern B: compact 4-token sequence like "Đ - S - Đ - S" or "ĐSĐS"
      const compactMatch = rest.match(
        /^([đdsf])\s*[-,/| ]*\s*([đdsf])\s*[-,/| ]*\s*([đdsf])\s*[-,/| ]*\s*([đdsf])$/i
      );
      if (compactMatch) {
        const labels: SubItemLabel[] = ['a', 'b', 'c', 'd'];
        const tfMap: Partial<Record<SubItemLabel, boolean>> = {};
        labels.forEach((lbl, idx) => {
          const boolVal = parseTrueFalseToken(compactMatch[idx + 1]);
          if (boolVal !== null) tfMap[lbl] = boolVal;
        });
        if (Object.keys(tfMap).length === 4) {
          byNumber.set(num, { number: num, trueFalseMap: tfMap });
          continue;
        }
      }

      // Pattern C: single short-answer number on its own line (e.g. "Câu 5: 12,5" or "5. -3.25")
      const shortMatch = rest.match(/^(-?\d+(?:[.,]\d+)?(?:\s*%|\s*[a-zA-Z/°]+)?)$/);
      if (shortMatch) {
        byNumber.set(num, { number: num, correctAnswerText: shortMatch[1].trim() });
        continue;
      }
    }

    // 2. Inline multi-pair MCQ keys on one line: "1.A 2.B 3.C 4.D" or "1:A, 2:C" or "Câu 1: B"
    const mcqMatches = [
      ...line.matchAll(/(?:câu\s*)?(\d{1,3})\s*[.:\-)\t ]+\s*([ABCD])\b/gi),
    ];
    for (const m of mcqMatches) {
      const num = Number(m[1]);
      const opt = m[2].toUpperCase() as OptionLabel;
      if (!Number.isNaN(num) && num > 0 && !byNumber.has(num)) {
        byNumber.set(num, { number: num, correctOption: opt });
      }
    }
  }

  return [...byNumber.values()].sort((a, b) => a.number - b.number);
}

export function mergeAnswerKeyIntoQuestions(
  questions: QuizQuestion[],
  entries: AnswerKeyEntry[]
): { questions: QuizQuestion[]; matchedCount: number } {
  if (entries.length === 0 || questions.length === 0) {
    return { questions, matchedCount: 0 };
  }

  const byNumber = new Map<number, AnswerKeyEntry>();
  for (const entry of entries) {
    if (entry.number >= 1) byNumber.set(entry.number, entry);
  }

  let matchedCount = 0;
  const updated = questions.map((q, idx) => {
    const entry = byNumber.get(idx + 1);
    if (!entry) return q;

    if (q.type === 'mcq' && entry.correctOption) {
      matchedCount += 1;
      return {
        ...q,
        correctOption: entry.correctOption,
        explanation: entry.explanation?.trim() || q.explanation,
      };
    }

    if (q.type === 'true_false' && entry.trueFalseMap && q.subItems?.length) {
      const nextSubs = q.subItems.map((s) => {
        const val = entry.trueFalseMap?.[s.label];
        return typeof val === 'boolean' ? { ...s, isTrue: val } : s;
      });
      matchedCount += 1;
      return {
        ...q,
        subItems: nextSubs,
        explanation: entry.explanation?.trim() || q.explanation,
      };
    }

    if (q.type === 'short_answer' && entry.correctAnswerText) {
      matchedCount += 1;
      return {
        ...q,
        correctAnswerText: entry.correctAnswerText,
        explanation: entry.explanation?.trim() || q.explanation,
      };
    }

    return q;
  });

  return { questions: updated, matchedCount };
}
