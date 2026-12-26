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

test('does not split document on inline per-question "Đáp án:\\nA" and keeps Questions 2..N', () => {
  const parsed = parseQuizText(
    `Câu 1: Đơn phân của protein là gì?
A. Amino acid
B. Glucose
C. Nucleotide
D. Acid béo
Đáp án:
A

Câu 2: Kim loại nào dẫn điện tốt nhất?
A. Cu
B. Ag
C. Au
D. Al
Đáp án:
B

Câu 3: Tính 2 + 3?
Đáp án:
5`,
    'Đề đáp án xuống dòng'
  );
  assert.equal(parsed.questions.length, 3);
  assert.equal(parsed.questions[0].correctOption, 'A');
  assert.equal(parsed.questions[1].correctOption, 'B');
  assert.equal(parsed.questions[2].correctAnswerText, '5');
});

test('extracts Đáp án even when Lời giải precedes it, handles CSV missing answer, JSON "false", and vertical "1 B" bottom keys', () => {
  const withExplFirst = parseQuizText(
    `Câu 1: Số liên kết pi trong phân tử ethylene là?
A. 0
B. 1
C. 2
D. 3
Lời giải: Ethylene có 1 liên kết đôi C=C nên có 1 liên kết pi.
Đáp án: B`,
    'Lời giải trước đáp án'
  );
  assert.equal(withExplFirst.questions.length, 1);
  assert.equal(withExplFirst.questions[0].correctOption, 'B');
  assert.ok(withExplFirst.questions[0].explanation?.includes('Ethylene'));

  // CSV with omitted answer column must mark answerMissing: true (not default to A)
  const csvMissing = parseQuizText(
    `prompt,A,B,C,D,answer\nCâu hỏi 1?,Một,Hai,Ba,Bốn,`,
    'CSV thiếu đáp án'
  );
  assert.equal(csvMissing.questions.length, 1);
  assert.equal(csvMissing.questions[0].correctOption, undefined);
  assert.equal(csvMissing.questions[0].answerMissing, true);

  // JSON with string "false" for isTrue must parse as boolean false
  const jsonTf = parseQuizText(
    JSON.stringify({
      title: 'JSON TF',
      questions: [
        {
          prompt: 'Đúng hay sai?',
          subItems: [
            { text: 'Ý a', isTrue: 'true' },
            { text: 'Ý b', isTrue: 'false' },
            { text: 'Ý c', isTrue: 'sai' },
            { text: 'Ý d', isTrue: '0' },
          ],
        },
      ],
    }),
    'JSON'
  );
  assert.equal(jsonTf.questions[0].subItems?.[0].isTrue, true);
  assert.equal(jsonTf.questions[0].subItems?.[1].isTrue, false);
  assert.equal(jsonTf.questions[0].subItems?.[2].isTrue, false);
  assert.equal(jsonTf.questions[0].subItems?.[3].isTrue, false);

  // Vertical "1 B" bottom key & multi-short-answer line
  const bottomVertical = parseQuizText(
    `Câu 1: Chọn B?
A. 1
B. 2
C. 3
D. 4

Câu 2: Tính x?

Câu 3: Tính y?

BẢNG ĐÁP ÁN
1 B
2. 12,5  3. -0,25`,
    'Đề bảng dọc'
  );
  assert.equal(bottomVertical.questions.length, 3);
  assert.equal(bottomVertical.questions[0].correctOption, 'B');
  assert.equal(bottomVertical.questions[1].correctAnswerText, '12,5');
  assert.equal(bottomVertical.questions[2].correctAnswerText, '-0,25');
});

