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

test('parses lowercase a./*b./c./d. MCQ with ✅, system notes, repeated numbering, and section headers', () => {
  const lawSample = `TỔNG HỢP 151 CÂU HỎI TRẮC NGHIỆM — PHÁP LUẬT ĐẠI CƯƠNG
Bài tập Trắc nghiệm 1 (25 câu)
Câu 1: Theo quan điểm của chủ nghĩa Mac-Lenin thì nguyên nhân chủ yếu làm xuất hiện Nhà nước là:
a. Do có sự phân công lao động trong xã hội
*b. Do có sự phân hóa giai cấp và đấu tranh giai cấp trong xã hội ✅
c. Do con người trong xã hội phải hợp sức lại
d. Do ý chí của con người trong xã hội
Câu 2: Chức năng của Nhà nước
*a. Đối nội và đối ngoại ✅
b. Tổ chức và quản lý nền kinh tế
c. Đảm bảo trật tự an toàn xã hội
d. Thiết lập mối quan hệ ngoại giao
Bài tập Trắc nghiệm 2 (45 câu)
Câu 1: Ngành Luật hiến pháp là:
a. Phương án 1
b. Phương án 2
c. Phương án 3
*d. Cả A, B và C đều đúng ✅ (Đáp án theo hệ thống)`;

  const parsed = parseQuizText(lawSample, 'Đề ôn tập mới');
  assert.equal(parsed.title, 'TỔNG HỢP 151 CÂU HỎI TRẮC NGHIỆM — PHÁP LUẬT ĐẠI CƯƠNG');
  assert.equal(parsed.subject, 'Khác');
  assert.equal(parsed.questions.length, 3);
  assert.equal(parsed.warnings.length, 0);

  assert.equal(parsed.questions[0].type, 'mcq');
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(
    parsed.questions[0].options?.[1].text,
    'Do có sự phân hóa giai cấp và đấu tranh giai cấp trong xã hội'
  );

  assert.equal(parsed.questions[1].type, 'mcq');
  assert.equal(parsed.questions[1].correctOption, 'A');
  assert.equal(parsed.questions[1].options?.[3].text, 'Thiết lập mối quan hệ ngoại giao');
  assert.doesNotMatch(parsed.questions[1].options?.[3].text ?? '', /Bài tập Trắc nghiệm/i);

  assert.equal(parsed.questions[2].type, 'mcq');
  assert.equal(parsed.questions[2].correctOption, 'D');
  assert.equal(parsed.questions[2].options?.[3].text, 'Cả A, B và C đều đúng');
});

test('bottom answer key: lowercase a) Đ rows are not MCQ and words are not T/F', () => {
  const text = [
    'Câu 1: Nhận định nào đúng về enzyme?',
    'A. Một', 'B. Hai', 'C. Ba', 'D. Bốn',
    'Câu 2: Phát biểu',
    'a) x', 'b) y', 'c) z', 'd) w',
    'Câu 3: Tên định luật?',
    '',
    'ĐÁP ÁN',
    '1. B',
    '2. a) Đ, b) S, c) Đ, d) S',
    '3. Định luật Faraday',
  ].join('\n');
  const parsed = parseQuizText(text, 't');
  assert.equal(parsed.questions[0].correctOption, 'B');
  const q2 = parsed.questions[1];
  assert.equal(q2.type, 'true_false');
  assert.deepEqual(q2.subItems?.map((s) => s.isTrue), [true, false, true, false]);
  assert.equal(parsed.questions[2].correctAnswerText, 'Định luật Faraday');
});

test('numbered statements inside a question do not split it', () => {
  const text = [
    'Câu 1: Cho các phát biểu sau:',
    '1. Phát biểu một',
    '2. Phát biểu hai',
    '3. Phát biểu ba',
    'Số phát biểu đúng là',
    'A. 1', 'B. 2', 'C. 3', 'D. 4',
    '',
    'Câu 2: Tiếp?',
    'A. a', 'B. b', 'C. c', 'D. d',
  ].join('\n');
  const parsed = parseQuizText(text, 't');
  assert.equal(parsed.questions.length, 2);
});

