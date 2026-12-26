import type {
  McqOption,
  OptionLabel,
  QuestionType,
  QuizQuestion,
  Subject,
  SubItemLabel,
  TrueFalseSubItem,
} from '../types/study';
import { parseLatexExTestSource } from './latexParser';

export interface ParseQuizResult {
  title: string;
  subject: Subject;
  questions: QuizQuestion[];
  warnings: string[];
  formatDetected: 'json' | 'csv' | 'text';
}

const OPTION_LABELS: OptionLabel[] = ['A', 'B', 'C', 'D'];
const SUB_LABELS: SubItemLabel[] = ['a', 'b', 'c', 'd'];

const CIRCLED_LETTER_MAP: Record<string, string> = {
  'Ⓐ': 'A',
  'Ⓑ': 'B',
  'Ⓒ': 'C',
  'Ⓓ': 'D',
  'ⓐ': 'a',
  'ⓑ': 'b',
  'ⓒ': 'c',
  'ⓓ': 'd',
};

function normalizeCircledChars(input: string): string {
  return input
    .replace(/[ⒶⒷⒸⒹⓐⓑⓒⓓ]/gu, (ch) => CIRCLED_LETTER_MAP[ch] ?? ch)
    .replace(/([ABCDabcd])[\u20DD\u20DE\u20DF]/gu, '$1');
}

export function detectSubjectFromText(text: string): Subject {
  const lower = text.toLowerCase();
  const bioKeywords = [
    'adn',
    'arn',
    'arn pol',
    'ribosome',
    'gen',
    'nhiễm sắc thể',
    'nst',
    'alen',
    'kiểu hình',
    'nguyên phân',
    'giảm phân',
    'quần thể',
    'sinh thái',
    'tiến hóa',
    'đột biến',
    'phiên mã',
    'dịch mã',
    'hô hấp',
    'quang hợp',
  ];
  const chemKeywords = [
    'este',
    'ester',
    'lipit',
    'lipid',
    'amino acid',
    'amino axit',
    'peptit',
    'peptide',
    'polime',
    'polymer',
    'kim loại',
    'mol',
    'phương trình hóa học',
    'naoh',
    'hcl',
    'h2so4',
    'glucozơ',
    'glucose',
    'ancol',
    'axit cacboxylic',
    'oxi hóa',
  ];
  const mathKeywords = [
    'hàm số',
    'đạo hàm',
    'tích phân',
    'nguyên hàm',
    'logarit',
    'phương trình',
    'bất phương trình',
    'hình chóp',
    'khối lăng trụ',
    'tọa độ',
    'vectơ',
    'xác suất',
    'cực trị',
    'tiệm cận',
  ];
  const englishKeywords = [
    'tiếng anh',
    'mark the letter',
    'answer sheet',
    'read the following passage',
    'read the passage',
    'read the following flyer',
    'read the following leaflet',
    'read the following advertisement',
    'read the following announcement',
    'closest in meaning',
    'opposite in meaning',
    'best summarises',
    'best summarizes',
    'best paraphrases',
    'best title',
    'according to paragraph',
    'inferred from the passage',
    'numbered blanks',
    'coherent exchange',
    'best arrangement of utterances',
  ];

  const countHits = (words: string[]) =>
    words.reduce((sum, kw) => {
      if (kw.length <= 4 && /^[a-z0-9]+$/i.test(kw)) {
        const re = new RegExp(`(^|[^a-zà-ỹ0-9])${kw}(?=$|[^a-zà-ỹ0-9])`, 'i');
        return re.test(lower) ? sum + 1 : sum;
      }
      return lower.includes(kw) ? sum + 1 : sum;
    }, 0);

  const bio = countHits(bioKeywords);
  const chem = countHits(chemKeywords);
  const math = countHits(mathKeywords);
  const eng = countHits(englishKeywords);

  const max = Math.max(bio, chem, math, eng);
  if (max === 0) return 'Khác';
  if (eng === max) return 'Tiếng Anh';
  if (bio === max) return 'Sinh học';
  if (chem === max) return 'Hóa học';
  return 'Toán học';
}

function normalizeSubject(raw?: string, fallbackText = ''): Subject {
  if (!raw) return detectSubjectFromText(fallbackText);
  const lower = raw.trim().toLowerCase();
  if (lower.includes('sinh')) return 'Sinh học';
  if (lower.includes('hóa') || lower.includes('hoa')) return 'Hóa học';
  if (lower.includes('toán') || lower.includes('toan')) return 'Toán học';
  if (lower.includes('anh') || lower.includes('english')) return 'Tiếng Anh';
  if (lower === 'khác' || lower === 'other') return 'Khác';
  return detectSubjectFromText(fallbackText);
}

function makeId(index: number): string {
  return `q-${Date.now()}-${index + 1}-${Math.random().toString(36).slice(2, 6)}`;
}

function parseJsonBool(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') {
    const norm = val.trim().toLowerCase();
    if (['true', '1', 'đ', 'd', 'đúng', 'dung', 't', 'yes'].includes(norm)) return true;
    if (['false', '0', 's', 'sai', 'f', 'no'].includes(norm)) return false;
  }
  return undefined;
}

function tryParseJsonQuiz(rawText: string, defaultTitle: string): ParseQuizResult | null {
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const rawList: unknown[] = Array.isArray(parsed)
      ? parsed
      : typeof parsed === 'object' &&
          parsed !== null &&
          'questions' in parsed &&
          Array.isArray((parsed as { questions: unknown[] }).questions)
        ? (parsed as { questions: unknown[] }).questions
        : [];

    if (rawList.length === 0) return null;

    const objTitle =
      !Array.isArray(parsed) &&
      typeof parsed === 'object' &&
      parsed !== null &&
      'title' in parsed &&
      typeof (parsed as { title?: unknown }).title === 'string'
        ? (parsed as { title: string }).title
        : defaultTitle;

    const objSubject =
      !Array.isArray(parsed) &&
      typeof parsed === 'object' &&
      parsed !== null &&
      'subject' in parsed &&
      typeof (parsed as { subject?: unknown }).subject === 'string'
        ? (parsed as { subject: string }).subject
        : undefined;

    const questions: QuizQuestion[] = [];
    const warnings: string[] = [];

    rawList.forEach((item, idx) => {
      if (typeof item !== 'object' || item === null) return;
      const rec = item as Record<string, unknown>;
      const prompt = String(rec.prompt ?? rec.question ?? rec.text ?? '').trim();
      if (!prompt) return;

      const explanation = rec.explanation ? String(rec.explanation).trim() : undefined;
      const passage = typeof rec.passage === 'string' && rec.passage.trim() ? rec.passage.trim() : undefined;
      const passageTitle =
        typeof rec.passageTitle === 'string' && rec.passageTitle.trim()
          ? rec.passageTitle.trim()
          : undefined;
      const subject = normalizeSubject(
        typeof rec.subject === 'string' ? rec.subject : objSubject,
        [passageTitle, passage, prompt].filter(Boolean).join(' ')
      );

      if (Array.isArray(rec.subItems) && rec.subItems.length > 0) {
        let missingSubBool = false;
        const subItems: TrueFalseSubItem[] = rec.subItems
          .slice(0, 4)
          .map((sub, sIdx) => {
            const sObj = (typeof sub === 'object' && sub !== null ? sub : {}) as Record<string, unknown>;
            const parsedBool = parseJsonBool(sObj.isTrue);
            if (parsedBool === undefined) missingSubBool = true;
            return {
              label: SUB_LABELS[sIdx] ?? 'a',
              text: String(sObj.text ?? '').trim(),
              isTrue: parsedBool ?? false,
            };
          });
        if (missingSubBool) {
          warnings.push(`Câu ${idx + 1} (Đúng/Sai) trong JSON có ý chưa rõ Đúng/Sai.`);
        }
        questions.push({
          id: makeId(idx),
          type: 'true_false',
          prompt,
          subItems,
          answerMissing: missingSubBool || undefined,
          explanation,
          subject,
        });
        return;
      }

      if (Array.isArray(rec.options) && rec.options.length >= 2) {
        const options: McqOption[] = rec.options.slice(0, 4).map((opt, oIdx) => {
          if (typeof opt === 'string') {
            return { label: OPTION_LABELS[oIdx], text: opt.trim() };
          }
          const oObj = opt as Record<string, unknown>;
          return {
            label: OPTION_LABELS[oIdx],
            text: String(oObj.text ?? '').trim(),
          };
        });

        const rawAns = String(rec.correctOption ?? rec.answer ?? '')
          .trim()
          .toUpperCase();
        const hasValidMcqAns = OPTION_LABELS.includes(rawAns as OptionLabel);
        const correctOption = hasValidMcqAns ? (rawAns as OptionLabel) : undefined;
        if (!hasValidMcqAns) {
          warnings.push(`Câu ${idx + 1} trong JSON chưa có đáp án đúng.`);
        }

        questions.push({
          id: makeId(idx),
          type: 'mcq',
          prompt,
          passage,
          passageTitle,
          options,
          correctOption,
          answerMissing: !hasValidMcqAns || undefined,
          explanation,
          subject,
        });
        return;
      }

      const answerText = String(rec.correctAnswerText ?? rec.answer ?? '').trim();
      questions.push({
        id: makeId(idx),
        type: 'short_answer',
        prompt,
        correctAnswerText: answerText,
        answerMissing: !answerText || undefined,
        explanation,
        subject,
      });
      if (!answerText) {
        warnings.push(`Câu ${idx + 1} (Trả lời ngắn) trong JSON chưa có đáp số.`);
      }
    });

    if (questions.length === 0) return null;

    return {
      title: objTitle,
      subject: normalizeSubject(objSubject, questions.map((q) => q.prompt).join(' ')),
      questions,
      warnings,
      formatDetected: 'json',
    };
  } catch {
    return null;
  }
}

