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

test('ignores bolded labels when all four options are bold', () => {
  const html = `
    <p>Câu 1: Chất nào là kim loại?</p>
    <p><strong>A.</strong> Natri <strong>B.</strong> Clo <strong>C.</strong> Lưu huỳnh <strong>D.</strong> Brom</p>
    <p>Câu 2: Đơn phân của ADN?</p>
    <p>A. Nucleotide</p><p><strong>B. Amino acid</strong></p><p>C. Glucose</p><p>D. Glycerol</p>
  `;
  const text = preprocessDocxHtml(html);
  assert.ok(!text.includes('*A.'));
  assert.ok(!text.includes('*D.'));
  assert.ok(text.includes('*B. Amino acid'));
});

test('keeps data tables in the middle of an exam as plain text', () => {
  const html = `
    <p>Câu 1: Cho bảng số liệu:</p>
    <table>
      <tr><td>1</td><td>0,5</td></tr>
      <tr><td>2</td><td>1,5</td></tr>
    </table>
    <p>A. 1</p><p>B. 2</p><p>C. 3</p><p>D. 4</p>
    <p>Câu 2: Tiếp theo?</p>
    <p>A. a</p><p>B. b</p><p>C. c</p><p>D. d</p>
  `;
  const text = preprocessDocxHtml(html);
  assert.ok(!text.includes('BẢNG ĐÁP ÁN'));
  assert.equal(parseQuizText(text, 'x').questions.length, 2);
});

test('prioritizes highlighted (<mark>) option over all-bold labels in Word HTML', () => {
  const html = `
    <p>Câu 1: Monome tạo nên tinh bột là:</p>
    <p><strong>A. Fructose</strong></p>
    <p><strong><mark>B. alpha-glucose</mark></strong></p>
    <p><strong>C. beta-glucose</strong></p>
    <p><strong>D. Saccharose</strong></p>
  `;
  const text = preprocessDocxHtml(html);
  const parsed = parseQuizText(text, 'Word Highlight');
  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0].correctOption, 'B');
});

test('does not corrupt underlined Vietnamese words or block bold answer detection, and guards invalid entities', () => {
  const html = `
    <p>Câu 1: Phát biểu <u>chính xác</u> nhất về <u>axit</u> <u>duy nhất</u> chứa liên kết <u>A-T</u> và <u>D-glucose</u> &#99999999; &#xFFFFFF;:</p>
    <p>A. Phương án một</p>
    <p><strong>B. Phương án hai</strong></p>
    <p>C. Phương án ba</p>
    <p>D. Phương án bốn</p>
    <p>Câu 2: Chỉ gạch chân chữ cái đáp án?</p>
    <p>A. Sai</p>
    <p><u>C</u>. Đúng</p>
    <p>B. Sai nữa</p>
    <p>D. Cuối</p>
  `;
  const text = preprocessDocxHtml(html);
  assert.ok(!text.includes('*chính xác'));
  assert.ok(!text.includes('*axit'));
  assert.ok(!text.includes('*duy nhất'));
  assert.ok(!text.includes('*A-T'));
  assert.ok(!text.includes('*D-glucose'));
  assert.ok(text.includes('*B. Phương án hai'));
  assert.ok(text.includes('*C. Đúng'));
  const parsed = parseQuizText(text, 'Word Underline Guard');
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].correctOption, 'B');
});

test('extracts single-cell English THPT answer grid (1. C | 2. D) and preserves passage <u> underlines', () => {
  const html = `
    <p>Read the passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 2.</p>
    <p>The opportunity cost amounts to the net gain <u>relinquished</u> when resources are diverted.</p>
    <p>Question 1. The word <u>relinquished</u> is closest in meaning to ______.</p>
    <p>A. made up</p><p>B. given up</p><p>C. filled up</p><p>D. ended up</p>
    <p>Question 2. Which option is correct?</p>
    <p>A. First</p><p>B. Second</p><p>C. Third</p><p>D. Fourth</p>
    <p>ĐÁP ÁN CHÍNH THỨC</p>
    <table>
      <tr><td>1. B</td><td>2. D</td></tr>
    </table>
  `;
  const text = preprocessDocxHtml(html);
  assert.ok(text.includes('<u>relinquished</u>'));
  assert.ok(text.includes('1.B 2.D'));
  const parsed = parseQuizText(text, 'Đề Tiếng Anh Word');
  assert.equal(parsed.subject, 'Tiếng Anh');
  assert.equal(parsed.questions.length, 2);
  assert.ok(parsed.questions[0].passage?.includes('<u>relinquished</u>'));
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(parsed.questions[1].correctOption, 'D');
});
