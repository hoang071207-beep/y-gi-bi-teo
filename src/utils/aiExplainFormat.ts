import type { QuizQuestion } from '../types/study';

export interface ExplanationSection {
  label?: string;
  body: string;
  lines: string[];
}

export function buildOptionsContext(question: QuizQuestion): string {
  if (question.type === 'mcq' && question.options && question.options.length > 0) {
    return question.options.map((o) => `${o.label}. ${o.text}`).join('\n');
  }
  if (question.type === 'true_false' && question.subItems && question.subItems.length > 0) {
    return question.subItems.map((s) => `${s.label}) ${s.text}`).join('\n');
  }
  return '';
}

export function sanitizeAiExplanation(raw: string): string {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .replace(/<think>[\s\S]*$/i, '')
    .trim();
  const lines = withoutThink
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  while (
    lines.length > 1 &&
    /^(chào|xin chào|dưới đây|đây là|câu hỏi này|tuyệt vời|rất vui|oke|ok\b|chắc chắn)/i.test(
      lines[0].replace(/^\*+/, '')
    )
  ) {
    lines.shift();
  }
  while (
    lines.length > 1 &&
    /^(chúc bạn|hy vọng|nếu bạn cần|hãy hỏi thêm|cố gắng lên)/i.test(
      lines[lines.length - 1].replace(/^\*+/, '')
    )
  ) {
    lines.pop();
  }

  return lines.join('\n').trim();
}

const SECTION_RE =
  /^(?:#{1,6}\s*|\d+\s*[.)]\s*|[-•*]\s*)*(?:\*\*)?\s*(Đáp án\s*&\s*Lời giải chi tiết|Đáp án\s*&\s*Bản chất|Loại trừ đáp án sai|Mẹo nhớ nhanh)\s*(?:\*\*)?\s*:\s*(.*)$/i;

export function parseStructuredExplanation(text: string): ExplanationSection[] {
  const cleaned = sanitizeAiExplanation(text);
  if (!cleaned) return [];

  const rawLines = cleaned.split(/\r?\n/);
  const sections: ExplanationSection[] = [];

  for (const line of rawLines) {
    const match = line.match(SECTION_RE);
    if (match) {
      const inlineBody = match[2].replace(/^\*\*\s*/, '').trim();
      sections.push({
        label: match[1].replace(/\s+/g, ' '),
        body: inlineBody,
        lines: inlineBody ? [inlineBody] : [],
      });
    } else if (sections.length > 0) {
      const prev = sections[sections.length - 1];
      prev.lines.push(line);
      prev.body = prev.lines.join('\n');
    } else {
      sections.push({ body: line, lines: [line] });
    }
  }

  return sections;
}
