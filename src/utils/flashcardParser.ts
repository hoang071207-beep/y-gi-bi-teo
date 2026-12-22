import type { Subject } from '../types/study';

export interface ParsedBulkFlashcard {
  subject: Subject;
  front: string;
  back: string;
}

export interface BulkFlashcardParseResult {
  items: ParsedBulkFlashcard[];
  skippedLines: number;
}

/**
 * Parses lines formatted as "Mặt trước | Mặt sau" into flashcard drafts.
 * Blank lines are ignored; non-empty lines missing "|" or with empty sides are counted as skipped.
 */
export function parseBulkFlashcards(
  rawText: string,
  defaultSubject: Subject
): BulkFlashcardParseResult {
  const lines = rawText.split(/\r?\n/);
  const items: ParsedBulkFlashcard[] = [];
  let skippedLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const pipeIndex = line.indexOf('|');
    if (pipeIndex === -1) {
      skippedLines++;
      continue;
    }

    const front = line.slice(0, pipeIndex).trim();
    const back = line.slice(pipeIndex + 1).trim();
    if (!front || !back) {
      skippedLines++;
      continue;
    }

    items.push({
      subject: defaultSubject,
      front,
      back,
    });
  }

  return { items, skippedLines };
}
