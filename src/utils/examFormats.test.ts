import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { parseQuizText } from './quizParser';
import { preprocessDocxHtml } from './docxHelper';
import {
  extractColoredMcqAnswersFromDocx,
  extractColoredMcqAnswersFromXml,
} from './docxColorHelper';
import { parseAnswerKeyText } from './answerKeyMerge';
import { isShortAnswerMatch } from './quizScoring';

/** Builds a minimal valid ZIP archive containing a single deflated `word/document.xml`. */
function makeMinimalDocxBuffer(xml: string): ArrayBuffer {
  const nameBytes = Buffer.from('word/document.xml', 'utf8');
  const rawBytes = Buffer.from(xml, 'utf8');
  const compBytes = deflateRawSync(rawBytes);

  // Local file header (30 bytes + name + compressed data)
  const lh = Buffer.alloc(30 + nameBytes.length);
  lh.writeUInt32LE(0x04034b50, 0);
  lh.writeUInt16LE(20, 4); // version needed
  lh.writeUInt16LE(0, 6); // flags
  lh.writeUInt16LE(8, 8); // deflate
  lh.writeUInt32LE(compBytes.length, 18);
  lh.writeUInt32LE(rawBytes.length, 22);
  lh.writeUInt16LE(nameBytes.length, 26);
  lh.writeUInt16LE(0, 28);
  nameBytes.copy(lh, 30);

  const cdOffset = lh.length + compBytes.length;

  // Central directory header (46 bytes + name)
  const cd = Buffer.alloc(46 + nameBytes.length);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(0, 8);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(compBytes.length, 20);
  cd.writeUInt32LE(rawBytes.length, 24);
  cd.writeUInt16LE(nameBytes.length, 28);
  cd.writeUInt16LE(0, 30);
  cd.writeUInt16LE(0, 32);
  cd.writeUInt32LE(0, 42); // local header offset
  nameBytes.copy(cd, 46);

  // End of Central Directory (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  const full = Buffer.concat([lh, compBytes, cd, eocd]);
  return full.buffer.slice(full.byteOffset, full.byteOffset + full.byteLength);
}

test('docxColorHelper detects unique red answers (including all-blue labels + 1 red) and ignores all-same decorative color', async () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
  <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body>
      <w:p><w:r><w:t>Câu 1. Đơn vị cấu tạo NST là?</w:t></w:r></w:p>
      <w:p><w:r><w:t>A. Ribosome</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:color w:val="FF0000"/></w:rPr><w:t>B. Nucleosome</w:t></w:r></w:p>
      <w:p><w:r><w:t>C. Polysome</w:t></w:r></w:p>
      <w:p><w:r><w:t>D. Centromere</w:t></w:r></w:p>

      <w:p><w:r><w:t>Câu 2. Đề có 4 nhãn xanh nhưng đáp án C tô đỏ?</w:t></w:r></w:p>
      <w:p>
        <w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>A. </w:t></w:r><w:r><w:t>Sai 1</w:t></w:r>
        <w:r><w:tab/></w:r>
        <w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>B. </w:t></w:r><w:r><w:t>Sai 2</w:t></w:r>
        <w:r><w:tab/></w:r>
        <w:r><w:rPr><w:color w:val="C00000"/></w:rPr><w:t>C. </w:t></w:r><w:r><w:t>Đúng</w:t></w:r>
        <w:r><w:tab/></w:r>
        <w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>D. </w:t></w:r><w:r><w:t>Sai 3</w:t></w:r>
      </w:p>

      <w:p><w:r><w:t>Câu 3. Cả 4 đáp án đều xanh trang trí?</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>A. Một</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>B. Hai</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>C. Ba</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:color w:val="0070C0"/></w:rPr><w:t>D. Bốn</w:t></w:r></w:p>
    </w:body>
  </w:document>`;

  const fromXml = extractColoredMcqAnswersFromXml(xml);
  assert.deepEqual(fromXml, [
    { number: 1, correctOption: 'B' },
    { number: 2, correctOption: 'C' },
  ]);

  const docxBuf = makeMinimalDocxBuffer(xml);
  const fromZip = await extractColoredMcqAnswersFromDocx(docxBuf);
  assert.deepEqual(fromZip, [
    { number: 1, correctOption: 'B' },
    { number: 2, correctOption: 'C' },
  ]);
});

test('docxHelper extracts 5-row THPT 2025 True/False table and 2-row short-answer fraction table', () => {
  const html = `
    <p>PHẦN I. Trắc nghiệm</p>
    <p>Câu 1. Kim loại kiềm là?</p>
    <p>A. Fe</p><p>B. Na</p><p>C. Cu</p><p>D. Ag</p>
    <p>PHẦN II. Đúng / Sai</p>
    <p>Câu 1. Xét nguyên phân:</p>
    <p>a) Xảy ra ở tế bào sinh dưỡng.</p>
    <p>b) Giảm một nửa số NST.</p>
    <p>c) Tạo 2 tế bào con giống mẹ.</p>
    <p>d) Xếp thành 2 hàng ở kì giữa.</p>
    <p>PHẦN III. Trả lời ngắn</p>
    <p>Câu 1. Tính giá trị biểu thức?</p>
    <p>HẾT</p>
    <table>
      <tr><td>Câu</td><td>1</td></tr>
      <tr><td>Chọn</td><td>B</td></tr>
    </table>
    <table>
      <tr><td>Câu</td><td>1</td></tr>
      <tr><td>a)</td><td>Đ</td></tr>
      <tr><td>b)</td><td>S</td></tr>
      <tr><td>c)</td><td>Đ</td></tr>
      <tr><td>d)</td><td>S</td></tr>
    </table>
    <table>
      <tr><td>Câu</td><td>1</td></tr>
      <tr><td>Đáp án</td><td>-3/4</td></tr>
    </table>
  `;
  const text = preprocessDocxHtml(html);
  const parsed = parseQuizText(text, 'Đề THPT 2025 chuẩn 3 phần');
  assert.equal(parsed.questions.length, 3);
  assert.equal(parsed.questions[0].type, 'mcq');
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(parsed.questions[1].type, 'true_false');
  assert.deepEqual(
    parsed.questions[1].subItems?.map((s) => s.isTrue),
    [true, false, true, false]
  );
  assert.equal(parsed.questions[2].type, 'short_answer');
  assert.equal(parsed.questions[2].correctAnswerText, '-3/4');
  assert.equal(isShortAnswerMatch('-0,75', '-3/4'), true);
  assert.equal(isShortAnswerMatch('-3/4', '-0.75'), true);
});

test('parses LaTeX ex_test (.tex) with \\choice, \\choiceTF (both styles), \\shortans, and \\loigiai', () => {
  const tex = `
