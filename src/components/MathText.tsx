import React, { useMemo } from 'react';
import katex from 'katex';

interface MathTextProps {
  text?: string | null;
  className?: string;
}

interface Segment {
  type: 'text' | 'inline' | 'display';
  value: string;
}

const CURRENCY_PROSE_RE = /^\d+(?:[.,]\d+)?(?:\s+\p{L}|$)/u;

function splitMathSegments(input: string): Segment[] {
  if (!input.includes('$') && !input.includes('\\(') && !input.includes('\\[')) {
    return [{ type: 'text', value: input }];
  }

  const segments: Segment[] = [];
  const regex =
    /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    // Ignore everyday currency amounts like "$5 đến $10"
    if (match[4] !== undefined && CURRENCY_PROSE_RE.test(match[4].trim())) {
      continue;
    }

    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        value: input.slice(lastIndex, match.index),
      });
    }
    if (match[1] !== undefined) {
      segments.push({ type: 'display', value: match[1] });
    } else if (match[2] !== undefined) {
      segments.push({ type: 'display', value: match[2] });
    } else if (match[3] !== undefined) {
      segments.push({ type: 'inline', value: match[3] });
    } else if (match[4] !== undefined) {
      segments.push({ type: 'inline', value: match[4] });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    segments.push({ type: 'text', value: input.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: input }];
}

export const MathText: React.FC<MathTextProps> = ({ text, className }) => {
  const safeText = typeof text === 'string' ? text : String(text ?? '');
  const segments = useMemo(() => splitMathSegments(safeText), [safeText]);

  if (segments.length === 1 && segments[0].type === 'text') {
    return <span className={className}>{safeText}</span>;
  }

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.type === 'text') {
          return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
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
