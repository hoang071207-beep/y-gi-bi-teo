import test from 'node:test';
import assert from 'node:assert/strict';
import { preprocessDocxHtml } from './docxHelper';
import { parseQuizText } from './quizParser';

test('detects underlined or bolded MCQ options from Word HTML', () => {
  const html = `
    <p>Câu 1: Enzyme nào nối các đoạn Okazaki?</p>
    <p>A. Helicase</p>
    <p><u>B. Ligase</u></p>
    <p>C. Primase</p>
    <p>D. Topoisomerase</p>
    <p>Câu 2: Đơn phân của ADN là gì?</p>
    <p><strong>A. Nucleotide</strong></p>
    <p>B. Amino acid</p>
    <p>C. Glucose</p>
    <p>D. Glycerol</p>
  `;
  const text = preprocessDocxHtml(html);
  const parsed = parseQuizText(text, 'Đề Word');
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(parsed.questions[1].correctOption, 'A');
});

test('extracts horizontal and vertical answer-key tables from Word HTML', () => {
  const html = `
    <p>Câu 1: Chất nào thuộc disaccharide?</p>
    <p>A. Saccharose</p><p>B. Glucose</p><p>C. Fructose</p><p>D. Tinh bột</p>
    <p>Câu 2: Số nguyên tử C trong phân tử Glycine là?</p>
    <p>A. 1</p><p>B. 2</p><p>C. 3</p><p>D. 4</p>
    <table>
      <tr><td>Câu</td><td>1</td><td>2</td></tr>
      <tr><td>Đáp án</td><td>A</td><td>B</td></tr>
    </table>
  `;
  const text = preprocessDocxHtml(html);
  const parsed = parseQuizText(text, 'Đề Word bảng ngang');
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].correctOption, 'A');
  assert.equal(parsed.questions[1].correctOption, 'B');
});