test('parses THPT English exam with a-e arrangements, shared passages, blank-prompt cloze, underlines, page footers, and ĐÁP ÁN CHÍNH THỨC', () => {
  const englishExam = `BỘ GIÁO DỤC VÀ ĐÀO TẠO
KỲ THI TỐT NGHIỆP TRUNG HỌC PHỔ THÔNG NĂM 2026
Môn thi: TIẾNG ANH
Mã đề: 1116

Mark the letter A, B, C or D on your answer sheet to indicate the best arrangement of utterances or sentences to make a coherent exchange or text in each of the following questions from 1 to 2.
Question 1. a. Inhabitants of coastal regions have reported noise issues.
b. Nevertheless, the argument is not convincing.
c. Wind mills have lower operating costs.
d. Wind power is a clean substitute for fossil fuels.
e. Progress requires balancing targets against local burdens.
A. e – b – a – c – d   B. c – e – d – b – a   C. d – c – b – a – e   D. a – d – c – e – b
Question 2. Dear Ms Hoang,
a. A payment of $5,000 will be released initially.
b. Failure to respond will cancel the offer.
c. We are delighted to inform you of your grant.
d. Please sign the attached form by 31 August.
e. The funding is intended for fieldwork only.
Yours sincerely,
A. c – a – b – e – d   B. c – e – a – d – b   C. c – b – e – d – a   D. c – a – b – d – e

Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the option that
best fits each of the numbered blanks from 3 to 4.
Money has many ironies: on spotting a Ferrari driving around, (3)______.
TAILIEUDIEUKY © 2026
Trang 1/4 - Mã đề thi 1116
We tend to judge wealth by what we see (4)______.
Question 3. A. you might assume that the owner of the car must be rich
B. you might be assumed to be the rich owner of the car
C. people might assume you must be the rich owner of the car
D. the car might be assumed to be owned by a rich person
Question 4. A. What you know is about them all   B. You know what they are all about
C. All that you know is about them   D. That is all you know about them

Read the passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to
each of the following questions from 5 to 6.
Environmental services are by no means cost-free. The opportunity cost amounts to the net gain <u>relinquished</u>.
[I] Numerous decisions appear cost-free. [II] Clearing a forest is not without cost.
Question 5. The word <u>relinquished</u> in paragraph 1 is closest in meaning to ______.
A. made up   B. given up   C. filled up   D. ended up
Question 6. Where in paragraph 2 does the following sentence best fit?
Such hidden costs only come to light when one stops to think.
TAILIEUDIEUKY © 2026    Trang 2/4 - Mã đề thi 1116
A. [IV]   B. [III]   C. [II]   D. [I]
-------------------- THE END --------------------
- Thí sinh không được sử dụng tài liệu;
- Giám thị không giải thích gì thêm.
- Biên tập: Tài liệu diệu kỳ.

ĐÁP ÁN CHÍNH THỨC
Mã đề: 1116
1. C | 2. B | 3. A | 4. D | 5. B | 6. A`;

  const parsed = parseQuizText(englishExam, 'Đề ôn tập mới');
  assert.equal(parsed.subject, 'Tiếng Anh');
  assert.equal(parsed.questions.length, 6);

  // Arrangement Q1 & Q2 stay MCQ with a..e preserved on separate lines inside prompt
  assert.equal(parsed.questions[0].type, 'mcq');
  assert.equal(parsed.questions[0].correctOption, 'C');
  assert.ok(parsed.questions[0].prompt.includes('a. Inhabitants'));
  assert.ok(parsed.questions[0].prompt.includes('\ne. Progress'));
  assert.equal(parsed.questions[1].type, 'mcq');
  assert.equal(parsed.questions[1].correctOption, 'B');
  assert.ok(parsed.questions[1].prompt.includes('Dear Ms Hoang,'));
  assert.ok(parsed.questions[1].prompt.includes('$5,000'));
  assert.ok(!parsed.questions[1].options![3].text.includes('Read the following passage'));

  // Cloze Q3 & Q4 get synthesized prompt + shared passage (stripped of page footers)
  assert.equal(parsed.questions[2].type, 'mcq');
  assert.equal(parsed.questions[2].correctOption, 'A');
  assert.ok(parsed.questions[2].prompt.includes('(3)'));
  assert.ok(parsed.questions[2].passage?.includes('Money has many ironies'));
  assert.ok(!parsed.questions[2].passage?.includes('TAILIEUDIEUKY'));
  assert.ok(!parsed.questions[2].passage?.includes('Trang 1/4'));
  assert.equal(parsed.questions[3].correctOption, 'D');
  assert.equal(parsed.questions[3].options?.length, 4);
  assert.equal(parsed.questions[3].passage, parsed.questions[2].passage);

  // Reading comprehension Q5 & Q6 carry passage with <u>relinquished</u> & survive page break
  assert.equal(parsed.questions[4].correctOption, 'B');
  assert.ok(parsed.questions[4].passage?.includes('<u>relinquished</u>'));
  assert.equal(parsed.questions[5].correctOption, 'A');
  assert.equal(parsed.questions[5].options?.length, 4);
  assert.equal(parsed.questions[5].options?.[3].text, '[I]');
  assert.ok(!parsed.questions[5].options?.[3].text.includes('THE END'));
});