\\begin{ex}[Mã hóa: 0M1-1] % comment
Cho hàm số $y = x^3 - 3x + 2$. Giá trị cực tiểu bằng
\\choice
  {$4$}
  {\\True $\\frac{1}{2}$}
  {$-2$}
  {$1$}
\\loigiai{
Ta có $y' = 3x^2 - 3 = 0$.
}
\\end{ex}

\\begin{ex}
Xét các phát biểu về nguyên phân:
\\choiceTF
  {\\True Xảy ra ở tế bào sinh dưỡng.}
  {Giảm một nửa NST.}
  {\\True Tạo 2 tế bào con.}
  {NST xếp 2 hàng.}
\\end{ex}

\\begin{ex}
Xét phát biểu dạng cặp Đ/S:
\\choiceTF
  {Ý thứ nhất đúng.} {\\True Đ}
  {Ý thứ hai sai.} {S}
  {Ý thứ ba đúng.} {\\True Đ}
  {Ý thứ tư sai.} {S}
\\end{ex}

\\begin{ex}
Tính hằng số cân bằng $K_c$ của phản ứng hóa học trên.
\\shortans{$-3/4$}
\\loigiai{Thay số vào công thức thu được $-3/4$.}
\\end{ex}
`;
  const parsed = parseQuizText(tex, 'Đề LaTeX mẫu');
  assert.equal(parsed.questions.length, 4);
  assert.equal(parsed.questions[0].type, 'mcq');
  assert.equal(parsed.questions[0].correctOption, 'B');
  assert.equal(parsed.questions[0].options?.[1].text, '$\\frac{1}{2}$');
  assert.ok(parsed.questions[0].explanation?.includes("y' = 3x^2 - 3"));

  assert.equal(parsed.questions[1].type, 'true_false');
  assert.deepEqual(
    parsed.questions[1].subItems?.map((s) => s.isTrue),
    [true, false, true, false]
  );

  assert.equal(parsed.questions[2].type, 'true_false');
  assert.deepEqual(
    parsed.questions[2].subItems?.map((s) => s.isTrue),
    [true, false, true, false]
  );

  assert.equal(parsed.questions[3].type, 'short_answer');
  assert.equal(parsed.questions[3].correctAnswerText, '-3/4');
});

test('parses Azota / McMix [br], [NB]/(TH) tags, Lời giải -> Chọn X, and Vietnamese ĐGNL cluster passages', () => {
  const azotaAndDgnl = `Mã đề: 102

Dựa vào thông tin dưới đây để trả lời các câu từ 1 đến 2:
Trong một thí nghiệm hóa học, hòa tan 0,1 mol NaOH vào 100 ml dung dịch HCl 1M.

Câu 1 (NB): Sản phẩm tạo thành sau phản ứng là gì? [br]
A. NaCl và H2O [br]
B. Na2O và H2 [br]
C. NaH và Cl2 [br]
D. Không phản ứng
Lời giải
Chọn A
Phản ứng trung hòa tạo muối và nước.

