const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  ndash: '–',
  mdash: '—',
  minus: '−',
  times: '×',
  divide: '÷',
  plusmn: '±',
  le: '≤',
  ge: '≥',
  ne: '≠',
  deg: '°',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  Delta: 'Δ',
};

function safeCodePoint(num: number, fallback: string): string {
  return Number.isInteger(num) && num >= 0 && num <= 0x10ffff
    ? String.fromCodePoint(num)
    : fallback;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (full, hex) => safeCodePoint(parseInt(hex, 16), full))
    .replace(/&#(\d+);/g, (full, code) => safeCodePoint(Number(code), full))
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name] ?? full);
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

const ANSWER_TOKEN = '(?:[ABCD]|[ĐDSTF]|Đúng|Sai|True|False)';
const ANSWER_CELL_REGEX = new RegExp(
  `^${ANSWER_TOKEN}(?:\\s*[-–,/|]\\s*${ANSWER_TOKEN})*$`,
  'i'
);

/** True if nothing but tags/whitespace/other tables follows `rest`. */
function isAtDocumentEnd(rest: string): boolean {
  const withoutTables = rest.replace(/<table[\s\S]*?<\/table>/gi, '');
  return stripTags(withoutTables).length === 0;
}

/**
 * Converts HTML produced by `mammoth.convertToHtml` from a `.docx` exam file
 * into clean text ready for `parseQuizText()`:
 * - Detects underlined or bolded option markers like `<u>A. ...</u>` or `<strong>A.</strong>` -> `*A.`
 *   (only when exactly ONE option of a question is emphasised; all-bold labels are ignored)
 * - Converts Word answer tables into key pairs (`1.A 2.B ...`) only when the answer cells look like
 *   answers (A-D, Đ/S) or the table sits at the end of the document; data tables stay as plain text.
 */
