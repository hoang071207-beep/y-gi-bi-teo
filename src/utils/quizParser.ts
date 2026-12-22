import type {
  McqOption,
  OptionLabel,
  QuestionType,
  QuizQuestion,
  Subject,
  SubItemLabel,
  TrueFalseSubItem,
} from '../types/study';

export interface ParseQuizResult {
  title: string;
  subject: Subject;
  questions: QuizQuestion[];
  warnings: string[];
  formatDetected: 'json' | 'csv' | 'text';
}

const OPTION_LABELS: OptionLabel[] = ['A', 'B', 'C', 'D'];
const SUB_LABELS: SubItemLabel[] = ['a', 'b', 'c', 'd'];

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

  const countHits = (words: string[]) =>
    words.reduce((sum, kw) => (lower.includes(kw) ? sum + 1 : sum), 0);

  const bio = countHits(bioKeywords);
  const chem = countHits(chemKeywords);
  const math = countHits(mathKeywords);

  const max = Math.max(bio, chem, math);
  if (max === 0) return 'Khác';
  if (bio === max) return 'Sinh học';
  if (chem === max) return 'Hóa học';
  return 'Toán học';
}

function normalizeSubject(raw?: string, fallbackText = ''): Subject {
  if (!raw) return detectSubjectFromText(fallbackText);
  const lower = raw.toLowerCase();
  if (lower.includes('sinh')) return 'Sinh học';
  if (lower.includes('hóa') || lower.includes('hoa')) return 'Hóa học';
  if (lower.includes('toán') || lower.includes('toan')) return 'Toán học';
  return detectSubjectFromText(fallbackText);
}

