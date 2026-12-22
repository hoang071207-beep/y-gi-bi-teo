function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts HTML produced by `mammoth.convertToHtml` from a `.docx` exam file
 * into clean text ready for `parseQuizText()`:
 * - Detects underlined or bolded option markers like `<u>A. ...</u>` or `<strong>A.</strong>` -> `*A.`
 * - Converts Word answer tables (`<table>...</table>`) into clean key pairs (`1.A 2.B ...`)
 */
export function preprocessDocxHtml(html: string): string {
  let working = html;

  // 1. Convert Word tables into answer-key lines when cells look like question-number + answer pairs
  working = working.replace(/<table[\s\S]*?<\/table>/gi, (tableHtml) => {
    const rows = [...tableHtml.matchAll(/<tr[\s\S]*?<\/tr>/gi)];
    if (rows.length === 0) return '';

    const extractedLines: string[] = [];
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
          i++;
        } else if (numMatch && ansCell && cells.length === 2) {
          pairsInRow.push(`Câu ${numMatch[1]}: ${ansCell}`);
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
          } else if (numMatch && ansCell && !/^(?:Câu|Đáp án|STT)/i.test(ansCell)) {
            pairs.push(`Câu ${numMatch[1]}: ${ansCell}`);
          }
        }
        if (pairs.length > 0) {
          extractedLines.push(pairs.join(' '));
        }
      }
    }

    if (extractedLines.length > 0) {
      return `\nBẢNG ĐÁP ÁN\n${extractedLines.join('\n')}\n`;
    }
    return '\n' + tableGrid.map((row) => row.join(' ')).join('\n') + '\n';
  });

  // 2. Preserve underlined or bolded option prefixes like <u>A. ...</u> or <strong>A.</strong>
  working = working.replace(
    /<(u|strong|b)\b[^>]*>\s*([ABCD]\s*[\.\):\-])/gi,
    (_m, tag, optPrefix) => `<${tag}>*${optPrefix}`
  );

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
