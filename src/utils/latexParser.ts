import type {
  McqOption,
  OptionLabel,
  QuizQuestion,
  Subject,
  SubItemLabel,
  TrueFalseSubItem,
} from '../types/study';

const OPTION_LABELS: OptionLabel[] = ['A', 'B', 'C', 'D'];
const SUB_LABELS: SubItemLabel[] = ['a', 'b', 'c', 'd'];

function stripLatexComments(input: string): string {
  return input
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|[^\\])%.*$/, '$1'))
    .join('\n');
}

/**
 * Extracts a balanced `{...}` group starting at or after `fromIndex` (skipping whitespace).
 * Handles arbitrary nested braces such as `\frac{1}{2}`, `$x^{2}$`, `\text{ mol}`.
 */
function readBalancedBrace(
  src: string,
  fromIndex: number
): { content: string; endIndex: number } | null {
  let i = fromIndex;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== '{') return null;

  let depth = 0;
  const contentStart = i + 1;
  for (; i < src.length; i++) {
    if (src[i] === '\\') {
      i += 1; // skip escaped brace \{ or \}
      continue;
    }
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return { content: src.slice(contentStart, i), endIndex: i + 1 };
      }
    }
  }
  return null;
}

function skipOptionalBracketArg(src: string, fromIndex: number): number {
  let i = fromIndex;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== '[') return fromIndex;
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '\\') {
      i += 1;
      continue;
    }
    if (src[i] === '[') depth += 1;
    else if (src[i] === ']') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return fromIndex;
}

