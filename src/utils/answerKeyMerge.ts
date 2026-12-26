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

const NON_QUESTION_PREFIX_RE =
  /(?:^|[^\p{L}\p{N}])(?:mã\s+đề|đề(?:\s+số)?|phòng(?:\s+thi)?|lớp|khối|nhóm|tổ|ca|đợt|kỳ|trang|bảng|hình|mục|chương|loại|vitamin|dãy|khu|bàn|tầng|hạng|mẫu|phiên\s+bản|tập)\s*$/iu;

const TF_WORD_TOKEN = '(?:đúng|dung|sai|true|false|[đdstf])';
const TF_SEPARATED_4_RE = new RegExp(
  `^(${TF_WORD_TOKEN})(?:\\s*[-–,/|;]\\s*|\\s+)(${TF_WORD_TOKEN})(?:\\s*[-–,/|;]\\s*|\\s+)(${TF_WORD_TOKEN})(?:\\s*[-–,/|;]\\s*|\\s+)(${TF_WORD_TOKEN})$`,
  'iu'
);
const TF_COMPACT_4_RE = /^([đdstf])([đdstf])([đdstf])([đdstf])$/iu;

const MULTI_SHORT_PAIR_RE =
  /(?<![\p{L}\p{N}])(?:(?:câu|question)\s*)?(\d{1,3})\s*[.:\-–)]\s*(-?\d+(?:[.,/]\d+)?(?:\s*%|\s+(?!câu\b)[\p{L}/°²³]+)?)(?=$|[\s,;|]+(?:(?:(?:câu|question)\s*)?\d{1,3}\s*[.:\-–)]))/giu;

/**
 * Parses standalone Vietnamese answer-key text (from .txt, .docx table, or pasted lines):
 * Supports:
 * - MCQ pairs: "1.A 2.B 3.C", "Câu 1: D", "1 - B", "1) C", "1 B"
 * - True/False sequences: "1. Đ - S - Đ - S", "Câu 1: Đúng - Sai - Đúng - Sai", "Câu 2: a-Đ b-S c-Đ d-S"
 * - Short answer values: "Câu 3: 12,5", "4. -0.25", "1. 12,5  2. -0,25"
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

    // Pattern 0: multiple short-answer pairs on one line, e.g. "1. 12,5  2. -0,25"
    const multiShortMatches = [...line.matchAll(MULTI_SHORT_PAIR_RE)];
    if (multiShortMatches.length >= 2) {
      const remainder = line
        .replace(MULTI_SHORT_PAIR_RE, '')
        .replace(/[\s,;|]+/g, '');
      if (remainder.length === 0) {
        for (const sm of multiShortMatches) {
          const num = Number(sm[1]);
          const val = sm[2].trim();
          if (!Number.isNaN(num) && num > 0 && val) {
            setSequenced(num, (effectiveNum) => ({ number: effectiveNum, correctAnswerText: val }));
          }
        }
        continue;
      }
    }

    // Pattern 0b: per-subitem True/False keys like "1a-Đ 1b-S 1c-Đ 1d-S" or "1a. Đúng, 1b. Sai"
    const subItemPairRe =
      /(?<![\p{L}\p{N}])(?:(?:câu|question)\s*)?(\d{1,3})([abcd])\s*[.:\-–)]?\s*(đúng|dung|sai|true|false|[đdstf])(?![\p{L}\p{N}])/giu;
    const subItemMatches = [...line.matchAll(subItemPairRe)];
    if (subItemMatches.length >= 2) {
      const grouped = new Map<number, Partial<Record<SubItemLabel, boolean>>>();
      for (const sm of subItemMatches) {
        const qn = Number(sm[1]);
        const lbl = sm[2].toLowerCase() as SubItemLabel;
        const boolVal = parseTrueFalseToken(sm[3]);
        if (!Number.isNaN(qn) && qn > 0 && boolVal !== null) {
          const map = grouped.get(qn) ?? {};
          map[lbl] = boolVal;
          grouped.set(qn, map);
        }
      }
      if (grouped.size > 0) {
        for (const [qn, tfMap] of grouped.entries()) {
          const existing = byNumber.get(sectionOffset + qn);
          if (existing?.trueFalseMap) {
            existing.trueFalseMap = { ...existing.trueFalseMap, ...tfMap };
          } else {
            setSequenced(qn, (effectiveNum) => ({ number: effectiveNum, trueFalseMap: tfMap }));
          }
        }
        continue;
      }
    }

    // Check True/False labeled format: "Câu 1: a-Đ b-S c-Đ d-S" or "1. a) Đúng, b) Sai..."
    const tfLineMatch = line.match(/^(?:(?:câu|question)\s*)?(\d{1,3})\s*[.:\-–)]?\s*(.+)$/iu);
    if (tfLineMatch) {
      const num = Number(tfLineMatch[1]);
      const rest = tfLineMatch[2].trim();

      // Pattern A: explicit a/b/c/d labels
      const subMatches = [
        ...rest.matchAll(
          /(?<![\p{L}\p{N}])([abcd])\s*[.):\-–]?\s*(đúng|dung|sai|true|false|[đdstf])(?![\p{L}\p{N}])/giu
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

      // Pattern B: 4-token sequence like "Đ - S - Đ - S", "Đúng - Sai - Đúng - Sai", "T - F - T - F", or "ĐSĐS"
      const compactMatch = rest.match(TF_SEPARATED_4_RE) ?? rest.match(TF_COMPACT_4_RE);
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

      // Pattern C: single short-answer number/fraction on its own line (e.g. "Câu 5: 12,5", "5. -3/4")
      const shortMatch = rest.match(
        /^(-?\d+(?:[.,/]\d+)?(?:\s*%|\s*[\p{L}/°²³]+(?:\s+\p{L}+)?)?)$/u
      );
      if (shortMatch) {
        const text = shortMatch[1].trim();
        setSequenced(num, (effectiveNum) => ({ number: effectiveNum, correctAnswerText: text }));
        continue;
      }
    }

    // 2. Inline multi-pair MCQ keys on one line: "1.A 2.B 3.C 4.D", "1. C | 2. D | 3. B", "1.(B)", or "1 B"
    const mcqMatches = [
      ...line.matchAll(
        /(?<![\p{L}\p{N}])((?:câu|question)\s*)?(\d{1,3})\s*[.:\-–)\t ]*\s*(?:\(([ABCD])\)|([ABCD]))(?![\p{L}\p{N}])/giu
      ),
    ];
    for (const m of mcqMatches) {
      const hasCauPrefix = Boolean(m[1]);
      if (!hasCauPrefix) {
        const prefix = line.slice(0, m.index ?? 0);
        if (NON_QUESTION_PREFIX_RE.test(prefix)) {
          continue;
        }
      }
      const num = Number(m[2]);
      const opt = (m[3] ?? m[4]).toUpperCase() as OptionLabel;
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
