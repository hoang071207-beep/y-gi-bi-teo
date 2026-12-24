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

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code)))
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

    // Case B: Horizontal 2-row table where row 0 is question numbers ("1 | 2 | 3") and row 1 is answers ("A | C | D")
    if (extractedLines.length === 0 && tableGrid.length >= 2) {
      for (let r = 0; r < tableGrid.length - 1; r += 2) {
        const numsRow = tableGrid[r];
        const ansRow = tableGrid[r + 1];
        const pairs: string[] = [];
        for (let c = 0; c < Math.min(numsRow.length, ansRow.length); c++) {
          const numMatch = numsRow[c].match(/^(?:Câu\s*)?(\d{1,3})\s*[\.\):]?$/i);
          const ansCell = ansRow[c].trim();
          if (numMatch && /^[ABCD]$/i.test(ansCell)) {
            pairs.push(`${numMatch[1]}.${ansCell.toUpperCase()}`);
            answerCells.push(ansCell);
          } else if (numMatch && ansCell && !/^(?:Câu|Đáp án|STT)/i.test(ansCell)) {
            pairs.push(`Câu ${numMatch[1]}: ${ansCell}`);
            answerCells.push(ansCell);
          }
        }
        if (pairs.length > 0) {
          extractedLines.push(pairs.join(' '));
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
  //    Priority: unique <mark> (Word highlight) -> unique <u> (underline) -> unique <strong>/<b>.
  working = working
    .replace(/<(?:strong|b)\b[^>]*>\s*(<(?:u|mark)\b[^>]*>[\s\S]*?<\/(?:u|mark)>)\s*<\/(?:strong|b)>/gi, '$1')
    .replace(/<u\b[^>]*>\s*(<mark\b[^>]*>[\s\S]*?<\/mark>)\s*<\/u>/gi, '$1');

  const markEmphasisRegex = (tagPattern: string) => {
    const re = new RegExp(`(Câu\\s*\\d+)|<(${tagPattern})\\b[^>]*>\\s*([ⒶⒷⒸⒹABCD](?:\\s*[.\\):\\-])?)`, 'giu');
    const marks: { group: number }[] = [];
    {
      let group = 0;
      let lastLetter = '';
      for (const m of working.matchAll(re)) {
        if (m[1]) {
          group++;
          lastLetter = '';
          continue;
        }
        const rawChar = m[3][0];
        const letter = ({ 'Ⓐ': 'A', 'Ⓑ': 'B', 'Ⓒ': 'C', 'Ⓓ': 'D' }[rawChar] ?? rawChar).toUpperCase();
        if (lastLetter && letter <= lastLetter) group++;
        lastLetter = letter;
        marks.push({ group });
      }
    }
    const sizes = new Map<number, number>();
    for (const mk of marks) sizes.set(mk.group, (sizes.get(mk.group) ?? 0) + 1);
    const uniqueGroups = new Set<number>();
    let idx = 0;
    working = working.replace(re, (full, _header, tag, optPrefix) => {
      if (!optPrefix) return full;
      const mk = marks[idx++];
      if ((sizes.get(mk.group) ?? 0) === 1) {
        uniqueGroups.add(mk.group);
        return `<${tag}>*${optPrefix}`;
      }
      return full;
    });
    return uniqueGroups;
  };

  const groupsWithUniqueHighlight = markEmphasisRegex('mark');
  const groupsWithUniqueUnderline = markEmphasisRegex('u');

  const markerRegex = /(Câu\s*\d+)|<(strong|b)\b[^>]*>\s*([ABCD]\s*[\.\):\-])/gi;
  const markers: { letter: string; group: number }[] = [];
  {
    let group = 0;
    let lastLetter = '';
    for (const m of working.matchAll(markerRegex)) {
      if (m[1]) {
        group++;
        lastLetter = '';
        continue;
      }
      const letter = m[3][0].toUpperCase();
      if (lastLetter && letter <= lastLetter) group++;
      lastLetter = letter;
      markers.push({ letter, group });
    }
  }
  const groupSizes = new Map<number, number>();
  for (const mk of markers) groupSizes.set(mk.group, (groupSizes.get(mk.group) ?? 0) + 1);

  let markerIndex = 0;
  working = working.replace(markerRegex, (full, _header, tag, optPrefix) => {
    if (!optPrefix) return full;
    const mk = markers[markerIndex++];
    if (
      (groupSizes.get(mk.group) ?? 0) !== 1 ||
      groupsWithUniqueHighlight.has(mk.group) ||
      groupsWithUniqueUnderline.has(mk.group)
    ) {
      return `<${tag}>${optPrefix}`;
    }
    return `<${tag}>*${optPrefix}`;
  });

  // 3. Turn block-level endings into newlines
  working = working
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n');

  // 4. Strip remaining tags and normalize line breaks
  const plain = decodeHtmlEntities(working.replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return plain;
}