function cleanLatexProse(raw: string): string {
  return raw
    .replace(/\\True\b/gi, '')
    .replace(/\\itemchoice\s*\{/g, '- ')
    .replace(/\\textbf\{([^{}]*)\}/g, '**$1**')
    .replace(/\\underline\{([^{}]*)\}/g, '<u>$1</u>')
    .replace(/\\textit\{([^{}]*)\}/g, '$1')
    .replace(/\\\\(?:\s*\[[^\]]*\])?/g, '\n')
    .replace(/\\par\b/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanShortAnsValue(raw: string): string {
  return raw
    .trim()
    .replace(/^\$+/, '')
    .replace(/\$+$/, '')
    .replace(/^\\text\{([^{}]*)\}$/, '$1')
    .trim();
}

export interface LatexParseOutput {
  title: string;
  questions: QuizQuestion[];
  warnings: string[];
}

/**
 * Parses Vietnamese LaTeX `ex_test` exam sources (`\begin{ex}...\end{ex}` or `\begin{bt}...\end{bt}`)
 * supporting `\choice` (MCQ), `\choiceTF` / `\choiceTFt` (True/False 4 items), `\shortans` (short answer),
 * and `\loigiai{...}` explanations while preserving KaTeX `$...$` formulas.
 */
export function parseLatexExTestSource(
  rawText: string,
  defaultTitle: string,
  detectSubject: (text: string) => Subject
): LatexParseOutput | null {
  if (!/\\begin\{(?:ex|bt)\}/i.test(rawText)) {
    return null;
  }

  const stripped = stripLatexComments(rawText);
  const blockRe = /\\begin\{(ex|bt)\}([\s\S]*?)\\end\{\1\}/gi;
  const questions: QuizQuestion[] = [];
  const warnings: string[] = [];
  const docSubjectHint = detectSubject(stripped);

  let match: RegExpExecArray | null;
  let qIdx = 0;

  while ((match = blockRe.exec(stripped)) !== null) {
    let body = match[2].trim();
    if (!body) continue;

    // Strip optional metadata bracket right after \begin{ex}[Mã hóa: 0M1-1]
    if (body.startsWith('[')) {
      const afterMeta = skipOptionalBracketArg(body, 0);
      body = body.slice(afterMeta).trim();
    }

    // Extract optional \loigiai{...}
    let explanation: string | undefined;
    const lgMatch = body.match(/\\loigiai\b/i);
    if (lgMatch && lgMatch.index !== undefined) {
      const lgGroup = readBalancedBrace(body, lgMatch.index + lgMatch[0].length);
      if (lgGroup) {
        explanation = cleanLatexProse(lgGroup.content) || undefined;
        body = (body.slice(0, lgMatch.index) + body.slice(lgGroup.endIndex)).trim();
      }
    }

    // 1. True/False: \choiceTF / \choiceTFt
    const tfCmd = body.match(/\\choiceTF[t]?\b/i);
    if (tfCmd && tfCmd.index !== undefined) {
      const prompt = cleanLatexProse(body.slice(0, tfCmd.index));
      let cursor = skipOptionalBracketArg(body, tfCmd.index + tfCmd[0].length);
      const groups: string[] = [];
      while (groups.length < 8) {
        const g = readBalancedBrace(body, cursor);
        if (!g) break;
        groups.push(g.content);
        cursor = g.endIndex;
      }

      const subItems: TrueFalseSubItem[] = [];
      // Detect paired style: {statement}{\True Đ}{statement}{S}... (8 groups where odd groups are Đ/S)
      const isPairedFlagStyle =
        groups.length >= 4 &&
        groups.length % 2 === 0 &&
        groups
          .filter((_, idx) => idx % 2 === 1)
          .every((flag) => /^(?:\\True\s*)?(?:Đ|S|Đúng|Sai|True|False|T|F)$/iu.test(flag.trim()));

      if (isPairedFlagStyle) {
        for (let i = 0; i < groups.length && subItems.length < 4; i += 2) {
          const stmt = cleanLatexProse(groups[i]);
          const flag = groups[i + 1].trim();
          const isTrue =
            /\\True\b/i.test(flag) || /^(?:Đ|Đúng|True|T)$/iu.test(flag.replace(/\\True\b/gi, '').trim());
          subItems.push({
            label: SUB_LABELS[subItems.length] ?? 'a',
            text: stmt,
            isTrue,
          });
        }
      } else {
        for (let i = 0; i < Math.min(4, groups.length); i++) {
          const rawItem = groups[i];
          const isTrue = /\\True\b/i.test(rawItem);
          subItems.push({
            label: SUB_LABELS[i] ?? 'a',
            text: cleanLatexProse(rawItem),
            isTrue,
          });
        }
      }

      if (prompt && subItems.length >= 2) {
        const qSubj = detectSubject(prompt);
        questions.push({
          id: `tex-q-${Date.now()}-${qIdx + 1}`,
          type: 'true_false',
          prompt,
          subItems,
          explanation,
          subject: qSubj !== 'Khác' ? qSubj : docSubjectHint,
        });
        qIdx += 1;
      }
      continue;
    }

    // 2. Short answer: \shortans[...]{...}
    const saCmd = body.match(/\\shortans\b/i);
    if (saCmd && saCmd.index !== undefined) {
      const prompt = cleanLatexProse(body.slice(0, saCmd.index));
      const cursor = skipOptionalBracketArg(body, saCmd.index + saCmd[0].length);
      const ansGroup = readBalancedBrace(body, cursor);
      const answerText = ansGroup ? cleanShortAnsValue(ansGroup.content) : '';
      if (prompt) {
        const qSubj = detectSubject(prompt);
        questions.push({
          id: `tex-q-${Date.now()}-${qIdx + 1}`,
          type: 'short_answer',
          prompt,
          correctAnswerText: answerText,
          answerMissing: !answerText || undefined,
          explanation,
          subject: qSubj !== 'Khác' ? qSubj : docSubjectHint,
        });
        if (!answerText) {
          warnings.push(`Câu ${qIdx + 1} (LaTeX Trả lời ngắn): chưa có đáp số trong \\shortans{}.`);
        }
        qIdx += 1;
      }
      continue;
    }

    // 3. MCQ: \choice[2] {A}{B}{C}{D}
    const choiceCmd = body.match(/\\choice\b/i);
    if (choiceCmd && choiceCmd.index !== undefined) {
      const prompt = cleanLatexProse(body.slice(0, choiceCmd.index));
      let cursor = skipOptionalBracketArg(body, choiceCmd.index + choiceCmd[0].length);
      const options: McqOption[] = [];
      let correctOption: OptionLabel | undefined;

      for (let i = 0; i < 4; i++) {
        const g = readBalancedBrace(body, cursor);
        if (!g) break;
        const label = OPTION_LABELS[i];
        if (/\\True\b/i.test(g.content)) {
          correctOption = label;
        }
        options.push({
          label,
          text: cleanLatexProse(g.content),
        });
        cursor = g.endIndex;
      }

      if (prompt && options.length >= 2) {
        const qSubj = detectSubject(prompt);
        if (!correctOption) {
          warnings.push(`Câu ${qIdx + 1} (LaTeX): chưa thấy đánh dấu \\True ở đáp án đúng.`);
        }
        questions.push({
          id: `tex-q-${Date.now()}-${qIdx + 1}`,
          type: 'mcq',
          prompt,
          options,
          correctOption,
          answerMissing: !correctOption || undefined,
          explanation,
          subject: qSubj !== 'Khác' ? qSubj : docSubjectHint,
        });
        qIdx += 1;
      }
    }
  }

  if (questions.length === 0) return null;

  const titleMatch = stripped.match(/\\textbf\{([^{}]{6,120})\}|\\Large\s+([^\n{}]{6,120})/);
  const isGeneric =
    !defaultTitle.trim() ||
    defaultTitle.trim() === 'Bài kiểm tra mới' ||
    defaultTitle.trim() === 'Đề ôn tập mới';
  const title =
    !isGeneric
      ? defaultTitle
      : cleanLatexProse(titleMatch?.[1] ?? titleMatch?.[2] ?? '') || defaultTitle;

  return { title, questions, warnings };
}
