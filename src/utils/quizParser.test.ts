import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuizText, detectSubjectFromText } from './quizParser';

test('parses inline MCQ, True/False, and Short Answer with explanations', () => {
  const input = `Câu 1: Enzyme nào tổng hợp ADN mới?
A. ADN polymerase
B. ARN polymerase
C. Ligase
D. Helicase
Đáp án: A
Giải thích: ADN polymerase kéo dài mạch mới theo chiều 5'-3'.

Câu 2: Xét các phát biểu về phiên mã:
a) Diễn ra theo nguyên tắc bổ sung.
b) Cần môi trường nội bào cung cấp rNu.
c) Diễn ra trên cả hai mạch khuôn cùng lúc.
d) Chỉ xảy ra trong tế bào chất ở sinh vật nhân thực.
Đáp án: Đ-Đ-S-S

Câu 3: Tổng số nuclêôtit của gen có chiều dài 510 nm là bao nhiêu?
Đáp án: 3000`;

  const result = parseQuizText(input, 'Đề Sinh thử');
  assert.equal(result.questions.length, 3);
  assert.equal(result.questions[0].type, 'mcq');
  assert.equal(result.questions[0].correctOption, 'A');
  assert.match(result.questions[0].explanation ?? '', /ADN polymerase/);

  assert.equal(result.questions[1].type, 'true_false');
  assert.equal(result.questions[1].subItems?.length, 4);
  assert.deepEqual(
    result.questions[1].subItems?.map((s) => s.isTrue),
    [true, true, false, false]
  );

  assert.equal(result.questions[2].type, 'short_answer');
  assert.equal(result.questions[2].correctAnswerText, '3000');
});

test('parses questions with separate bottom BẢNG ĐÁP ÁN block and inline options', () => {
  const input = `Câu 1: Chất nào thuộc ester?
A. CH3COOC2H5 B. CH3COOH C. C2H5OH D. CH3CHO

Câu 2: Axit nào có tính lưỡng tính?
*A. Glycine
B. Acetic acid
C. Formic acid
D. Oxalic acid

Câu 3: Thủy phân hoàn toàn 0,1 mol ester đơn chức thu được bao nhiêu gam muối?
A. 8,2 gam
B. 6,8 gam
C. 9,6 gam
D. 4,1 gam

BẢNG ĐÁP ÁN
1.A 2.A 3.B`;

  const result = parseQuizText(input, 'Đề Hóa');
  assert.equal(result.questions.length, 3);
  assert.equal(result.questions[0].options?.length, 4);
  assert.equal(result.questions[0].correctOption, 'A');
  assert.equal(result.questions[1].correctOption, 'A');
  assert.equal(result.questions[2].correctOption, 'B');
});

test('parses JSON and CSV quiz imports cleanly', () => {
  const jsonInput = JSON.stringify({
    title: 'Đề JSON',
    subject: 'Hóa học',
    questions: [
      {
        prompt: 'Công thức của Glucose là?',
        options: ['C6H12O6', 'C12H22O11', 'C2H5OH', 'CH3COOH'],
        correctOption: 'A',
      },
    ],
  });
  const parsedJson = parseQuizText(jsonInput);
  assert.equal(parsedJson.formatDetected, 'json');
  assert.equal(parsedJson.questions[0].correctOption, 'A');

  const csvInput = `prompt,A,B,C,D,answer,explanation
"Đơn phân của protein là gì?","Amino acid","Nucleotide","Monosaccharide","Acid béo","A","Protein cấu tạo từ amino acid"`;
  const parsedCsv = parseQuizText(csvInput, 'CSV Test');
  assert.equal(parsedCsv.formatDetected, 'csv');
  assert.equal(parsedCsv.questions.length, 1);
  assert.equal(parsedCsv.questions[0].correctOption, 'A');
});

test('detects Khối B subjects from keywords', () => {
  assert.equal(detectSubjectFromText('Quá trình phiên mã và dịch mã ở ribosome'), 'Sinh học');
  assert.equal(detectSubjectFromText('Thủy phân ester trong NaOH thu được muối'), 'Hóa học');
  assert.equal(detectSubjectFromText('Tìm cực trị của hàm số bậc ba và đạo hàm'), 'Toán học');
});

test('does not duplicate or mis-split C or D options when text mentions Vitamin C or D', () => {
  const tricky = `Câu 1: Chất nào sau đây tan tốt trong nước?
A. Vitamin A
B. Vitamin C.
Vai trò chống oxy hóa.
C. Vitamin D.
Hỗ trợ hấp thu canxi.
D. Vitamin E
Đáp án: B`;
  const parsed = parseQuizText(tricky);
  assert.equal(parsed.questions.length, 1);
  assert.deepEqual(
    parsed.questions[0].options?.map((o) => o.label),
    ['A', 'B', 'C', 'D']
  );
  assert.equal(parsed.questions[0].options?.[1].text, 'Vitamin C. Vai trò chống oxy hóa.');
  assert.equal(parsed.questions[0].options?.[2].text, 'Vitamin D. Hỗ trợ hấp thu canxi.');
  assert.equal(parsed.questions[0].correctOption, 'B');
});
