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
