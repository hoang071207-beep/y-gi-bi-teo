import type { OptionLabel, QuizQuestion, SubItemLabel } from '../types/study';

export interface AnswerKeyEntry {
  number: number;
  correctOption?: OptionLabel;
  trueFalseMap?: Partial<Record<SubItemLabel, boolean>>;
  correctAnswerText?: string;
  explanation?: string;
}

export function isQuestionMissingAnswer(q: QuizQuestion): boolean {
  if (q.answerMissing) return true;
  if (q.type === 'mcq') {
    return !q.correctOption || !['A', 'B', 'C', 'D'].includes(q.correctOption);
  }
  if (q.type === 'short_answer') {
    const ans = (q.correctAnswerText ?? '').trim();
    return !ans || ans.toLowerCase() === 'chưa cập nhật';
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
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ⒶⒷⒸⒹ]/gu, (ch) => ({ 'Ⓐ': 'A', 'Ⓑ': 'B', 'Ⓒ': 'C', 'Ⓓ': 'D' }[ch] ?? ch))
    .replace(/([ABCD])[\u20DD\u20DE\u20DF]/gu, '$1');
  let sectionOffset = 0;
  let prevRawNum = 0;
  let maxAssigned = 0;

  const setSequenced = (rawNum: number, entryBuilder: (effectiveNum: number) => AnswerKeyEntry) => {
    if (prevRawNum > 0 && rawNum <= prevRawNum && byNumber.has(sectionOffset + rawNum)) {
      sectionOffset = maxAssigned;
    }
    prevRawNum = rawNum;
    const effectiveNum = sectionOffset + rawNum;
    if (effectiveNum > maxAssigned) maxAssigned = effectiveNum;
    byNumber.set(effectiveNum, entryBuilder(effectiveNum));
  };

  // 1. Line-by-line structured patterns (True/False or single-question lines)
  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^(?:#+\s*)?(?:phần|part)\s+(?:[ivxlcdm]+|\d+)\b/i.test(line)) {
      if (maxAssigned > 0) {
        sectionOffset = maxAssigned;
        prevRawNum = 0;
      }
      continue;
    }

    // Check True/False labeled format: "Câu 1: a-Đ b-S c-Đ d-S" or "1. a) Đúng, b) Sai..."
    const tfLineMatch = line.match(/^(?:câu\s*)?(\d{1,3})\s*[.:\-–)]?\s*(.+)$/iu);
    if (tfLineMatch) {
      const num = Number(tfLineMatch[1]);
      const rest = tfLineMatch[2].trim();

      // Pattern A: explicit a/b/c/d labels
      const subMatches = [
        ...rest.matchAll(
          /(?<![\p{L}\p{N}])([abcd])\s*[.):\-–]?\s*(đúng|dung|sai|true|false|[đdsf])(?![\p{L}\p{N}])/giu
        ),
      ];
      if (subMatches.length >= 2) {
        const tfMap: Partial<Record<SubItemLabel, boolean>> = {};
        for (const sm of subMatches) {
          const lbl = sm[1].toLowerCase() as SubItemLabel;
          const boolVal = parseTrueFalseToken(sm[2]);
          if (boolVal !== null) tfMap[lbl] = boolVal;
        }
        if (Object.keys(tfMap).length >= 2) {
          setSequenced(num, (effectiveNum) => ({ number: effectiveNum, trueFalseMap: tfMap }));
          continue;
        }
      }

      // Pattern B: compact 4-token sequence like "Đ - S - Đ - S" or "ĐSĐS"
      const compactMatch = rest.match(
        /^([đdsf])\s*[-–,/| ]*\s*([đdsf])\s*[-–,/| ]*\s*([đdsf])\s*[-–,/| ]*\s*([đdsf])$/iu
      );
      if (compactMatch) {
        const labels: SubItemLabel[] = ['a', 'b', 'c', 'd'];
        const tfMap: Partial<Record<SubItemLabel, boolean>> = {};
        labels.forEach((lbl, idx) => {
          const boolVal = parseTrueFalseToken(compactMatch[idx + 1]);
          if (boolVal !== null) tfMap[lbl] = boolVal;
        });
        if (Object.keys(tfMap).length === 4) {
          setSequenced(num, (effectiveNum) => ({ number: effectiveNum, trueFalseMap: tfMap }));
          continue;
        }
      }

      // Pattern C: single short-answer number on its own line (e.g. "Câu 5: 12,5" or "5. -3.25")
      const shortMatch = rest.match(
        /^(-?\d+(?:[.,]\d+)?(?:\s*%|\s*[\p{L}/°²³]+(?:\s+\p{L}+)?)?)$/u
      );
      if (shortMatch) {
        const text = shortMatch[1].trim();
        setSequenced(num, (effectiveNum) => ({ number: effectiveNum, correctAnswerText: text }));
        continue;
      }
    }

    // 2. Inline multi-pair MCQ keys on one line: "1.A 2.B 3.C 4.D", "1.(B)" or "1:A, 2:C"
    const mcqMatches = [
      ...line.matchAll(
        /(?<![\p{L}\p{N}])(?:câu\s*)?(\d{1,3})\s*[.:\-–)\t ]*\s*(?:\(([ABCD])\)|([ABCD]))(?![\p{L}\p{N}])/giu
      ),
    ];
    for (const m of mcqMatches) {
      const num = Number(m[1]);
      const opt = (m[2] ?? m[3]).toUpperCase() as OptionLabel;
      if (!Number.isNaN(num) && num > 0) {
        setSequenced(num, (effectiveNum) => ({ number: effectiveNum, correctOption: opt }));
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
        answerMissing: false,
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
        answerMissing: false,
        explanation: entry.explanation?.trim() || q.explanation,
      };
    }

    if (q.type === 'short_answer' && entry.correctAnswerText) {
      matchedCount += 1;
      return {
        ...q,
        correctAnswerText: entry.correctAnswerText,
        answerMissing: false,
        explanation: entry.explanation?.trim() || q.explanation,
      };
    }

    return q;
  });

  return { questions: updated, matchedCount };
}