Câu 2 [VD]: pH của dung dịch sau phản ứng bằng bao nhiêu?
A. 1   B. 5   C. 7   D. 13
Lời giải: Do số mol acid và base bằng nhau nên dung dịch trung tính. Vậy chọn đáp án C.

Sử dụng thông tin sau cho Câu 3 và Câu 4:
Xét quần thể sinh vật đang cân bằng di truyền với tần số alen A = 0,6.
Câu 3. Xét các nhận định sau:
a) Tần số alen a = 0,4.
b) Tỉ lệ kiểu gen AA = 0,36.
c) Tỉ lệ dị hợp Aa = 0,24.
d) Tỉ lệ đồng hợp lặn aa = 0,16.
Lời giải:
- Ý a đúng: 1 - 0,6 = 0,4.
- Ý b đúng: 0,6^2 = 0,36.
- Ý c sai: 2 × 0,6 × 0,4 = 0,48.
- Ý d đúng: 0,4^2 = 0,16.

Câu 4. Tính tỉ lệ cá thể mang kiểu hình trội (làm tròn đến hàng phần trăm)?
Kết quả: 0,84`;

  const parsed = parseQuizText(azotaAndDgnl, 'Đề ĐGNL + Azota');
  assert.equal(parsed.questions.length, 4);

  // Cluster passage 1 attached to Q1 & Q2
  assert.ok(parsed.questions[0].passage?.includes('0,1 mol NaOH'));
  assert.equal(parsed.questions[0].correctOption, 'A');
  assert.equal(parsed.questions[1].passage, parsed.questions[0].passage);
  assert.equal(parsed.questions[1].correctOption, 'C');
  assert.ok(!parsed.questions[1].explanation?.includes('Sử dụng thông tin sau'));

  // Cluster passage 2 attached to Q3 & Q4
  assert.ok(parsed.questions[2].passage?.includes('tần số alen A = 0,6'));
  assert.equal(parsed.questions[2].type, 'true_false');
  assert.deepEqual(
    parsed.questions[2].subItems?.map((s) => s.isTrue),
    [true, true, false, true]
  );
  assert.equal(parsed.questions[3].type, 'short_answer');
  assert.equal(parsed.questions[3].correctAnswerText, '0,84');
  assert.equal(parsed.questions[3].passage, parsed.questions[2].passage);
});

test('selects matching Mã đề in multi-code bottom answer key, parses 1a-Đ 1b-S, TSV, and Aiken format', () => {
  // 1. Multi-code bottom answer key after standalone HẾT
  const multiCode = `KỲ THI THỬ THPT
Mã đề: 204
Câu 1: Enzyme nối đoạn Okazaki là?
A. Helicase  B. Ligase  C. Primase  D. Amylase
Câu 2: Quá trình tổng hợp ARN gọi là?
A. Nhân đôi  B. Dịch mã  C. Phiên mã  D. Đột biến
HẾT
Mã đề 101
1. A  2. B
Mã đề 204
1. B  2. C`;
  const parsedMulti = parseQuizText(multiCode, 'Đề nhiều mã');
  assert.equal(parsedMulti.questions.length, 2);
  assert.equal(parsedMulti.questions[0].correctOption, 'B');
  assert.equal(parsedMulti.questions[1].correctOption, 'C');

  // 2. Per-subitem True/False key "1a-Đ 1b-S 1c-Đ 1d-S"
  const keys = parseAnswerKeyText('1a-Đ 1b-S 1c-Đ 1d-S\n2. -3/4');
  assert.equal(keys.length, 2);
  assert.deepEqual(keys[0].trueFalseMap, { a: true, b: false, c: true, d: false });
  assert.equal(keys[1].correctAnswerText, '-3/4');

  // 3. Excel / Google Sheets TSV paste
  const tsv = `Câu hỏi\tA\tB\tC\tD\tĐáp án\nĐạo hàm của x^2 là?\tx\t2x\tx^2\t2\tB`;
  const parsedTsv = parseQuizText(tsv, 'TSV');
  assert.equal(parsedTsv.formatDetected, 'csv');
  assert.equal(parsedTsv.questions.length, 1);
  assert.equal(parsedTsv.questions[0].correctOption, 'B');

  // 4. Moodle Aiken / Unnumbered MCQ blocks
  const aiken = `Thủ đô của Việt Nam là thành phố nào?
A. Hải Phòng
B. Đà Nẵng
C. Hà Nội
D. Cần Thơ
ANSWER: C

Cơ quan nào tổng hợp protein trong tế bào?
A. Ribosome
B. Ti thể
C. Lục lạp
D. Không bào
ANSWER: A`;
  const parsedAiken = parseQuizText(aiken, 'Aiken Quiz');
  assert.equal(parsedAiken.questions.length, 2);
  assert.equal(parsedAiken.questions[0].correctOption, 'C');
  assert.equal(parsedAiken.questions[1].correctOption, 'A');
});