export function preprocessDocxHtml(html: string): string {
  let working = html;

  // 1. Convert Word tables into answer-key lines when cells look like question-number + answer pairs
  working = working.replace(/<table[\s\S]*?<\/table>/gi, (tableHtml, offset: number, whole: string) => {
    const rows = [...tableHtml.matchAll(/<tr[\s\S]*?<\/tr>/gi)];
    if (rows.length === 0) return '';

    const extractedLines: string[] = [];
    const answerCells: string[] = [];
    const tableGrid: string[][] = rows.map((rowMatch) =>
      [...rowMatch[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
        stripTags(cell[1])
      )
    );

    // Case A: Vertical or horizontal pairs within each row (e.g. ["1", "A", "2", "B"] or ["Câu 1", "A"])
    for (const cells of tableGrid) {
      const pairsInRow: string[] = [];
      for (let i = 0; i < cells.length - 1; i++) {
        const numMatch = cells[i].match(/^(?:Câu\s*)?(\d{1,3})\s*[\.\):]?$/i);
        const ansCell = cells[i + 1]?.trim();
        if (numMatch && ansCell && /^[ABCD]$/i.test(ansCell)) {
          pairsInRow.push(`${numMatch[1]}.${ansCell.toUpperCase()}`);
          answerCells.push(ansCell);
          i++;
        } else if (numMatch && ansCell && cells.length === 2) {
          pairsInRow.push(`Câu ${numMatch[1]}: ${ansCell}`);
          answerCells.push(ansCell);
          i++;
        }
      }
      if (pairsInRow.length > 0) {
        extractedLines.push(pairsInRow.join(' '));
      }
    }

    // Case B: Horizontal 2-row table where row 0 is question numbers ("Câu | 1 | 2 | 3") and row 1 is answers ("Chọn | A | C | D" or short answers)
    if (extractedLines.length === 0 && tableGrid.length >= 2) {
      // Case D (checked before Case B): Official 2025 THPT True/False 5-row grid:
      // Row 0: Câu | 1 | 2 | 3 | 4
      // Row 1: a)  | Đ | S | Đ | S
      // Row 2: b)  | S | Đ | Đ | Đ
      // Row 3: c)  | Đ | Đ | S | S
      // Row 4: d)  | S | S | Đ | Đ
      for (let r = 0; r <= tableGrid.length - 5; r++) {
        const headRow = tableGrid[r];
        const subRows = [tableGrid[r + 1], tableGrid[r + 2], tableGrid[r + 3], tableGrid[r + 4]];
        const subLabelsOk =
          /^a[.):]?$/i.test(subRows[0]?.[0]?.trim() ?? '') &&
          /^b[.):]?$/i.test(subRows[1]?.[0]?.trim() ?? '') &&
          /^c[.):]?$/i.test(subRows[2]?.[0]?.trim() ?? '') &&
          /^d[.):]?$/i.test(subRows[3]?.[0]?.trim() ?? '');
        if (!subLabelsOk) continue;

        let matchedCols = 0;
        for (let c = 1; c < headRow.length; c++) {
          const numMatch = headRow[c]?.match(/^(?:(?:Câu|Question)\s*)?(\d{1,3})\s*[\.\):]?$/i);
          if (!numMatch) continue;
          const vals = subRows.map((row) => (row[c] ?? '').trim());
          if (vals.every((v) => /^(?:Đ|S|D|T|F|Đúng|Sai|True|False)$/iu.test(v))) {
            extractedLines.push(`Câu ${numMatch[1]}: ${vals.join('-')}`);
            answerCells.push(...vals);
            matchedCols += 1;
          }
        }
        if (matchedCols > 0) r += 4;
      }
    }

    if (extractedLines.length === 0 && tableGrid.length >= 2) {
      for (let r = 0; r < tableGrid.length - 1; r += 2) {
        const numsRow = tableGrid[r];
        const ansRow = tableGrid[r + 1];
        const pairs: string[] = [];
        for (let c = 0; c < Math.min(numsRow.length, ansRow.length); c++) {
          const numMatch = numsRow[c].match(/^(?:(?:Câu|Question)\s*)?(\d{1,3})\s*[\.\):]?$/i);
          const ansCell = ansRow[c].trim();
          if (numMatch && /^[ABCD]$/i.test(ansCell)) {
            pairs.push(`${numMatch[1]}.${ansCell.toUpperCase()}`);
            answerCells.push(ansCell);
          } else if (
            numMatch &&
            ansCell &&
            !/^(?:Câu|Đáp án|Chọn|STT|Mã đề|Ý)$/i.test(ansCell)
          ) {
            pairs.push(`Câu ${numMatch[1]}: ${ansCell}`);
            answerCells.push(ansCell);
          }
        }
        if (pairs.length > 0) {
          extractedLines.push(pairs.join(' '));
        }
      }
    }

    // Case C: Single-cell "1. C" / "Câu 1: A" answer grid (e.g. THPT English "ĐÁP ÁN CHÍNH THỨC")
    if (extractedLines.length === 0) {
      for (const cells of tableGrid) {
        const pairsInRow: string[] = [];
        for (const cell of cells) {
          const singleCellMatch = cell.match(/^(?:(?:Câu|Question)\s*)?(\d{1,3})\s*[\.\):\-]\s*([ABCD])$/i);
          if (singleCellMatch) {
            const ans = singleCellMatch[2].toUpperCase();
            pairsInRow.push(`${singleCellMatch[1]}.${ans}`);
            answerCells.push(ans);
          }
        }
        if (pairsInRow.length > 0) {
          extractedLines.push(pairsInRow.join(' '));
        }
      }
    }

    const looksLikeAnswers =
      answerCells.length > 0 && answerCells.every((cell) => ANSWER_CELL_REGEX.test(cell));
    const atEnd = isAtDocumentEnd(whole.slice(offset + tableHtml.length));

    if (extractedLines.length > 0 && (looksLikeAnswers || atEnd)) {
      return `\nBẢNG ĐÁP ÁN\n${extractedLines.join('\n')}\n`;
    }
    return '\n' + tableGrid.map((row) => row.join(' ')).join('\n') + '\n';
  });

  // 2. Preserve highlighted (<mark>), underlined (<u>), or bolded (<strong>/<b>) option prefixes.
  //    Priority per question segment: unique <mark> (Word highlight) -> unique <u> (underline) -> unique <strong>/<b>.
  //    Strictly require an option-marker boundary (punctuation or closing tag + punctuation) and uppercase A-D
  //    so emphasized Vietnamese words like <u>chính xác</u> or <u>axit</u> are never corrupted.
  working = working
    .replace(/<(?:strong|b)\b[^>]*>\s*(<(?:u|mark)\b[^>]*>[\s\S]*?<\/(?:u|mark)>)\s*<\/(?:strong|b)>/gi, '$1')
    .replace(/<u\b[^>]*>\s*(<mark\b[^>]*>[\s\S]*?<\/mark>)\s*<\/u>/gi, '$1');

  const markUniqueTagInSegment = (segment: string, tagPattern: string): { html: string; marked: boolean } => {
    // Matches either:
    //  a) <tag>A. ... / <tag>A) ... / <tag>A: ... / <tag>A - ... / <tag>Ⓐ...
    //  b) <tag>A</tag>. ... (only the option letter is wrapped, punctuation follows closing tag)
    // Tag names are matched case-insensitively; option letter case is enforced in JS (strict uppercase A-D / circled).
    const re = new RegExp(
      `(<(?:${tagPattern})\\b[^>]*>\\s*)([ⒶⒷⒸⒹABCD](?:\\s*(?:[.)]|:(?=\\s|<)|-(?=\\s|<)))|[ⒶⒷⒸⒹ]|([ABCD])(?=\\s*</(?:${tagPattern})>\\s*(?:[.)]|:(?=\\s|<|$)|-(?=\\s|<|$))))`,
      'giu'
    );

    const validMatches: Array<{ index: number; length: number; openTag: string; optPrefix: string }> = [];
    for (const m of segment.matchAll(re)) {
      const optPrefix = m[2];
      const firstChar = optPrefix[0];
      // Strictly uppercase A-D or circled Ⓐ-Ⓓ so lowercase words ("chính", "axit", "duy") never match
      if (!/[ⒶⒷⒸⒹABCD]/u.test(firstChar)) continue;
      validMatches.push({
        index: m.index ?? 0,
        length: m[0].length,
        openTag: m[1],
        optPrefix,
      });
    }

    if (validMatches.length !== 1) {
      return { html: segment, marked: false };
    }

    const hit = validMatches[0];
    const nextHtml =
      segment.slice(0, hit.index) +
      `${hit.openTag}*${hit.optPrefix}` +
      segment.slice(hit.index + hit.length);
    return { html: nextHtml, marked: true };
  };

  const hasExplicitQuestionHeaders = /(?:Câu|Bài|Question)\s*\d+\b/i.test(working);
  const splitRegex = hasExplicitQuestionHeaders
    ? /(?=(?:Câu|Bài|Question)\s*\d+\b)/gi
    : /(?=<(?:p|div|li)\b[^>]*>\s*(?:<[^>]+>\s*)*\d{1,3}\s*[.)]\s)/gi;

  const segments = working.split(splitRegex);
  working = segments
    .map((segment) => {
      const markRes = markUniqueTagInSegment(segment, 'mark');
      if (markRes.marked) return markRes.html;
      const underlineRes = markUniqueTagInSegment(segment, 'u');
      if (underlineRes.marked) return underlineRes.html;
      const boldRes = markUniqueTagInSegment(segment, 'strong|b');
      return boldRes.html;
    })
    .join('');

  // 3. Turn block-level endings into newlines
  working = working
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n');

  // 3b. For English / reading-comprehension exams, preserve inline <u>...</u> emphasis on words/sentences
  //     inside passages (never on MCQ option markers like *A. or A.).
  const looksLikeReadingExam =
    /(?:read\s+the\s+(?:following\s+)?(?:passage|flyer|leaflet|text)|closest\s+in\s+meaning|opposite\s+in\s+meaning|underlined\s+sentence|refers\s+to|paraphrases)/i.test(
      working
    );
  if (looksLikeReadingExam) {
    working = working.replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, (full, inner: string) => {
      const cleanInner = inner.replace(/<[^>]+>/g, '');
      const trimmedInner = cleanInner.trim();
      if (
        !trimmedInner ||
        trimmedInner.length > 320 ||
        trimmedInner.includes('\n') ||
        /^\*?[ⒶⒷⒸⒹABCD]\s*[.):\-]/u.test(trimmedInner)
      ) {
        return full;
      }
      return `@@U_OPEN@@${cleanInner}@@U_CLOSE@@`;
    });
  }

  // 4. Strip remaining tags, clean Azota/McMix [br]/<g> markers, and normalize line breaks
  const plain = decodeHtmlEntities(working.replace(/<[^>]+>/g, ''))
    .replace(/\[br\]/gi, '\n')
    .replace(/@@U_OPEN@@/g, '<u>')
    .replace(/@@U_CLOSE@@/g, '</u>')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return plain;
}