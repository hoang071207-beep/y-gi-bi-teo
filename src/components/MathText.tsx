import React, { useMemo } from 'react';
import katex from 'katex';

interface MathTextProps {
  text?: string | null;
  className?: string;
}

export interface MathSegment {
  type: 'text' | 'inline' | 'display';
  value: string;
}

const CURRENCY_PROSE_RE =
  /^\d+(?:[.,]\d+)?\s*(?:(?:USD|VND|EUR|GBP|CAD|AUD|đô(?:\s+la)?|triệu|nghìn|ngàn|tỷ|tỉ)\b|[\s,;/\-–—(]+(?:đến|tới|để|hoặc|và|cho|mỗi|còn|tức|to|or|and|per)\b|[(\[,;—–\-/]+$)/iu;

function isEscapedAt(str: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function unescapeDollarText(text: string): string {
  if (!text.includes('\\$')) return text;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\' && text[i + 1] === '$' && !isEscapedAt(text, i)) {
      out += '$';
      i += 1;
      continue;
    }
    out += text[i];
  }
  return out;
}

function findUnescapedSequence(input: string, seq: string, from: number, allowNewline: boolean): number {
  let idx = from;
  while (idx < input.length) {
    const found = input.indexOf(seq, idx);
    if (found === -1) return -1;
    if (!allowNewline && input.slice(from, found).includes('\n')) return -1;
    if (!isEscapedAt(input, found)) return found;
    idx = found + 1;
  }
  return -1;
}

export function splitMathSegments(input: string): MathSegment[] {
  if (!input.includes('$') && !input.includes('\\(') && !input.includes('\\[')) {
    return [{ type: 'text', value: input }];
  }

  const segments: MathSegment[] = [];
  const pushText = (raw: string) => {
    if (!raw) return;
    const value = unescapeDollarText(raw);
    const prev = segments[segments.length - 1];
    if (prev && prev.type === 'text') {
      prev.value += value;
    } else {
      segments.push({ type: 'text', value });
    }
  };

  let cursor = 0;
  let textStart = 0;

  while (cursor < input.length) {
    // 1. Display math: $$...$$
    if (input[cursor] === '$' && input[cursor + 1] === '$' && !isEscapedAt(input, cursor)) {
      const closeIdx = findUnescapedSequence(input, '$$', cursor + 2, true);
      if (closeIdx > cursor + 2) {
        pushText(input.slice(textStart, cursor));
        segments.push({ type: 'display', value: input.slice(cursor + 2, closeIdx) });
        cursor = closeIdx + 2;
        textStart = cursor;
        continue;
      }
      cursor += 2;
      continue;
    }

    // 2. Display math: \[...\]
    if (input[cursor] === '\\' && input[cursor + 1] === '[' && !isEscapedAt(input, cursor)) {
      const closeIdx = findUnescapedSequence(input, '\\]', cursor + 2, true);
      if (closeIdx > cursor + 2) {
        pushText(input.slice(textStart, cursor));
        segments.push({ type: 'display', value: input.slice(cursor + 2, closeIdx) });
        cursor = closeIdx + 2;
        textStart = cursor;
        continue;
      }
      cursor += 2;
      continue;
    }

    // 3. Inline math: \(...\)
    if (input[cursor] === '\\' && input[cursor + 1] === '(' && !isEscapedAt(input, cursor)) {
      const closeIdx = findUnescapedSequence(input, '\\)', cursor + 2, true);
      if (closeIdx > cursor + 2) {
        pushText(input.slice(textStart, cursor));
        segments.push({ type: 'inline', value: input.slice(cursor + 2, closeIdx) });
        cursor = closeIdx + 2;
        textStart = cursor;
        continue;
      }
      cursor += 2;
      continue;
    }

    // 4. Inline math: $...$
    if (input[cursor] === '$' && input[cursor + 1] !== '$' && !isEscapedAt(input, cursor)) {
      const nextCh = input[cursor + 1];
      if (nextCh && !/\s/.test(nextCh)) {
        const closeIdx = findUnescapedSequence(input, '$', cursor + 1, false);
        if (closeIdx > cursor + 1) {
          const inner = input.slice(cursor + 1, closeIdx);
          const endsWithSpace = /\s$/.test(inner);
          const charAfterClose = input[closeIdx + 1] ?? '';
          const followedByDigit = /\d/.test(charAfterClose);
          const looksLikeCurrencyProse =
            followedByDigit || CURRENCY_PROSE_RE.test(inner.trim());

          if (!endsWithSpace && !looksLikeCurrencyProse) {
            pushText(input.slice(textStart, cursor));
            segments.push({ type: 'inline', value: inner });
            cursor = closeIdx + 1;
            textStart = cursor;
            continue;
          }
          if (looksLikeCurrencyProse) {
            // Skip past both currency `$` markers (e.g. "$5-$10" or "$5 ($10)")
            cursor = closeIdx + 1;
            continue;
          }
        }
      }
    }

    cursor += 1;
  }

  if (textStart < input.length) {
    pushText(input.slice(textStart));
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: unescapeDollarText(input) }];
}

const INLINE_RICH_SOURCE = '<u>([\\s\\S]+?)<\\/u>|\\*\\*([^*\\n]+?)\\*\\*';

function renderFormattedPlainText(text: string, keyPrefix: string): React.ReactNode {
  if (!text.includes('<u>') && !text.includes('<U>') && !text.includes('**')) {
    return text;
  }
  const re = new RegExp(INLINE_RICH_SOURCE, 'gi');
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let matchIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIndex) {
      nodes.push(text.slice(lastIndex, m.index));
    }
    if (m[1] !== undefined) {
      nodes.push(
        <u
          key={`${keyPrefix}-u-${matchIdx}`}
          className="font-semibold underline decoration-2 underline-offset-2"
        >
          {renderFormattedPlainText(m[1], `${keyPrefix}-u-${matchIdx}`)}
        </u>
      );
    } else if (m[2] !== undefined) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${matchIdx}`} className="font-semibold">
          {renderFormattedPlainText(m[2], `${keyPrefix}-b-${matchIdx}`)}
        </strong>
      );
    }
    lastIndex = m.index + m[0].length;
    matchIdx += 1;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : text;
}

export const MathText: React.FC<MathTextProps> = ({ text, className }) => {
  const safeText = typeof text === 'string' ? text : String(text ?? '');
  const segments = useMemo(() => splitMathSegments(safeText), [safeText]);

  if (segments.length === 1 && segments[0].type === 'text') {
    return <span className={className}>{renderFormattedPlainText(segments[0].value, 's0')}</span>;
  }

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return (
            <React.Fragment key={idx}>
              {renderFormattedPlainText(seg.value, `s${idx}`)}
            </React.Fragment>
          );
        }
        try {
          const html = katex.renderToString(seg.value, {
            displayMode: seg.type === 'display',
            throwOnError: false,
            strict: false,
          });
          return (
            <span
              key={idx}
              className={seg.type === 'display' ? 'block my-1.5 overflow-x-auto' : 'inline'}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
        }
      })}
    </span>
  );
};
