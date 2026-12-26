import assert from 'node:assert/strict';
import test from 'node:test';
import type { QuizQuestion } from '../types/study';
import {
  countMissingAnswers,
  mergeAnswerKeyIntoQuestions,
  parseAnswerKeyText,
} from './answerKeyMerge';

test('parseAnswerKeyText parses MCQ tables, True/False rows, and short answers', () => {
  const raw = `
1.A  2.C  3.B
Câu 4: Đ - S - Đ - S
Câu 5: 12,5
`;
  const entries = parseAnswerKeyText(raw);
  assert.equal(entries.length, 5);
  assert.equal(entries[0].correctOption, 'A');
  assert.equal(entries[1].correctOption, 'C');
  assert.equal(entries[2].correctOption, 'B');
  assert.deepEqual(entries[3].trueFalseMap, { a: true, b: false, c: true, d: false });
  assert.equal(entries[4].correctAnswerText, '12,5');
});

test('mergeAnswerKeyIntoQuestions fills missing answers cleanly by 1-based index', () => {
  const questions: QuizQuestion[] = [
    {
      id: 'q1',
      type: 'mcq',
      subject: 'Sinh học',
      prompt: 'Câu hỏi 1?',
      options: [
        { label: 'A', text: 'Một' },
        { label: 'B', text: 'Hai' },
      ],
    },
    {
      id: 'q2',
      type: 'short_answer',
      subject: 'Toán học',
      prompt: 'Tính 5 + 7,5',
    },
  ];
  assert.equal(countMissingAnswers(questions), 2);

  const entries = parseAnswerKeyText('1.B\nCâu 2: 12,5');
  const merged = mergeAnswerKeyIntoQuestions(questions, entries);
  assert.equal(merged.matchedCount, 2);
  assert.equal(merged.questions[0].correctOption, 'B');
  assert.equal(merged.questions[1].correctAnswerText, '12,5');
  assert.equal(countMissingAnswers(merged.questions), 0);
});

test('parses unaccented-boundary Đ, no-dot MCQ pairs, en-dash and Vietnamese units', () => {
  const entries = parseAnswerKeyText(
    ['1A 2B 3C 4D', '5. Đ – S – Đ – S', '6. a) Đ, b) S, c) Đ, d) Đ', 'Câu 7: 30 phút', 'Câu 8: 8,2 gam'].join('\n')
  );
  const byNum = new Map(entries.map((e) => [e.number, e]));
  assert.equal(byNum.get(1)?.correctOption, 'A');
  assert.equal(byNum.get(4)?.correctOption, 'D');
  assert.deepEqual(byNum.get(5)?.trueFalseMap, { a: true, b: false, c: true, d: false });
  assert.deepEqual(byNum.get(6)?.trueFalseMap, { a: true, b: false, c: true, d: true });
  assert.equal(byNum.get(7)?.correctAnswerText, '30 phút');
  assert.equal(byNum.get(8)?.correctAnswerText, '8,2 gam');
});

test('handles section numbering resets across Phần I and Phần II when merging', () => {
  const entries = parseAnswerKeyText(
    ['PHẦN I', '1. C', '2. A', 'PHẦN II', '1. Đ - S - Đ - S', 'PHẦN III', '1. 24,5'].join('\n')
  );
  const byNum = new Map(entries.map((e) => [e.number, e]));
  assert.equal(byNum.get(1)?.correctOption, 'C');
  assert.equal(byNum.get(2)?.correctOption, 'A');
  assert.deepEqual(byNum.get(3)?.trueFalseMap, { a: true, b: false, c: true, d: false });
  assert.equal(byNum.get(4)?.correctAnswerText, '24,5');
});

test('ignores header identifiers like Đề 1A / Mã đề 101A / Phòng 2B without shifting answer key', () => {
  const raw = [
    'Đáp án Đề 1A',
    'Mã đề 101A - Phòng 2B - Lớp 12A',
    '1. B  2. C  3. D',
  ].join('\n');
  const entries = parseAnswerKeyText(raw);
  assert.equal(entries.length, 3);
  assert.equal(entries[0].number, 1);
  assert.equal(entries[0].correctOption, 'B');
  assert.equal(entries[1].number, 2);
  assert.equal(entries[1].correctOption, 'C');
  assert.equal(entries[2].number, 3);
  assert.equal(entries[2].correctOption, 'D');
});

test('parses full-word True/False lines, English T/F sequences, multi-short-answer lines, and vertical "1 B" keys', () => {
  const raw = [
    '1 B',
    '2 D',
    'Câu 3: Đúng - Sai - Đúng - Sai',
    'Câu 4: T - F - T - F',
    'Câu 5: a-T b-F c-T d-T',
    '6. 12,5  7. -0,25',
  ].join('\n');
  const entries = parseAnswerKeyText(raw);
  const byNum = new Map(entries.map((e) => [e.number, e]));
  assert.equal(byNum.get(1)?.correctOption, 'B');
  assert.equal(byNum.get(2)?.correctOption, 'D');
  assert.deepEqual(byNum.get(3)?.trueFalseMap, { a: true, b: false, c: true, d: false });
  assert.deepEqual(byNum.get(4)?.trueFalseMap, { a: true, b: false, c: true, d: false });
  assert.deepEqual(byNum.get(5)?.trueFalseMap, { a: true, b: false, c: true, d: true });
  assert.equal(byNum.get(6)?.correctAnswerText, '12,5');
  assert.equal(byNum.get(7)?.correctAnswerText, '-0,25');
});