function parseDelimitedLine(line: string, delimiter: ',' | '\t' | ';'): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"'));
  }
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function detectDelimiter(headerLine: string): ',' | '\t' | ';' {
  const tabCols = headerLine.split('\t').length;
  if (tabCols >= 4) return '\t';
  const semiCols = parseDelimitedLine(headerLine, ';').length;
  const commaCols = parseDelimitedLine(headerLine, ',').length;
  if (semiCols >= 4 && semiCols > commaCols) return ';';
  return ',';
}

function tryParseCsvQuiz(rawText: string, defaultTitle: string): ParseQuizResult | null {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const delimiter = detectDelimiter(lines[0]);
  const firstCells = parseDelimitedLine(lines[0], delimiter).map((c) => c.toLowerCase());
  const looksLikeCsvHeader =
    firstCells.length >= 4 &&
    (firstCells.some((h) => h.includes('câu') || h.includes('question') || h.includes('prompt')) ||
      firstCells.some((h) => h === 'a' || h.includes('đáp án') || h.includes('answer')));

  if (!looksLikeCsvHeader) return null;

  const questions: QuizQuestion[] = [];
  const warnings: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = parseDelimitedLine(lines[i], delimiter);
    if (cells.length < 3) continue;

    // Support either: prompt,A,B,C,D,answer,explanation OR type,prompt,A,B,C,D,answer,explanation
    const firstLower = cells[0].toLowerCase();
    const hasTypeCol =
      firstLower === 'mcq' || firstLower === 'true_false' || firstLower === 'short_answer';
    const offset = hasTypeCol ? 1 : 0;
    const prompt = cells[offset]?.trim() ?? '';
    if (!prompt) continue;

    const optA = cells[offset + 1]?.trim() ?? '';
    const optB = cells[offset + 2]?.trim() ?? '';
    const optC = cells[offset + 3]?.trim() ?? '';
    const optD = cells[offset + 4]?.trim() ?? '';
    const ans = (cells[offset + 5] ?? '').trim();
    const explanation = cells[offset + 6]?.trim() || undefined;

    if (hasTypeCol && firstLower === 'short_answer') {
      questions.push({
        id: makeId(i),
        type: 'short_answer',
        prompt,
        correctAnswerText: ans,
        answerMissing: !ans || undefined,
        explanation,
        subject: detectSubjectFromText(prompt),
      });
    } else if (hasTypeCol && firstLower === 'true_false' && optA && optB) {
      const subTexts = [optA, optB, optC, optD].filter(Boolean);
      const tfSeq = parseTrueFalseSequence(ans);
      const subItems: TrueFalseSubItem[] = subTexts.map((txt, sIdx) => ({
        label: SUB_LABELS[sIdx] ?? 'a',
        text: txt,
        isTrue: tfSeq && tfSeq[sIdx] !== undefined ? tfSeq[sIdx] : true,
      }));
      if (!tfSeq) {
        warnings.push(`Dòng ${i + 1} (Đúng/Sai): chưa đọc được chuỗi Đ/S từ "${ans}".`);
      }
      questions.push({
        id: makeId(i),
        type: 'true_false',
        prompt,
        subItems,
        answerMissing: !tfSeq || undefined,
        explanation,
        subject: detectSubjectFromText(prompt),
      });
    } else if (optA && optB) {
      const options: McqOption[] = [
        { label: 'A', text: optA },
        { label: 'B', text: optB },
      ];
      if (optC) options.push({ label: 'C', text: optC });
      if (optD) options.push({ label: 'D', text: optD });
      const upperAns = ans.toUpperCase() as OptionLabel;
      const hasValid = OPTION_LABELS.includes(upperAns);
      const correctOption = hasValid ? upperAns : undefined;
      if (!hasValid) {
        warnings.push(`Dòng ${i + 1}: không nhận diện được đáp án "${ans}".`);
      }
      questions.push({
        id: makeId(i),
        type: 'mcq',
        prompt,
        options,
        correctOption,
        answerMissing: !hasValid || undefined,
        explanation,
        subject: detectSubjectFromText(prompt),
      });
    }
  }

  if (questions.length === 0) return null;

  return {
    title: defaultTitle,
    subject: detectSubjectFromText(questions.map((q) => q.prompt).join(' ')),
    questions,
    warnings,
    formatDetected: 'csv',
  };
}

interface KeyEntry {
  mcq?: OptionLabel;
  tf?: boolean[];
  short?: string;
  explanation?: string;
}

function parseTrueFalseSequence(raw: string): boolean[] | null {
  const cleaned = raw
    .trim()
    .replace(/(?<![\p{L}\p{N}])([abcd])\s*[\).:\-]\s*/giu, '')
    .replace(/đúng/gi, 'Đ')
    .replace(/sai/gi, 'S')
    .replace(/true/gi, 'Đ')
    .replace(/false/gi, 'S')
    .toUpperCase();

  // Only accept strings made purely of T/F tokens separated by - , / | – or whitespace
  if (!/^[ĐDTSF]+(?:[\s\-,/|–.;]+[ĐDTSF]+)*[\s.;]*$/.test(cleaned)) return null;
  const tokens = cleaned.match(/[ĐDTSF]/g);
  if (!tokens || tokens.length < 2) return null;
  return tokens.slice(0, 4).map((t) => t === 'Đ' || t === 'D' || t === 'T');
}

interface ExtractedBottomKeys {
  bySection: Map<string, KeyEntry>;
  flat: Map<number, KeyEntry>;
  sectionCount: number;
}

