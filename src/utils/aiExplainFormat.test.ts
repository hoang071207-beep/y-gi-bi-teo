import assert from 'node:assert/strict';
import test from 'node:test';
import type { QuizQuestion } from '../types/study';
import {
  buildOptionsContext,
  parseStructuredExplanation,
  sanitizeAiExplanation,
} from './aiExplainFormat';

test('buildOptionsContext formats MCQ options and True/False subItems', () => {
  const mcq: QuizQuestion = {
    id: 'q1',
    type: 'mcq',
    subject: 'Sinh học',
    prompt: 'Đối tượng Mendel chọn?',
    options: [
      { label: 'A', text: 'Dị hợp' },
      { label: 'B', text: 'Thuần chủng tương phản' },
    ],
    correctOption: 'B',
  };
  assert.equal(buildOptionsContext(mcq), 'A. Dị hợp\nB. Thuần chủng tương phản');

  const tf: QuizQuestion = {
    id: 'q2',
    type: 'true_false',
    subject: 'Hóa học',
    prompt: 'Xét các phát biểu:',
    subItems: [
      { label: 'a', text: 'Na phản ứng với nước', isTrue: true },
      { label: 'b', text: 'Cu tan trong HCl loãng', isTrue: false },
    ],
  };
  assert.equal(
    buildOptionsContext(tf),
    'a) Na phản ứng với nước\nb) Cu tan trong HCl loãng'
  );
});

test('sanitizeAiExplanation strips think tags, greetings, and closing chatter', () => {
  const raw = `<think>reasoning...</think>
Chào bạn, câu hỏi này rất hay!
**Đáp án & Bản chất:** Chọn C vì Mendel dùng bố mẹ thuần chủng.
**Loại trừ đáp án sai:** A, B, D sai vì đời con không đồng tính.
**Mẹo nhớ nhanh:** Mendel luôn bắt đầu từ dòng thuần (P thuần chủng).
Chúc bạn học tốt nhé!`;

  const cleaned = sanitizeAiExplanation(raw);
  assert.ok(!cleaned.includes('Chào bạn'));
  assert.ok(!cleaned.includes('Chúc bạn'));
  assert.ok(!cleaned.includes('<think>'));

  const sections = parseStructuredExplanation(cleaned);
  assert.equal(sections.length, 3);
  assert.equal(sections[0].label, 'Đáp án & Bản chất');
  assert.equal(sections[1].label, 'Loại trừ đáp án sai');
  assert.equal(sections[2].label, 'Mẹo nhớ nhanh');
});

test('sanitizeAiExplanation drops unclosed <think> blocks and orphan </think>', () => {
  assert.equal(sanitizeAiExplanation('Đáp án: A <think>suy nghĩ dở dang'), 'Đáp án: A');
  assert.equal(sanitizeAiExplanation('<think>đang nghĩ mãi mãi'), '');
  assert.equal(sanitizeAiExplanation('lý luận nội bộ</think>Đáp án: B'), 'Đáp án: B');
});

test('parseStructuredExplanation recognizes Markdown headings and numbered section prefixes', () => {
  const raw = `### Đáp án & Bản chất: Chọn A vì lý thuyết chuẩn.
1. **Loại trừ đáp án sai**: B, C, D không đúng bản chất.
2) Mẹo nhớ nhanh: Ghi nhớ quy tắc ngắn.`;
  const sections = parseStructuredExplanation(raw);
  assert.equal(sections.length, 3);
  assert.equal(sections[0].label, 'Đáp án & Bản chất');
  assert.equal(sections[1].label, 'Loại trừ đáp án sai');
  assert.equal(sections[2].label, 'Mẹo nhớ nhanh');
});