function makeId(index: number): string {
  return `q-${Date.now()}-${index + 1}-${Math.random().toString(36).slice(2, 6)}`;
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
      const subject = normalizeSubject(
        typeof rec.subject === 'string' ? rec.subject : objSubject,
        prompt
      );

      if (Array.isArray(rec.subItems) && rec.subItems.length > 0) {
        const subItems: TrueFalseSubItem[] = rec.subItems
          .slice(0, 4)
          .map((sub, sIdx) => {
            const sObj = sub as Record<string, unknown>;
            return {
              label: SUB_LABELS[sIdx] ?? 'a',
              text: String(sObj.text ?? '').trim(),
              isTrue: Boolean(sObj.isTrue),
            };
          });
        questions.push({
          id: makeId(idx),
          type: 'true_false',
          prompt,
          subItems,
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

        const rawAns = String(rec.correctOption ?? rec.answer ?? 'A')
          .trim()
          .toUpperCase();
        const correctOption = OPTION_LABELS.includes(rawAns as OptionLabel)
          ? (rawAns as OptionLabel)
          : 'A';

        questions.push({
          id: makeId(idx),
          type: 'mcq',
          prompt,
          options,
          correctOption,
          explanation,
          subject,
        });
        return;
      }

      const answerText = String(rec.correctAnswerText ?? rec.answer ?? '').trim();
      if (answerText) {
        questions.push({
          id: makeId(idx),
          type: 'short_answer',
          prompt,
          correctAnswerText: answerText,
          explanation,
          subject,
        });
      } else {
        warnings.push(`Câu ${idx + 1} trong JSON chưa đủ đáp án hoặc lựa chọn.`);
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

function parseCsvLine(line: string): string[] {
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
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function tryParseCsvQuiz(rawText: string, defaultTitle: string): ParseQuizResult | null {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const firstCells = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const looksLikeCsvHeader =
    firstCells.length >= 4 &&
    (firstCells.some((h) => h.includes('câu') || h.includes('question') || h.includes('prompt')) ||
      firstCells.some((h) => h === 'a' || h.includes('đáp án') || h.includes('answer')));

  if (!looksLikeCsvHeader) return null;

  const questions: QuizQuestion[] = [];
  const warnings: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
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
    const ans = (cells[offset + 5] ?? 'A').trim();
    const explanation = cells[offset + 6]?.trim() || undefined;

    if (hasTypeCol && firstLower === 'short_answer') {
      questions.push({
        id: makeId(i),
        type: 'short_answer',
        prompt,
        correctAnswerText: ans,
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
      const correctOption = OPTION_LABELS.includes(upperAns) ? upperAns : 'A';
      if (!OPTION_LABELS.includes(upperAns)) {
        warnings.push(`Dòng ${i + 1}: không nhận diện được đáp án "${ans}", tạm đặt A.`);
      }
      questions.push({
        id: makeId(i),
        type: 'mcq',
        prompt,
        options,
        correctOption,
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
    .replace(/([abcd])\s*[\).:\-]\s*/gi, '')
    .replace(/đúng/gi, 'Đ')
    .replace(/sai/gi, 'S')
    .replace(/true/gi, 'Đ')
    .replace(/false/gi, 'S')
    .toUpperCase();

  const tokens = cleaned.match(/[ĐDTSF]/g);
  if (!tokens || tokens.length < 2) return null;
  return tokens.slice(0, 4).map((t) => t === 'Đ' || t === 'D' || t === 'T');
}

function extractBottomAnswerKey(answerSection: string): Map<number, KeyEntry> {
  const map = new Map<number, KeyEntry>();
  if (!answerSection.trim()) return map;

  // Match Markdown tables like | 1 | A | or | Câu 1 | Đ-S-Đ-S |
  const tableRowRegex = /\|\s*(?:Câu\s*)?(\d+)\s*\|\s*([^|\n]+)\|/gi;
  let tableMatch: RegExpExecArray | null;
  while ((tableMatch = tableRowRegex.exec(answerSection)) !== null) {
    const qNum = Number(tableMatch[1]);
    const val = tableMatch[2].trim();
    if (/^[ABCD]$/i.test(val)) {
      map.set(qNum, { mcq: val.toUpperCase() as OptionLabel });
    } else {
      const tf = parseTrueFalseSequence(val);
      if (tf) map.set(qNum, { tf });
      else if (val) map.set(qNum, { short: val });
    }
  }

  // Match pairs like: "1.A", "1A", "1-A", "1: A", "Câu 1: A", "Câu 2: Đ-S-Đ-S", "Câu 3: 24,5"
  const lines = answerSection.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Single-line multi-pair MCQ key e.g. "1.A 2.C 3.B 4.D" or "1A 2B 3C 4D"
    const multiMcqMatches = [
      ...trimmed.matchAll(/(?:^|[\s,;])(?:Câu\s*)?(\d{1,3})\s*[\.:\-\)]?\s*([ABCD])(?=$|[\s,;])/gi),
    ];
    if (multiMcqMatches.length >= 2) {
      for (const m of multiMcqMatches) {
        const qNum = Number(m[1]);
        map.set(qNum, { mcq: m[2].toUpperCase() as OptionLabel });
      }
      continue;
    }

    // Single question per line e.g. "Câu 5: Đ-S-Đ-S (Giải thích...)" or "5. a) Đ, b) S, c) Đ, d) S"
    const lineMatch = trimmed.match(/^(?:Câu|Bài|Question)?\s*(\d{1,3})\s*[\.:\-\)]\s*(.+)$/i);
    if (lineMatch) {
      const qNum = Number(lineMatch[1]);
      const rest = lineMatch[2].trim();
      const [ansPart, ...explParts] = rest.split(/(?:Giải thích|Lời giải|HD)\s*[:\-]/i);
      const cleanAns = ansPart.trim();
      const expl = explParts.join(' ').trim() || undefined;

      if (/^[ABCD](?:\b|$)/i.test(cleanAns)) {
        map.set(qNum, { mcq: cleanAns[0].toUpperCase() as OptionLabel, explanation: expl });
      } else {
        const tf = parseTrueFalseSequence(cleanAns);
        if (tf && tf.length >= 2) {
          map.set(qNum, { tf, explanation: expl });
        } else if (cleanAns) {
          map.set(qNum, { short: cleanAns, explanation: expl });
        }
      }
    }
  }

  return map;
}

const NON_OPTION_PREFIX_WORDS =
  /\b(?:vitamin|nhóm|máu|chất|loại|hệ|dạng|phần|mục|bảng|hình|kiểu|câu|ý|điểm|hạng|mặt|bên)$/i;

function splitInlineMcqOptions(text: string): string[] {
  const rawLines = text.split(/\r?\n/);
  const result: string[] = [];

  for (const rawLine of rawLines) {
    const hasA = /(?:^|[ \t])\*?(?:\[A\]|A\s*[\.\):\-])[ \t]+/.test(rawLine);
    const hasB = /[ \t]+\*?(?:\[B\]|B\s*[\.\):\-])[ \t]+/.test(rawLine);
    const hasC = /[ \t]+\*?(?:\[C\]|C\s*[\.\):\-])[ \t]+/.test(rawLine);
    const hasD = /[ \t]+\*?(?:\[D\]|D\s*[\.\):\-])[ \t]+/.test(rawLine);
    const startsWithB = /^\s*\*?(?:\[B\]|B\s*[\.\):\-])[ \t]+/.test(rawLine);
    const startsWithC = /^\s*\*?(?:\[C\]|C\s*[\.\):\-])[ \t]+/.test(rawLine);

    const shouldSplit =
      (hasA && hasB) ||
      (startsWithC && hasD) ||
      (startsWithB && hasC && hasD);

    if (!shouldSplit) {
      result.push(rawLine);
      continue;
    }

    const parts: string[] = [];
    let currentStart = 0;
    const markerRegex = /([ \t]+)(\*?(?:\[([ABCD])\]|([ABCD])\s*[\.\):\-]))[ \t]+/g;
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
  const trimmed = rawText.trim();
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

  // Split optional separate answer key section near the end
  const answerHeadingRegex =
    /(?:^|\n)\s*(?:#+\s*)?(?:BẢNG\s+ĐÁP\s+ÁN|ĐÁP\s+ÁN\s*(?:&|VÀ)?\s*(?:LỜI\s+GIẢI|HƯỚNG\s+DẪN)?|ĐÁP\s+ÁN|ANSWER\s+KEY|KEY)\s*[:\-]?\s*(?:\n|$)/i;
  const headingMatch = answerHeadingRegex.exec(trimmed);

  let questionsBody = trimmed;
  let answerSection = '';
  if (headingMatch && headingMatch.index > 20) {
    questionsBody = trimmed.slice(0, headingMatch.index).trim();
    answerSection = trimmed.slice(headingMatch.index + headingMatch[0].length).trim();
  }

  const bottomKeyMap = extractBottomAnswerKey(answerSection);

  // Split into question blocks using Câu X / Bài X / Question X / numeric 1.
  const qHeaderRegex = /(?:^|\n)\s*(?:(?:Câu|Bài|Question)\s+(\d{1,3})\s*[:\.\-\)]?|(\d{1,3})\s*[\.\)])\s+/gi;
  const markers: Array<{ index: number; end: number; num: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = qHeaderRegex.exec(questionsBody)) !== null) {
    const num = Number(m[1] ?? m[2]);
    markers.push({
      index: m.index,
      end: m.index + m[0].length,
      num,
    });
  }

  const questions: QuizQuestion[] = [];
  const warnings: string[] = [];

  if (markers.length === 0) {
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

  for (let i = 0; i < markers.length; i++) {
    const current = markers[i];
    const next = markers[i + 1];
    const blockRaw = questionsBody.slice(current.end, next ? next.index : undefined).trim();
    if (!blockRaw) continue;

    const keyFromBottom = bottomKeyMap.get(current.num);

    // Extract inline explanation if present
    let blockWithoutExpl = blockRaw;
    let explanation: string | undefined = keyFromBottom?.explanation;
    const explMatch = blockRaw.match(/(?:^|\n)\s*(?:Giải thích|Lời giải|Hướng dẫn(?:\s+giải)?)\s*[:\-]\s*([\s\S]+)$/i);
    if (explMatch && explMatch.index !== undefined) {
      explanation = explMatch[1].trim();
      blockWithoutExpl = blockRaw.slice(0, explMatch.index).trim();
    }

    // Extract inline answer marker like "Đáp án: B" or "ĐA: Đ-S-Đ-S" or "Đáp số: 24,5"
    let inlineAnswerRaw: string | undefined;
    const inlineAnsMatch = blockWithoutExpl.match(
      /(?:^|\n)\s*(?:Đáp\s*án(?:\s*đúng)?|ĐA|Đáp\s*số|Trả\s*lời|Answer)\s*[:\-]\s*([^\n]+)$/im
    );
    if (inlineAnsMatch && inlineAnsMatch.index !== undefined) {
      inlineAnswerRaw = inlineAnsMatch[1].trim();
      blockWithoutExpl =
        (
          blockWithoutExpl.slice(0, inlineAnsMatch.index) +
          blockWithoutExpl.slice(inlineAnsMatch.index + inlineAnsMatch[0].length)
        ).trim();
    }

    const lines = splitInlineMcqOptions(blockWithoutExpl)
      .map((l) => l.trim())
      .filter(Boolean);

    // Detect MCQ options A. / B. / C. / D. (with optional leading * or [x])
    const mcqOptions: McqOption[] = [];
    let starredOption: OptionLabel | undefined;
    const promptLinesMcq: string[] = [];

    // Detect True/False sub-items a) / b) / c) / d)
    const tfSubItems: TrueFalseSubItem[] = [];
    const promptLinesTf: string[] = [];

    for (const line of lines) {
      const optMatch = line.match(/^(\*)?\s*(?:\[([ABCD])\]|([ABCD])\s*[\.\):\-])\s*(.+)$/);
      if (optMatch) {
        const isStarred = Boolean(optMatch[1]);
        const label = (optMatch[2] ?? optMatch[3]).toUpperCase() as OptionLabel;
        const alreadyHasLabel = mcqOptions.some((o) => o.label === label);
        const validStartOrSequence =
          label === 'A' ||
          (label === 'B' && mcqOptions.some((o) => o.label === 'A')) ||
          (label === 'C' && mcqOptions.some((o) => o.label === 'B')) ||
          (label === 'D' && mcqOptions.some((o) => o.label === 'C'));

        if (!alreadyHasLabel && validStartOrSequence) {
          let text = optMatch[4].trim();
          if (text.endsWith('*')) {
            text = text.slice(0, -1).trim();
            starredOption = label;
          }
          if (isStarred) starredOption = label;
          mcqOptions.push({ label, text });
          continue;
        }
      }

      const subMatch = line.match(/^([abcd])\s*[\)\.\:\-]\s*(.+)$/i);
      if (subMatch && line[0] === line[0].toLowerCase()) {
        const label = subMatch[1].toLowerCase() as SubItemLabel;
        const alreadyHasSub = tfSubItems.some((s) => s.label === label);
        const validSubSequence =
          label === 'a' ||
          (label === 'b' && tfSubItems.some((s) => s.label === 'a')) ||
          (label === 'c' && tfSubItems.some((s) => s.label === 'b')) ||
          (label === 'd' && tfSubItems.some((s) => s.label === 'c'));

        if (!alreadyHasSub && validSubSequence) {
          let text = subMatch[2].trim();
          let inlineBool: boolean | undefined;
          const tailBoolMatch = text.match(/\((Đúng|Sai|Đ|S|True|False)\)\s*$/i);
          if (tailBoolMatch) {
            const token = tailBoolMatch[1].toUpperCase();
            inlineBool = token === 'ĐÚNG' || token === 'Đ' || token === 'TRUE';
            text = text.slice(0, tailBoolMatch.index).trim();
          }
          tfSubItems.push({
            label,
            text,
            isTrue: inlineBool ?? true,
          });
          continue;
        }
      }

      if (mcqOptions.length === 0 && tfSubItems.length === 0) {
        promptLinesMcq.push(line);
        promptLinesTf.push(line);
      } else if (mcqOptions.length > 0) {
        // Continuation of last MCQ option
        mcqOptions[mcqOptions.length - 1].text += ' ' + line;
      } else if (tfSubItems.length > 0) {
        tfSubItems[tfSubItems.length - 1].text += ' ' + line;
      }
    }

    const promptText = promptLinesMcq.join(' ').trim();
    if (!promptText) continue;

    let qType: QuestionType = 'mcq';
    if (tfSubItems.length >= 2) {
      qType = 'true_false';
    } else if (mcqOptions.length < 2) {
      qType = 'short_answer';
    }

    const subject = detectSubjectFromText(promptText);

    if (qType === 'mcq') {
      let correctOption: OptionLabel | undefined = starredOption;
      if (!correctOption && inlineAnswerRaw) {
        const mAns = inlineAnswerRaw.match(/^([ABCD])\b/i);
        if (mAns) correctOption = mAns[1].toUpperCase() as OptionLabel;
      }
      if (!correctOption && keyFromBottom?.mcq) {
        correctOption = keyFromBottom.mcq;
      }
      if (!correctOption) {
        correctOption = 'A';
        warnings.push(`Câu ${current.num}: chưa thấy đáp án đúng, tạm đặt là A (bạn có thể chỉnh lại trước khi thi).`);
      }

      questions.push({
        id: makeId(i),
        type: 'mcq',
        prompt: promptText,
        options: mcqOptions,
        correctOption,
        explanation,
        subject,
      });
    } else if (qType === 'true_false') {
      const tfSeq =
        (inlineAnswerRaw ? parseTrueFalseSequence(inlineAnswerRaw) : null) ??
        keyFromBottom?.tf ??
        null;

      const resolvedSubs = tfSubItems.map((sub, sIdx) => ({
        ...sub,
        isTrue: tfSeq && tfSeq[sIdx] !== undefined ? tfSeq[sIdx] : sub.isTrue,
      }));

      if (!tfSeq && !blockRaw.match(/\((Đúng|Sai|Đ|S)\)/i)) {
        warnings.push(`Câu ${current.num} (Đúng/Sai): chưa thấy bảng Đ/S rõ ràng, hãy kiểm tra lại 4 ý.`);
      }

      questions.push({
        id: makeId(i),
        type: 'true_false',
        prompt: promptText,
        subItems: resolvedSubs,
        explanation,
        subject,
      });
    } else {
      const shortAns = inlineAnswerRaw ?? keyFromBottom?.short ?? '';
      if (!shortAns) {
        warnings.push(`Câu ${current.num} (Trả lời ngắn): chưa có đáp số.`);
      }
      questions.push({
        id: makeId(i),
        type: 'short_answer',
        prompt: promptText,
        correctAnswerText: shortAns || 'Chưa cập nhật',
        explanation,
        subject,
      });
    }
  }

  if (questions.length === 0) {
    warnings.push('Không trích xuất được câu hỏi hợp lệ nào.');
  }

  return {
    title: defaultTitle,
    subject: detectSubjectFromText(questions.map((q) => q.prompt).join(' ')),
    questions,
    warnings,
    formatDetected: 'text',
  };
}