function extractBottomAnswerKey(answerSection: string): ExtractedBottomKeys {
  const bySection = new Map<string, KeyEntry>();
  const flat = new Map<number, KeyEntry>();
  if (!answerSection.trim()) {
    return { bySection, flat, sectionCount: 0 };
  }

  let keySection = 1;
  let prevNum = 0;

  const recordKey = (qNum: number, entry: KeyEntry) => {
    if (prevNum > 0 && qNum <= prevNum) {
      keySection += 1;
    }
    prevNum = qNum;
    bySection.set(`${keySection}:${qNum}`, entry);
    if (!flat.has(qNum)) flat.set(qNum, entry);
  };

  // Match Markdown tables like | 1 | A | or | Câu 1 | Đ-S-Đ-S |
  const tableRowRegex = /\|\s*(?:Câu\s*)?(\d+)\s*\|\s*([^|\n]+)\|/gi;
  let tableMatch: RegExpExecArray | null;
  while ((tableMatch = tableRowRegex.exec(answerSection)) !== null) {
    const qNum = Number(tableMatch[1]);
    const val = normalizeCircledChars(tableMatch[2].trim()).replace(/^\(([ABCD])\)$/i, '$1');
    if (/^[ABCD]$/i.test(val)) {
      recordKey(qNum, { mcq: val.toUpperCase() as OptionLabel });
    } else {
      const tf = parseTrueFalseSequence(val);
      if (tf) recordKey(qNum, { tf });
      else if (val) recordKey(qNum, { short: val });
    }
  }

  // Match pairs like: "1.A", "1A", "1-A", "1: A", "Câu 1: A", "Câu 2: Đ-S-Đ-S", "Câu 3: 24,5"
  const lines = answerSection.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (
      /^(?:#+\s*)?(?:phần|part|bài\s+tập(?:\s+trắc\s+nghiệm)?)\s+(?:[ivxlcdm]+|\d+)\b/i.test(
        trimmed
      ) ||
      /^BẢNG\s+ĐÁP\s+ÁN\b/i.test(trimmed)
    ) {
      if (prevNum > 0) {
        keySection += 1;
        prevNum = 0;
      }
      continue;
    }

    // Per-subitem True/False line: "1a-Đ 1b-S 1c-Đ 1d-S" or "1a. Đúng, 1b. Sai"
    const subItemPairRe =
      /(?<![\p{L}\p{N}])(?:(?:Câu|Question)\s*)?(\d{1,3})([abcd])\s*[.:\-–)]?\s*(đúng|dung|sai|true|false|[đdstf])(?![\p{L}\p{N}])/giu;
    const subItemMatches = [...trimmed.matchAll(subItemPairRe)];
    if (subItemMatches.length >= 2) {
      const grouped = new Map<number, Array<boolean | undefined>>();
      const subOrder: Record<string, number> = { a: 0, b: 1, c: 2, d: 3 };
      for (const sm of subItemMatches) {
        const qNum = Number(sm[1]);
        const idx = subOrder[sm[2].toLowerCase()];
        const tok = sm[3].toLowerCase();
        const val = ['đ', 'd', 'đúng', 'dung', 't', 'true'].includes(tok);
        const arr = grouped.get(qNum) ?? [undefined, undefined, undefined, undefined];
        arr[idx] = val;
        grouped.set(qNum, arr);
      }
      for (const [qNum, arr] of grouped.entries()) {
        const existingKey = `${keySection}:${qNum}`;
        const prevEntry = bySection.get(existingKey);
        const merged = [0, 1, 2, 3].map(
          (i) => arr[i] ?? prevEntry?.tf?.[i] ?? false
        );
        if (prevEntry) {
          prevEntry.tf = merged;
        } else {
          recordKey(qNum, { tf: merged });
        }
      }
      continue;
    }

    // Single-line multi-pair short answers e.g. "1. 12,5  2. -3/4"
    const multiShortRe =
      /(?<![\p{L}\p{N}])(?:(?:Câu|Question)\s*)?(\d{1,3})\s*[\.:\-\)]\s*(-?\d+(?:[.,/]\d+)?(?:\s*%|\s+(?!câu\b)[\p{L}/°²³]+)?)(?=$|[\s,;|]+(?:(?:(?:Câu|Question)\s*)?\d{1,3}\s*[\.:\-\)]))/giu;
    const multiShortMatches = [...trimmed.matchAll(multiShortRe)];
    if (multiShortMatches.length >= 2) {
      const rem = trimmed.replace(multiShortRe, '').replace(/[\s,;|]+/g, '');
      if (rem.length === 0) {
        for (const sm of multiShortMatches) {
          recordKey(Number(sm[1]), { short: sm[2].trim() });
        }
        continue;
      }
    }

    // Single-line multi-pair MCQ key e.g. "1.A 2.C 3.B 4.D", "1. C | 2. D | 3. B", or "1A 2B 3C 4D"
    const normalizedTrimmed = normalizeCircledChars(trimmed);
    const nonQuestionPrefixRe =
      /(?:^|[^\p{L}\p{N}])(?:mã\s+đề|đề(?:\s+số)?|phòng(?:\s+thi)?|lớp|khối|nhóm|tổ|ca|đợt|kỳ|trang|bảng|hình|mục|chương|loại|vitamin)\s*$/iu;
    const multiMcqMatches = [
      ...normalizedTrimmed.matchAll(
        /(?:^|[\s,;|])((?:Câu|Question)\s*)?(\d{1,3})\s*[\.:\-\)]?\s*(?:\(([ABCD])\)|([ABCD]))(?=$|[\s,;|])/gi
      ),
    ].filter((m) => m[1] || !nonQuestionPrefixRe.test(normalizedTrimmed.slice(0, m.index ?? 0)));
    if (multiMcqMatches.length >= 2) {
      for (const m of multiMcqMatches) {
        const qNum = Number(m[2]);
        recordKey(qNum, { mcq: (m[3] ?? m[4]).toUpperCase() as OptionLabel });
      }
      continue;
    }

    // Single question per line e.g. "Câu 5: Đ-S-Đ-S (Giải thích...)", "5. a) Đ, b) S", or vertical "1 B"
    const lineMatch = trimmed.match(/^(?:Câu|Bài|Question)?\s*(\d{1,3})\s*[\.:\-\)]\s*(.+)$/i);
    if (lineMatch) {
      const qNum = Number(lineMatch[1]);
      const rest = lineMatch[2].trim();
      const [ansPart, ...explParts] = rest.split(/(?:Giải thích|Lời giải|HD)\s*[:\-]/i);
      const cleanAns = normalizeCircledChars(ansPart.trim()).replace(/^\(([ABCD])\)$/i, '$1');
      const expl = explParts.join(' ').trim() || undefined;

      const tf = parseTrueFalseSequence(cleanAns);
      if (tf && tf.length >= 2) {
        recordKey(qNum, { tf, explanation: expl });
      } else {
        if (/^[ABCD](?![\p{L}\p{N}])(?!\s*\))/iu.test(cleanAns)) {
          recordKey(qNum, { mcq: cleanAns[0].toUpperCase() as OptionLabel, explanation: expl });
        } else if (cleanAns) {
          recordKey(qNum, { short: cleanAns, explanation: expl });
        }
      }
      continue;
    }

    // Vertical space/tab-separated bottom keys e.g. "1 B", "2\tC", "Câu 3 Đ-S-Đ-S", "4 12,5"
    const wsLineMatch = trimmed.match(/^(?:(Câu|Bài|Question)\s+)?(\d{1,3})[ \t]+(.+)$/i);
    if (wsLineMatch) {
      const qNum = Number(wsLineMatch[2]);
      const cleanAns = normalizeCircledChars(wsLineMatch[3].trim()).replace(/^\(([ABCD])\)$/i, '$1');
      if (/^[ABCD]$/i.test(cleanAns)) {
        recordKey(qNum, { mcq: cleanAns.toUpperCase() as OptionLabel });
      } else {
        const tf = parseTrueFalseSequence(cleanAns);
        if (tf && tf.length >= 2) {
          recordKey(qNum, { tf });
        } else if (/^-?\d+(?:[.,/]\d+)?(?:\s*%|\s*[\p{L}/°²³]+)?$/u.test(cleanAns)) {
          recordKey(qNum, { short: cleanAns });
        }
      }
    }
  }

  return { bySection, flat, sectionCount: bySection.size > 0 ? keySection : 0 };
}