test('parses Câu without space after colon and markdown bold headers', () => {
  const a = parseQuizText('Câu 1:Nội dung một\nA. a\nB. b\nC. c\nD. d\nCâu 2:Nội dung hai\nA. a\nB. b\nC. c\nD. d', 't');
  assert.equal(a.questions.length, 2);
  const b = parseQuizText('**Câu 1:** Nội dung một\nA. a\nB. b\nC. c\nD. d\n\n**Câu 2:** Nội dung hai\nA. a\nB. b\nC. c\nD. d', 't');
  assert.equal(b.questions.length, 2);
  assert.ok(!b.questions[0].prompt.includes('**'));
});

test('marks questions without answer keys as answerMissing instead of defaulting to A', () => {
  const parsed = parseQuizText(
    `Câu 1: Enzyme cắt giới hạn trong kỹ thuật tạo ADN tái tổ hợp là gì?
A. Amylase
B. Restrictase
C. Ligase
D. Polymerase

Câu 2: Quá trình phiên mã tổng hợp phân tử nào?
*A. mRNA
B. ADN
C. Lipid
D. Tinh bột`,
    'Đề Sinh chưa đủ đáp án'
  );
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].correctOption, undefined);
  assert.equal(parsed.questions[0].answerMissing, true);
  assert.equal(parsed.questions[1].correctOption, 'A');
  assert.equal(parsed.questions[1].answerMissing, undefined);
});

test('aligns multi-part THPT bottom answer key when Part II/III reset numbering to Câu 1', () => {
  const parsed = parseQuizText(
    `PHẦN I. Trắc nghiệm nhiều lựa chọn
Câu 1: Acid béo no trong mỡ động vật là:
A. Oleic acid
B. Stearic acid
C. Linoleic acid
D. Linolenic acid

PHẦN II. Trắc nghiệm đúng sai
Câu 1: Xét tính chất của glucose:
a) Tác dụng với Cu(OH)2 cho dung dịch xanh lam.
b) Không tham gia phản ứng tráng bạc.
c) Là monosaccharide.
d) Có công thức phân tử C6H12O6.

BẢNG ĐÁP ÁN
Phần I
1. B
Phần II
1. Đ - S - Đ - Đ`,
    'Đề Hóa 2025'
  );
  assert.equal(parsed.questions.length, 2);
  assert.equal(parsed.questions[0].type, 'mcq');
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(parsed.questions[1].type, 'true_false');
  assert.equal(parsed.questions[1].subItems?.[0].isTrue, true);
  assert.equal(parsed.questions[1].subItems?.[1].isTrue, false);
  assert.equal(parsed.questions[1].subItems?.[2].isTrue, true);
  assert.equal(parsed.questions[1].subItems?.[3].isTrue, true);
});

test('detects circled answers (Ⓐ, A⃝, sole (B), ⓑ) while ignoring decorative all-circled options', () => {
  const parsed = parseQuizText(
    `Câu 1: Chọn nguyên tố halogen?
A. Na   Ⓑ. Cl   C. Fe   D. Cu

Câu 2: Công thức của ethanol?
A. CH3OH
(B). C2H5OH
C. HCOOH
D. CH3COOH

Câu 3: Kết luận đúng về glucose?
a. Là disaccharide
ⓑ. Tham gia phản ứng tráng bạc
c. Không tan trong nước
d. Có công thức C12H22O11

Câu 4: Tất cả đều trang trí vòng tròn (chưa có đáp án)?
Ⓐ. 1
Ⓑ. 2
Ⓒ. 3
Ⓓ. 4`,
    'Đề khoanh tròn'
  );
  assert.equal(parsed.questions.length, 4);
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(parsed.questions[1].correctOption, 'B');
  assert.equal(parsed.questions[2].correctOption, 'B');
  assert.equal(parsed.questions[3].correctOption, undefined);
  assert.equal(parsed.questions[3].answerMissing, true);
});