const SECTION_DIVIDER_RE =
  /^(?:bài\s+tập\s+trắc\s+nghiệm\s+\d+|(?:phần|chương|mục)\s+(?:[ivxlcdm]+|\d+)\s*(?:[:.\-–(]|$)|đề\s+(?:số\s*)?\d+\b|tổng\s+hợp\s+\d+\s+câu\b)/i;

const EXAM_NOISE_LINE_RE =
  /^(?:[-=─━\s]*(?:THE\s+END|HẾT)[-–=─━\s]*|[-•*]?\s*Thí\s+sinh\s+không\s+được\s+sử\s+dụng\s+tài\s+liệu[;.]?|[-•*]?\s*Giám\s+thị\s+không\s+giải\s+thích\s+gì\s+thêm\.?|[-•*]?\s*Biên\s+tập\s*:[^\n]{0,80}|[A-Z0-9._\s-]{2,40}©\s*\d{4}|(?:[A-Z0-9._-]+\s*©\s*\d{4}\s*)?Trang\s+\d+\s*\/\s*\d+(?:\s*[-–]\s*Mã\s+đề(?:\s+thi)?\s*\w+)?|Mã\s+đề(?:\s+thi)?\s*[:\-]?\s*\d{2,6})$/i;

function normalizeAzotaAndControlTags(input: string): string {
  return input
    .replace(/\[br\]/gi, '\n')
    .replace(/<\/?g>/gi, '\n')
    .replace(/<[#\$]>/g, '\n');
}

function extractExamCodeFromHeader(text: string): string | null {
  const m = text.slice(0, 1200).match(/Mã\s+đề(?:\s+thi)?\s*[:\-]?\s*([A-Z0-9]{2,8})\b/i);
  return m ? m[1].toUpperCase() : null;
}

function filterAnswerSectionByExamCode(answerSection: string, examCode: string | null): string {
  if (!examCode || !answerSection) return answerSection;
  const codeHeaderRe = /(?:^|\n)[ \t]*(?:#+\s*)?Mã\s+đề(?:\s+thi)?\s*[:\-]?\s*([A-Z0-9]{2,8})\b[^\n]*/gi;
  const hits: Array<{ code: string; start: number; bodyStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = codeHeaderRe.exec(answerSection)) !== null) {
    hits.push({
      code: m[1].toUpperCase(),
      start: m.index,
      bodyStart: m.index + m[0].length,
    });
  }
  if (hits.length < 2) return answerSection;
  const matchedIdx = hits.findIndex((h) => h.code === examCode);
  if (matchedIdx < 0) return answerSection;
  const end = hits[matchedIdx + 1]?.start ?? answerSection.length;
  return answerSection.slice(hits[matchedIdx].bodyStart, end).trim();
}

function stripExamPageNoise(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !EXAM_NOISE_LINE_RE.test(line.trim()))
    .join('\n');
}

interface PassageRange {
  section: number;
  from: number;
  to: number;
  title: string;
  content: string;
}

const PASSAGE_HEADER_PATTERNS: RegExp[] = [
  // English standard: "Read the following passage/flyer/leaflet/advertisement/... from 6 to 10."
  /(?:^|\n)[ \t]*(?:\*\*|__)?(Read\s+the\s+(?:following\s+)?(?:passage|text|flyer|leaflet|advertisement|announcement|notice|article|email|letter|extract|dialogue|conversation)\b[\s\S]{0,280}?(?:from\s+)?(\d{1,3})\s*(?:to|[-–])\s*(\d{1,3})\.?)(?:\*\*|__)?[ \t]*(?:\n|$)/i,
  // English range-first: "Questions 6-10: Read the following passage..."
  /(?:^|\n)[ \t]*(?:\*\*|__)?(Questions?\s+(\d{1,3})\s*(?:to|[-–])\s*(\d{1,3})\s*[:.\-–]?\s*Read\s+the\b[^\n]{0,220})(?:\*\*|__)?[ \t]*(?:\n|$)/i,
  // Vietnamese THPT / ĐGNL HSA / V-ACT / TSA: "Dựa vào thông tin / Sử dụng thông tin / Đọc đoạn trích / Thông tin chung cho các câu từ 1 đến 3"
  /(?:^|\n)[ \t]*(?:\*\*|__)?((?:Dựa\s+vào|Sử\s+dụng|Đọc|Thông\s+tin\s+(?:chung\s+)?(?:dùng\s+)?cho)\s+(?:thông\s+tin|dữ\s+liệu|ngữ\s+liệu|đoạn\s+văn|đoạn\s+trích|bài\s+đọc|văn\s+bản|tờ\s+rơi|thông\s+báo|bảng\s+số\s+liệu|biểu\s+đồ|sơ\s+đồ|thí\s+nghiệm|các\s+câu|câu)\b[\s\S]{0,280}?(?:từ\s+)?(?:câu\s+)?(\d{1,3})\s*(?:đến|tới|và|[-–,])\s*(?:câu\s+)?(\d{1,3})[^\n]{0,40})(?:\*\*|__)?[ \t]*(?:\n|$)/i,
];

function extractTrailingPassage(
  text: string,
  section: number
): { before: string; passage: PassageRange | null } {
  let bestMatch: { index: number; end: number; title: string; from: number; to: number } | null = null;
  for (const re of PASSAGE_HEADER_PATTERNS) {
    const m = text.match(re);
    if (!m || m.index === undefined) continue;
    const from = Number(m[2]);
    const to = Number(m[3]);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) continue;
    if (!bestMatch || m.index < bestMatch.index) {
      bestMatch = {
        index: m.index,
        end: m.index + m[0].length,
        title: (m[1] ?? '').replace(/\s+/g, ' ').trim(),
        from,
        to,
      };
    }
  }
  if (!bestMatch) {
    return { before: text, passage: null };
  }
  const content = stripExamPageNoise(text.slice(bestMatch.end)).trim();
  if (!content) {
    return { before: text, passage: null };
  }
  return {
    before: text.slice(0, bestMatch.index).trim(),
    passage: {
      section,
      from: bestMatch.from,
      to: bestMatch.to,
      title: bestMatch.title,
      content,
    },
  };
}

function extractAnswerFromExplanation(explanation: string): {
  mcq?: OptionLabel;
  tf?: boolean[];
  short?: string;
} {
  // 1. Explicit Azota / VietJack / ToanMath standalone line: "Chọn A" / "⇒ Chọn B" / "Đáp án đúng là C"
  const standalonePick = explanation.match(
    /(?:^|\n)\s*(?:[⇒→]|=>|->)?\s*(?:Chọn(?:\s+(?:đáp\s+án|phương\s+án|câu))?|Đáp\s+án(?:\s+đúng)?\s+là)\s*[:\-]?\s*\(?([ABCD])\)?\s*\.?\s*(?:\n|$)/iu
  );
  if (standalonePick) {
    return { mcq: standalonePick[1].toUpperCase() as OptionLabel };
  }

  // 2. Concluding sentence pick: "... Vậy chọn đáp án B." / "... => Chọn C."
  const inlinePicks = [
    ...explanation.matchAll(
      /(?:^|[\n.,;⇒→]|=>|->)\s*(?:Vậy\s+|Suy\s+ra\s+|Do\s+đó\s+)?(?:Chọn(?:\s+(?:đáp\s+án|phương\s+án|câu))?|Đáp\s+án(?:\s+đúng)?\s+là)\s*[:\-]?\s*\(?([ABCD])\)?(?![\p{L}\p{N}])(?!\s+sai\b)/giu
    ),
  ];
  if (inlinePicks.length > 0) {
    return { mcq: inlinePicks[inlinePicks.length - 1][1].toUpperCase() as OptionLabel };
  }

  // 3. Per-subitem True/False verdicts inside explanation: "- Ý a đúng: ... - Ý b sai: ..."
  const tfLines = [
    ...explanation.matchAll(
      /(?:^|\n)\s*(?:[-•*+]\s*)?(?:Ý\s+|Mệnh\s+đề\s+|Phát\s+biểu\s+)?([abcd])\s*[.):]?\s*(?:là\s+)?(đúng|sai|true|false)\b/giu
    ),
  ];
  if (tfLines.length >= 2) {
    const order: Record<string, number> = { a: 0, b: 1, c: 2, d: 3 };
    const found: Array<boolean | undefined> = [undefined, undefined, undefined, undefined];
    for (const m of tfLines) {
      const idx = order[m[1].toLowerCase()];
      const isT = /^(?:đúng|true)$/iu.test(m[2]);
      if (idx !== undefined) found[idx] = isT;
    }
    if (found.filter((v) => v !== undefined).length >= 2) {
      return { tf: found.map((v) => v ?? false) };
    }
  }

  // 4. Short-answer verdict inside explanation: "Đáp số: -3/4" / "Kết quả: 800"
  const shortPick = explanation.match(
    /(?:^|\n)\s*(?:Đáp\s*số|Kết\s*quả|KQ|Điền\s*số|Trả\s*lời)\s*[:\-]\s*([^\n]+)/iu
  );
  if (shortPick) {
    return { short: shortPick[1].trim() };
  }

  return {};
}

/**
 * Fallback parser for unnumbered MCQ formats such as Moodle Aiken / Quizlet / Google Forms:
 *   Prompt text
 *   A. Option 1
 *   B. Option 2
 *   C. Option 3
 *   D. Option 4
 *   ANSWER: B
 */
function tryParseUnnumberedMcqBlocks(rawText: string, defaultTitle: string): ParseQuizResult | null {
  const blocks = rawText
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  if (blocks.length === 0) return null;

  const questions: QuizQuestion[] = [];
  const warnings: string[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const lines = splitInlineMcqOptions(blocks[i])
      .map((l) => l.trim())
      .filter(Boolean);
    if (!hasUppercaseMcqSequence(lines)) continue;

    const promptLines: string[] = [];
    const options: McqOption[] = [];
    let correctOption: OptionLabel | undefined;

    for (const line of lines) {
      const ansMatch = line.match(
        /^(?:ANSWER|Đáp\s*án(?:\s*đúng)?|ĐA|KEY|Correct\s+answer)\s*[:\-]\s*\(?([ABCD])\)?\b/i
      );
      if (ansMatch) {
        correctOption = ansMatch[1].toUpperCase() as OptionLabel;
        continue;
      }
      const optMatch = line.match(
        /^(\*|[✅✔✓☑●→]|\[x\])?\s*(?:([ⒶⒷⒸⒹ])\.?|([ABCD])[\u20DD\u20DE\u20DF]\.?|\(\(([ABCD])\)\)\.?|\(([ABCD])\)\.?|\[([ABCD])\]|([ABCD])\s*[.):-])\s*(.+)$/u
      );
      if (optMatch) {
        const rawLabel =
          CIRCLED_LETTER_MAP[optMatch[2] ?? ''] ??
          optMatch[3] ??
          optMatch[4] ??
          optMatch[5] ??
          optMatch[6] ??
          optMatch[7];
        const label = rawLabel.toUpperCase() as OptionLabel;
        const validSeq =
          label === 'A' ||
          (label === 'B' && options.some((o) => o.label === 'A')) ||
          (label === 'C' && options.some((o) => o.label === 'B')) ||
          (label === 'D' && options.some((o) => o.label === 'C'));
        if (validSeq && !options.some((o) => o.label === label)) {
          const cleaned = cleanOptionAndDetectCorrect(optMatch[8]);
          if (optMatch[1] || cleaned.markedCorrect) correctOption = label;
          options.push({ label, text: cleaned.text });
          continue;
        }
      }
      if (options.length === 0) {
        promptLines.push(line);
      } else {
        options[options.length - 1].text += ` ${line}`;
      }
    }

    const prompt = joinPromptLines(promptLines);
    if (prompt && options.length >= 2) {
      const missing = !correctOption;
      if (missing) {
        warnings.push(`Câu ${questions.length + 1}: chưa thấy đáp án đúng.`);
      }
      questions.push({
        id: makeId(questions.length),
        type: 'mcq',
        prompt,
        options,
        correctOption,
        answerMissing: missing || undefined,
        subject: detectSubjectFromText(prompt),
      });
    }
  }

  if (questions.length === 0) return null;
  const resolvedSubject = detectSubjectFromText(questions.map((q) => q.prompt).join(' '));
  return {
    title: defaultTitle,
    subject: resolvedSubject,
    questions: questions.map((q) =>
      q.subject === 'Khác' && resolvedSubject !== 'Khác' ? { ...q, subject: resolvedSubject } : q
    ),
    warnings,
    formatDetected: 'text',
  };
}

function hasUppercaseMcqSequence(lines: string[]): boolean {
  let seenA = false;
  for (const line of lines) {
    const m = line.match(
      /^(?:\*|[✅✔✓☑●→]|\[x\])?\s*(?:([ⒶⒷⒸⒹ])\.?|([ABCD])[\u20DD\u20DE\u20DF]\.?|\(\(([ABCD])\)\)\.?|\(([ABCD])\)\.?|\[([ABCD])\]|([ABCD])\s*[.):-])\s+\S/u
    );
    if (!m) continue;
    const raw = CIRCLED_LETTER_MAP[m[1] ?? ''] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6];
    if (raw === 'A') {
      seenA = true;
    } else if (raw === 'B' && seenA) {
      return true;
    }
  }
  return false;
}

function joinPromptLines(lines: string[]): string {
  if (lines.length <= 1) return (lines[0] ?? '').trim();
  const hasListLines = lines.some((l) =>
    /^(?:[a-e]\s*[.)]\s|Dear\b|Hi\b|Hello\b|Yours\b|Sincerely\b|Best\b)/i.test(l)
  );
  if (!hasListLines) return lines.join(' ').trim();
  const out: string[] = [];
  for (const line of lines) {
    const startsNewItem = /^(?:[a-e]\s*[.)]\s|Dear\b|Hi\b|Hello\b|Yours\b|Sincerely\b|Best\b)/i.test(
      line
    );
    if (out.length === 0 || startsNewItem) {
      out.push(line);
    } else {
      out[out.length - 1] += ` ${line}`;
    }
  }
  return out.join('\n').trim();
}

function isSectionDividerLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 100) return false;
  if (SECTION_DIVIDER_RE.test(trimmed)) return true;
  if (/^[-=─━]{4,}$/.test(trimmed)) return true;
  return false;
}

function cleanOptionAndDetectCorrect(raw: string): {
  text: string;
  markedCorrect: boolean;
} {
  let text = raw.trim();
  let markedCorrect = false;

  // Leading check/arrow markers right after option label (e.g. "b. ✅ Nội dung")
  if (/^(?:[✅✔✓☑●→]|\[x\])\s*/i.test(text)) {
    markedCorrect = true;
    text = text.replace(/^(?:[✅✔✓☑●→]|\[x\])\s*/i, '').trim();
  }

  // Trailing markers & system notes (e.g. "Nội dung ✅ (Đáp án theo hệ thống)", "Nội dung *", "Nội dung ✔")
  const trailingNoteRe =
    /\s*(?:[✅✔✓☑●]+\s*(?:\([^)]*(?:đáp\s*án|hệ\s*thống|đúng|chọn)[^)]*\))?|\((?:đáp\s*án(?:\s+đúng|\s+theo\s+hệ\s*thống)?|chọn)\)|\[x\]|\*)\s*$/iu;

  while (trailingNoteRe.test(text)) {
    markedCorrect = true;
    text = text.replace(trailingNoteRe, '').trim();
  }

  // Handle reversed order: "(Đáp án theo hệ thống) ✅" or lingering checkmark
  if (/[✅✔✓☑]/.test(text)) {
    markedCorrect = true;
    text = text.replace(/[✅✔✓☑]+/gu, '').replace(/\s{2,}/g, ' ').trim();
  }

  return { text, markedCorrect };
}

function extractDocumentTitle(prefixText: string, defaultTitle: string): string {
  const isGeneric =
    !defaultTitle.trim() ||
    defaultTitle.trim() === 'Bài kiểm tra mới' ||
    defaultTitle.trim() === 'Đề ôn tập mới';
  if (!isGeneric) return defaultTitle;

  const lines = prefixText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 6 && l.length <= 140 && !/^[-=─━]{3,}$/.test(l));

  return lines[0] || defaultTitle;
}

const CLASSIC_MCQ_PHRASE_RE =
  /(?:cả\s+[a-d](?:\s*,\s*[a-d])*\s+và\s+[a-d]|tất\s+cả\s+(?:các\s+)?(?:đáp\s+án|phương\s+án|ý)\s+(?:trên\s+)?đều\s+đúng|cả\s+3\s+đáp\s+án|cả\s+hai\s+đáp\s+án|không\s+có\s+đáp\s+án\s+nào\s+đúng)/i;

const NON_OPTION_PREFIX_WORDS =
  /\b(?:vitamin|nhóm|máu|chất|loại|hệ|dạng|phần|mục|bảng|hình|kiểu|câu|ý|điểm|hạng|mặt|bên)$/i;

function splitInlineMcqOptions(text: string): string[] {
  const rawLines = text.split(/\r?\n/);
  const result: string[] = [];

  for (const rawLine of rawLines) {
    const hasUpperA = /(?:^|[ \t])[*✅✔✓☑→]?(?:Ⓐ\.?|[ABCD][\u20DD\u20DE\u20DF]\.?|(?:\[\[?|[(]{1,2})A(?:\]\]?|[)]{1,2})\.?|A\s*[\.\):\-])[ \t]+/u.test(rawLine);
    const hasUpperB = /[ \t]+[*✅✔✓☑→]?(?:Ⓑ\.?|[ABCD][\u20DD\u20DE\u20DF]\.?|(?:\[\[?|[(]{1,2})B(?:\]\]?|[)]{1,2})\.?|B\s*[\.\):\-])[ \t]+/u.test(rawLine);
    const hasUpperC = /[ \t]+[*✅✔✓☑→]?(?:Ⓒ\.?|[ABCD][\u20DD\u20DE\u20DF]\.?|(?:\[\[?|[(]{1,2})C(?:\]\]?|[)]{1,2})\.?|C\s*[\.\):\-])[ \t]+/u.test(rawLine);
    const hasUpperD = /[ \t]+[*✅✔✓☑→]?(?:Ⓓ\.?|[ABCD][\u20DD\u20DE\u20DF]\.?|(?:\[\[?|[(]{1,2})D(?:\]\]?|[)]{1,2})\.?|D\s*[\.\):\-])[ \t]+/u.test(rawLine);
    const startsUpperB = /^\s*[*✅✔✓☑→]?(?:Ⓑ\.?|B[\u20DD\u20DE\u20DF]\.?|(?:\[\[?|[(]{1,2})B(?:\]\]?|[)]{1,2})\.?|B\s*[\.\):\-])[ \t]+/u.test(rawLine);
    const startsUpperC = /^\s*[*✅✔✓☑→]?(?:Ⓒ\.?|C[\u20DD\u20DE\u20DF]\.?|(?:\[\[?|[(]{1,2})C(?:\]\]?|[)]{1,2})\.?|C\s*[\.\):\-])[ \t]+/u.test(rawLine);

    const hasLowerA = /(?:^|[ \t])[*✅✔✓☑→]?(?:ⓐ\.?|a[\u20DD\u20DE\u20DF]\.?|a\s*\.)[ \t]+/u.test(rawLine);
    const hasLowerB = /[ \t]+[*✅✔✓☑→]?(?:ⓑ\.?|b[\u20DD\u20DE\u20DF]\.?|b\s*\.)[ \t]+/u.test(rawLine);
    const hasLowerC = /[ \t]+[*✅✔✓☑→]?(?:ⓒ\.?|c[\u20DD\u20DE\u20DF]\.?|c\s*\.)[ \t]+/u.test(rawLine);
    const hasLowerD = /[ \t]+[*✅✔✓☑→]?(?:ⓓ\.?|d[\u20DD\u20DE\u20DF]\.?|d\s*\.)[ \t]+/u.test(rawLine);

    const shouldSplitUpper =
      (hasUpperA && hasUpperB) ||
      (startsUpperC && hasUpperD) ||
      (startsUpperB && hasUpperC && hasUpperD);
    const shouldSplitLower = hasLowerA && hasLowerB && (hasLowerC || hasLowerD);

    if (!shouldSplitUpper && !shouldSplitLower) {
      result.push(rawLine);
      continue;
    }

    const parts: string[] = [];
    let currentStart = 0;
    const markerRegex = shouldSplitUpper
      ? /([ \t]+)([*✅✔✓☑→]?(?:[ⒶⒷⒸⒹ]\.?|(?:[ABCD][\u20DD\u20DE\u20DF])\.?|\(\(([ABCD])\)\)\.?|\(([ABCD])\)\.?|\[([ABCD])\]|([ABCD])\s*[\.\):\-]))[ \t]+/gu
      : /([ \t]+)([*✅✔✓☑→]?(?:[ⓐⓑⓒⓓ]\.?|[abcd][\u20DD\u20DE\u20DF]\.?|([abcd])\s*\.))[ \t]+/gu;
    let m: RegExpExecArray | null;
    while ((m = markerRegex.exec(rawLine)) !== null) {
      const space = m[1];
      const beforeSpace = rawLine.slice(0, m.index).trimEnd();
      const singleSpace = space.length === 1 && space === ' ';
      if (singleSpace && NON_OPTION_PREFIX_WORDS.test(beforeSpace)) {
        continue;
      }
      const chunk = rawLine.slice(currentStart, m.index).trim();
      if (chunk) parts.push(chunk);
      currentStart = m.index + space.length;
    }
    const tail = rawLine.slice(currentStart).trim();
    if (tail) parts.push(tail);
    result.push(...parts);
  }

  return result;
}

export function parseQuizText(rawText: string, defaultTitle = 'Bài kiểm tra mới'): ParseQuizResult {
  const trimmed = normalizeAzotaAndControlTags(rawText).trim();
  if (!trimmed) {
    return {
      title: defaultTitle,
      subject: 'Khác',
      questions: [],
      warnings: ['Chưa có nội dung câu hỏi để phân tích.'],
      formatDetected: 'text',
    };
  }

  const jsonResult = tryParseJsonQuiz(trimmed, defaultTitle);
  if (jsonResult) return jsonResult;

  const csvResult = tryParseCsvQuiz(trimmed, defaultTitle);
  if (csvResult) return csvResult;

  const latexResult = parseLatexExTestSource(trimmed, defaultTitle, detectSubjectFromText);
  if (latexResult) {
    const resolvedSubject = detectSubjectFromText(
      latexResult.questions.map((q) => q.prompt).join(' ')
    );
    return {
      title: latexResult.title,
      subject: resolvedSubject,
      questions: latexResult.questions,
      warnings: latexResult.warnings,
      formatDetected: 'text',
    };
  }

  const headerExamCode = extractExamCodeFromHeader(trimmed);

  // Split optional separate answer key section near the end (including Azota's standalone "HẾT" before answer table).
  // Guard against inline per-question headings like "Đáp án:\nA" followed by "Câu 2: ...".
  const answerHeadingRegex =
    /(?:^|\n)\s*(?:#+\s*)?(?:BẢNG\s+ĐÁP\s+ÁN(?:\s+(?:CHÍNH\s+THỨC|THAM\s+KHẢO|ĐỀ\s+THI|TRẮC\s+NGHIỆM))?|ĐÁP\s+ÁN\s+(?:CHÍNH\s+THỨC|THAM\s+KHẢO|ĐỀ\s+THI|CHI\s+TIẾT)|ĐÁP\s+ÁN\s*(?:&|VÀ)?\s*(?:LỜI\s+GIẢI|HƯỚNG\s+DẪN(?:\s+GIẢI)?)|ĐÁP\s+ÁN|ANSWER\s+KEY|KEY|[-=─━\s]*HẾT[-=─━\s]*)\s*[:\-]?\s*(?:\n|$)/gi;

  const isTrueBottomAnswerSection = (afterText: string): boolean => {
    if (!afterText) return false;
    // If subsequent full MCQ/True-False question blocks appear after the heading, it was an inline answer
    const hasUpperOptions =
      /(?:^|\n)\s*[*✅✔✓☑→]?(?:Ⓐ\.?|A\s*[.):-])\s+\S/m.test(afterText) &&
      /(?:^|\n|\s{2,})[*✅✔✓☑→]?(?:Ⓑ\.?|B\s*[.):-])\s+\S/m.test(afterText);
    if (hasUpperOptions) return false;

    const hasInlineAnswerLater =
      /(?:^|\n)\s*(?:Đáp\s*án(?:\s*đúng)?|ĐA|Đáp\s*số|Answer)\s*[:\-]/im.test(afterText);
    if (hasInlineAnswerLater) return false;

    // If a subsequent "Câu X: ...?" prompt appears after it, it is not a bottom key table
    if (/(?:^|\n)\s*(?:\*\*|__)?(?:Câu|Bài|Question)\s+\d{1,3}\b[^\n]*\?/i.test(afterText)) {
      return false;
    }

    const nonEmptyLines = afterText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const firstLine = nonEmptyLines[0] ?? '';
    const looksLikeBareSingleAnswer =
      /^(?:\(?[ABCD]\)?|-?\d+(?:[.,]\d+)?(?:\s*%|\s*[\p{L}/°²³]+)?|[ĐDSTF](?:[\s\-,/|–]+[ĐDSTF]){1,3})$/iu.test(
        firstLine
      );
    const hasSubsequentQuestionHeader = nonEmptyLines
      .slice(1)
      .some((l) => /^(?:\*\*|__)?(?:Câu|Bài|Question)\s+\d{1,3}\b/i.test(l));
    if (looksLikeBareSingleAnswer && hasSubsequentQuestionHeader) return false;

    const candidateKeys = extractBottomAnswerKey(afterText);
    return candidateKeys.bySection.size > 0;
  };

  let questionsBody = trimmed;
  let answerSection = '';
  let headingMatch: RegExpExecArray | null;
  while ((headingMatch = answerHeadingRegex.exec(trimmed)) !== null) {
    if (headingMatch.index <= 20) continue;
    const candidateAfter = trimmed.slice(headingMatch.index + headingMatch[0].length).trim();
    if (isTrueBottomAnswerSection(candidateAfter)) {
      questionsBody = trimmed.slice(0, headingMatch.index).trim();
      answerSection = candidateAfter;
      break;
    }
  }

  const scopedAnswerSection = filterAnswerSectionByExamCode(answerSection, headerExamCode);
  const bottomKeyMap = extractBottomAnswerKey(scopedAnswerSection);
  questionsBody = stripExamPageNoise(questionsBody);
  const documentSubjectHint = detectSubjectFromText(questionsBody);

  // Split into question blocks using Câu X / Bài X / Question X (with optional [NB]/(TH)/(0,25đ) tag) / numeric 1.
  const qHeaderRegex =
    /(?:^|\n)\s*(?:\*\*|__)?(?:(?:Câu|Bài|Question)\s+(\d{1,3})(?:\s*(?:\[[^\]]{1,40}\]|\([^)]{1,40}\)))?(?:\s*[:\.\-\)](?:\*\*|__)?\s*|(?:\*\*|__)\s*|\s+)|(\d{1,3})\s*[\.\)]\s+)/gi;
  const markers: Array<{ index: number; end: number; num: number }> = [];
  let lastWasNumeric = false;
  let m: RegExpExecArray | null;
  while ((m = qHeaderRegex.exec(questionsBody)) !== null) {
    const num = Number(m[1] ?? m[2]);
    if (m[1] === undefined) {
      // Numeric "1." header: only a new question after a blank line or when it is the expected next number
      const blankBefore = m.index === 0 || /\n[ \t\r]*\n/.test(m[0].slice(0, m[0].search(/\d/))) || /\n[ \t\r]*$/.test(questionsBody.slice(0, m.index));
      const prevNum = markers.length > 0 ? markers[markers.length - 1].num : undefined;
      if (!blankBefore && prevNum !== undefined && (!lastWasNumeric || num !== prevNum + 1)) continue;
    }
    lastWasNumeric = m[1] === undefined;
    markers.push({
      index: m.index,
      end: m.index + m[0].length,
      num,
    });
  }

  const questions: QuizQuestion[] = [];
  const warnings: string[] = [];

  if (markers.length === 0) {
    const aikenResult = tryParseUnnumberedMcqBlocks(questionsBody, defaultTitle);
    if (aikenResult) return aikenResult;
    warnings.push(
      'Không tìm thấy đánh số câu (ví dụ: "Câu 1:", "1."). Hãy kiểm tra lại định dạng hoặc dùng Phân tích AI.'
    );
    return {
      title: defaultTitle,
      subject: detectSubjectFromText(trimmed),
      questions: [],
      warnings,
      formatDetected: 'text',
    };
  }

  const prefixBeforeFirst =
    markers.length > 0 ? questionsBody.slice(0, markers[0].index) : '';
  const resolvedTitle =
    markers.length > 0
      ? extractDocumentTitle(prefixBeforeFirst, defaultTitle)
      : defaultTitle;

  const passageRanges: PassageRange[] = [];
  const leadingPassage = extractTrailingPassage(prefixBeforeFirst, 1);
  if (leadingPassage.passage) {
    passageRanges.push(leadingPassage.passage);
  }

  let questionSection = 1;
  let prevMarkerNum = 0;

  for (let i = 0; i < markers.length; i++) {
    const current = markers[i];
    const next = markers[i + 1];

    if (i > 0) {
      const between = questionsBody.slice(markers[i - 1].end, current.index);
      const hasSectionHeading = /(?:^|\n)\s*(?:#+\s*)?(?:PHẦN|PART)\s+(?:[IVXLCDM]+|\d+)\b/i.test(
        between
      );
      if (hasSectionHeading || current.num <= prevMarkerNum) {
        questionSection += 1;
      }
    }
    prevMarkerNum = current.num;

    const rawSlice = questionsBody.slice(current.end, next ? next.index : undefined).trim();
    const trailingPassageRes = extractTrailingPassage(rawSlice, questionSection);
    if (trailingPassageRes.passage) {
      passageRanges.push(trailingPassageRes.passage);
    }
    const blockRaw = trailingPassageRes.before.trim();
    if (!blockRaw) continue;

    const matchedPassage = [...passageRanges]
      .reverse()
      .find(
        (p) =>
          p.section === questionSection && current.num >= p.from && current.num <= p.to
      );

    const keyFromBottom =
      bottomKeyMap.bySection.get(`${questionSection}:${current.num}`) ??
      (bottomKeyMap.sectionCount <= 1
        ? questionSection > 1
          ? bottomKeyMap.flat.get(i + 1)
          : bottomKeyMap.flat.get(current.num)
        : undefined);

    // Extract inline explanation if present (supports both "Lời giải:" and Azota standalone "Lời giải\nChọn A")
    let blockWithoutExpl = blockRaw;
    let explanation: string | undefined = keyFromBottom?.explanation;
    const explMatch = blockRaw.match(
      /(?:^|\n)\s*(?:\*\*|__)?(?:Giải thích|Lời giải(?:\s+chi\s+tiết)?|Hướng dẫn(?:\s+giải)?)(?:\*\*|__)?(?:\s*[:\-]\s*|\s*\n)([\s\S]+)$/i
    );
    if (explMatch && explMatch.index !== undefined) {
      explanation = explMatch[1].trim();
      blockWithoutExpl = blockRaw.slice(0, explMatch.index).trim();
    }

    // Extract inline answer marker like "Đáp án: B", "Đáp án:\nB", "ĐA: Đ-S-Đ-S", "Đáp số: -3/4", "Kết quả: 24,5"
    // Also check inside explanation when "Lời giải:" precedes "Chọn A" / "Đáp án:".
    const inlineAnsRegex =
      /(?:^|\n)\s*(?:Đáp\s*án(?:\s*đúng)?|ĐA|Đáp\s*số|Kết\s*quả|KQ|Điền\s*số|Trả\s*lời|Answer|Key|Correct\s+answer|Short\s+answer)\s*[:\-](?:[ \t]+([^\n]+)|[ \t]*\n[ \t]*([^\n]+))$/im;
    let inlineAnswerRaw: string | undefined;
    const inlineAnsMatch = blockWithoutExpl.match(inlineAnsRegex);
    if (inlineAnsMatch && inlineAnsMatch.index !== undefined) {
      const candidate = (inlineAnsMatch[1] ?? inlineAnsMatch[2] ?? '').trim();
      if (candidate && !(inlineAnsMatch[2] && /^[ABCD]\s*[.):-]\s+\S/u.test(candidate))) {
        inlineAnswerRaw = candidate;
        blockWithoutExpl = (
          blockWithoutExpl.slice(0, inlineAnsMatch.index) +
          blockWithoutExpl.slice(inlineAnsMatch.index + inlineAnsMatch[0].length)
        ).trim();
      }
    } else if (explanation) {
      const explAnsMatch = explanation.match(inlineAnsRegex);
      if (explAnsMatch && explAnsMatch.index !== undefined) {
        const candidate = (explAnsMatch[1] ?? explAnsMatch[2] ?? '').trim();
        if (candidate) {
          inlineAnswerRaw = candidate;
        }
      }
    }
    const explInferred = explanation ? extractAnswerFromExplanation(explanation) : {};

    const lines = splitInlineMcqOptions(blockWithoutExpl)
      .map((l) => l.trim())
      .filter((l) => Boolean(l) && !isSectionDividerLine(l) && !EXAM_NOISE_LINE_RE.test(l));

    const blockHasUpperMcq = hasUppercaseMcqSequence(lines);

    // Detect uppercase MCQ options A. / B. / C. / D. (including circled Ⓐ, A⃝, ((A)), or sole (A))
    const mcqOptions: McqOption[] = [];
    let starredOption: OptionLabel | undefined;
    const circledMcqLabels: OptionLabel[] = [];
    const parenMcqLabels: OptionLabel[] = [];
    const promptLinesMcq: string[] = [];

    // Detect lowercase items a. / *b. / c. / d. OR True/False sub-items a) / b) / c) / d)
    const lowerItems: Array<{
      label: SubItemLabel;
      text: string;
      isTrue: boolean;
      hasInlineBool: boolean;
      markedCorrect: boolean;
      isCircled: boolean;
      sep: string;
    }> = [];

    for (const line of lines) {
      const optMatch = line.match(
        /^(\*|[✅✔✓☑●→]|\[x\])?\s*(?:([ⒶⒷⒸⒹ])\.?|([ABCD])[\u20DD\u20DE\u20DF]\.?|\(\(([ABCD])\)\)\.?|\(([ABCD])\)\.?|\[([ABCD])\]|([ABCD])\s*([.):-]))\s*(.+)$/u
      );
      if (optMatch) {
        const hasLeadingCorrect = Boolean(optMatch[1]);
        const rawCircledGlyph = optMatch[2] || optMatch[3] || optMatch[4];
        const rawSingleParen = optMatch[5];
        const rawLabel =
          CIRCLED_LETTER_MAP[optMatch[2] ?? ''] ??
          optMatch[3] ??
          optMatch[4] ??
          optMatch[5] ??
          optMatch[6] ??
          optMatch[7];
        const label = rawLabel.toUpperCase() as OptionLabel;
        const alreadyHasLabel = mcqOptions.some((o) => o.label === label);
        const validStartOrSequence =
          label === 'A' ||
          (label === 'B' && mcqOptions.some((o) => o.label === 'A')) ||
          (label === 'C' && mcqOptions.some((o) => o.label === 'B')) ||
          (label === 'D' && mcqOptions.some((o) => o.label === 'C'));

        if (!alreadyHasLabel && validStartOrSequence) {
          const cleaned = cleanOptionAndDetectCorrect(optMatch[9]);
          if (hasLeadingCorrect || cleaned.markedCorrect) {
            starredOption = label;
          }
          if (rawCircledGlyph) circledMcqLabels.push(label);
          if (rawSingleParen) parenMcqLabels.push(label);
          mcqOptions.push({ label, text: cleaned.text });
          continue;
        }
      }

      const subMatch = blockHasUpperMcq
        ? null
        : line.match(
            /^(\*|[✅✔✓☑●→]|\[x\])?\s*(?:([ⓐⓑⓒⓓ])\.?|([abcd])[\u20DD\u20DE\u20DF]\.?|\(\(([abcd])\)\)\.?|\[([abcd])\]|([abcd])\s*([).:-]))\s*(.+)$/u
          );
      if (subMatch && mcqOptions.length === 0) {
        const hasLeadingCorrect = Boolean(subMatch[1]);
        const isCircledSub = Boolean(subMatch[2] || subMatch[3] || subMatch[4]);
        const rawSubLabel =
          CIRCLED_LETTER_MAP[subMatch[2] ?? ''] ??
          subMatch[3] ??
          subMatch[4] ??
          subMatch[5] ??
          subMatch[6];
        const label = rawSubLabel.toLowerCase() as SubItemLabel;
        const sep = subMatch[7] ?? '.';
        const alreadyHasSub = lowerItems.some((s) => s.label === label);
        const validSubSequence =
          label === 'a' ||
          (label === 'b' && lowerItems.some((s) => s.label === 'a')) ||
          (label === 'c' && lowerItems.some((s) => s.label === 'b')) ||
          (label === 'd' && lowerItems.some((s) => s.label === 'c'));

        if (!alreadyHasSub && validSubSequence) {
          let rawBody = subMatch[8].trim();
          let inlineBool: boolean | undefined;
          const tailBoolMatch = rawBody.match(/\((Đúng|Sai|Đ|S|True|False)\)\s*$/i);
          if (tailBoolMatch) {
            const token = tailBoolMatch[1].toUpperCase();
            inlineBool = token === 'ĐÚNG' || token === 'Đ' || token === 'TRUE';
            rawBody = rawBody.slice(0, tailBoolMatch.index).trim();
          }
          const cleaned = cleanOptionAndDetectCorrect(rawBody);
          lowerItems.push({
            label,
            text: cleaned.text,
            isTrue: inlineBool ?? true,
            hasInlineBool: inlineBool !== undefined,
            markedCorrect: hasLeadingCorrect || cleaned.markedCorrect,
            isCircled: isCircledSub,
            sep,
          });
          continue;
        }
      }

      if (mcqOptions.length === 0 && lowerItems.length === 0) {
        promptLinesMcq.push(line);
      } else if (mcqOptions.length > 0) {
        // Continuation of last MCQ option (also check if continuation carries trailing ✅ / *)
        const cleanedCont = cleanOptionAndDetectCorrect(line);
        if (cleanedCont.markedCorrect) {
          starredOption = mcqOptions[mcqOptions.length - 1].label;
        }
        if (cleanedCont.text) {
          mcqOptions[mcqOptions.length - 1].text += ' ' + cleanedCont.text;
        }
      } else if (lowerItems.length > 0) {
        const cleanedCont = cleanOptionAndDetectCorrect(line);
        const lastLower = lowerItems[lowerItems.length - 1];
        if (cleanedCont.markedCorrect) {
          lastLower.markedCorrect = true;
        }
        if (cleanedCont.text) {
          lastLower.text += ' ' + cleanedCont.text;
        }
      }
    }

    let promptText = joinPromptLines(promptLinesMcq);
    if (!starredOption) {
      if (circledMcqLabels.length === 1) {
        starredOption = circledMcqLabels[0];
      } else if (mcqOptions.length >= 2 && parenMcqLabels.length === 1) {
        starredOption = parenMcqLabels[0];
      }
    }
    // Guard against a prompt line falsely matched as solitary option "A:" without B/C/D
    if (!promptText && mcqOptions.length === 1 && lowerItems.length === 0) {
      promptText = `${mcqOptions[0].label}. ${mcqOptions[0].text}`.trim();
      mcqOptions.length = 0;
    }
    // Synthesize a clean prompt for blank-filling / cloze questions (e.g. "Question 6. A. ... B. ...")
    if (!promptText && mcqOptions.length >= 2) {
      if (matchedPassage && matchedPassage.content.includes(`(${current.num})`)) {
        promptText = `Chọn đáp án đúng để điền vào chỗ trống (${current.num}).`;
      } else if (matchedPassage) {
        promptText = `Chọn đáp án đúng cho câu ${current.num} dựa vào đoạn văn trên.`;
      } else {
        promptText = `Câu ${current.num} — Chọn đáp án đúng.`;
      }
    }
    if (!promptText) continue;

    // Disambiguate lowercase a/b/c/d: MCQ (e.g. "a. ... *b. ... ✅ c. ... d. ...") vs THPT 2025 True/False ("a) ... b) ... Đ-S-Đ-S")
    const hasInlineTfAnswer = Boolean(
      (inlineAnswerRaw && parseTrueFalseSequence(inlineAnswerRaw)) ||
        keyFromBottom?.tf ||
        lowerItems.some((item) => item.hasInlineBool)
    );
    const hasSingleMcqLetterAnswer = Boolean(
      (inlineAnswerRaw && /^[ABCD](?:\b|$)/i.test(inlineAnswerRaw.trim())) ||
        keyFromBottom?.mcq
    );
    const lowerMarkedItems = lowerItems.filter((item) => item.markedCorrect);
    const lowerCircledItems = lowerItems.filter((item) => item.isCircled);
    const effectiveLowerMarked =
      lowerMarkedItems.length > 0
        ? lowerMarkedItems
        : lowerCircledItems.length === 1
          ? lowerCircledItems
          : [];
    const usesDotSep =
      lowerItems.length >= 2 && lowerItems.every((item) => item.sep === '.');
    const hasClassicMcqPhrase = lowerItems.some((item) =>
      CLASSIC_MCQ_PHRASE_RE.test(item.text)
    );
    const promptExplicitlyTf = /đúng\s*(?:hay|\/|-)\s*sai/i.test(promptText);

    const promoteLowerToMcq =
      mcqOptions.length === 0 &&
      lowerItems.length >= 2 &&
      !hasInlineTfAnswer &&
      !promptExplicitlyTf &&
      (effectiveLowerMarked.length > 0 ||
        hasSingleMcqLetterAnswer ||
        usesDotSep ||
        hasClassicMcqPhrase);

    const finalMcqOptions: McqOption[] = promoteLowerToMcq
      ? lowerItems.map((item) => ({
          label: item.label.toUpperCase() as OptionLabel,
          text: item.text,
        }))
      : mcqOptions;

    if (promoteLowerToMcq && !starredOption && effectiveLowerMarked.length > 0) {
      starredOption = effectiveLowerMarked[0].label.toUpperCase() as OptionLabel;
    }

    const tfSubItems: TrueFalseSubItem[] = promoteLowerToMcq
      ? []
      : lowerItems.map(({ label, text, isTrue }) => ({ label, text, isTrue }));

    let qType: QuestionType = 'mcq';
    if (tfSubItems.length >= 2) {
      qType = 'true_false';
    } else if (finalMcqOptions.length < 2) {
      qType = 'short_answer';
    }

    const detectedQSubject = detectSubjectFromText(
      [matchedPassage?.title, matchedPassage?.content, promptText].filter(Boolean).join(' ')
    );
    const subject: Subject =
      detectedQSubject !== 'Khác' ? detectedQSubject : documentSubjectHint;

    if (qType === 'mcq') {
      let correctOption: OptionLabel | undefined = starredOption;
      if (!correctOption && inlineAnswerRaw) {
        const mAns = normalizeCircledChars(inlineAnswerRaw).match(/^\(?([ABCD])\)?\b/i);
        if (mAns) correctOption = mAns[1].toUpperCase() as OptionLabel;
      }
      if (!correctOption && explInferred.mcq) {
        correctOption = explInferred.mcq;
      }
      if (!correctOption && keyFromBottom?.mcq) {
        correctOption = keyFromBottom.mcq;
      }
      const missingMcq = !correctOption;
      if (missingMcq) {
        warnings.push(`Câu ${current.num}: chưa thấy đáp án đúng — hãy chọn đáp án hoặc thả tệp đáp án riêng.`);
      }

      questions.push({
        id: makeId(i),
        type: 'mcq',
        prompt: promptText,
        passage: matchedPassage?.content,
        passageTitle: matchedPassage?.title,
        options: finalMcqOptions,
        correctOption,
        answerMissing: missingMcq || undefined,
        explanation,
        subject,
      });
    } else if (qType === 'true_false') {
      const tfSeq =
        (inlineAnswerRaw ? parseTrueFalseSequence(inlineAnswerRaw) : null) ??
        explInferred.tf ??
        keyFromBottom?.tf ??
        null;

      const resolvedSubs = tfSubItems.map((sub, sIdx) => ({
        ...sub,
        isTrue: tfSeq && tfSeq[sIdx] !== undefined ? tfSeq[sIdx] : sub.isTrue,
      }));

      const missingTf =
        !tfSeq &&
        !lowerItems.some((item) => item.hasInlineBool) &&
        !blockRaw.match(/\((Đúng|Sai|Đ|S|True|False)\)/i);
      if (missingTf) {
        warnings.push(`Câu ${current.num} (Đúng/Sai): chưa thấy bảng Đ/S rõ ràng, hãy kiểm tra hoặc thả tệp đáp án riêng.`);
      }

      questions.push({
        id: makeId(i),
        type: 'true_false',
        prompt: promptText,
        passage: matchedPassage?.content,
        passageTitle: matchedPassage?.title,
        subItems: resolvedSubs,
        answerMissing: missingTf || undefined,
        explanation,
        subject,
      });
    } else {
      const shortAns = (inlineAnswerRaw ?? explInferred.short ?? keyFromBottom?.short ?? '').trim();
      const missingShort = !shortAns || shortAns.toLowerCase() === 'chưa cập nhật';
      if (missingShort) {
        warnings.push(`Câu ${current.num} (Trả lời ngắn): chưa có đáp số.`);
      }
      questions.push({
        id: makeId(i),
        type: 'short_answer',
        prompt: promptText,
        passage: matchedPassage?.content,
        passageTitle: matchedPassage?.title,
        correctAnswerText: missingShort ? '' : shortAns,
        answerMissing: missingShort || undefined,
        explanation,
        subject,
      });
    }
  }

  if (questions.length === 0) {
    warnings.push('Không trích xuất được câu hỏi hợp lệ nào.');
  }

  const resolvedSubject =
    documentSubjectHint !== 'Khác'
      ? documentSubjectHint
      : detectSubjectFromText(
          questions
            .map((q) => [q.passageTitle, q.passage, q.prompt].filter(Boolean).join(' '))
            .join(' ')
        );

  return {
    title: resolvedTitle,
    subject: resolvedSubject,
    questions,
    warnings,
    formatDetected: 'text',
  };
}
