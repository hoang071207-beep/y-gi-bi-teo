import test from 'node:test';
import assert from 'node:assert/strict';
import { splitMathSegments } from './MathText';

test('renders standalone numbers and number+unit formulas as inline KaTeX math', () => {
  const cases = [
    { input: 'Giá trị $0$ và $1$ hoặc $2,5$.', expectedMath: ['0', '1', '2,5'] },
    { input: 'Cho $0,1 mol$ axit và $5 gam$ muối.', expectedMath: ['0,1 mol', '5 gam'] },
    { input: 'Thể tích $2,24 lít$ ở đktc và $25 mL$ dung dịch.', expectedMath: ['2,24 lít', '25 mL'] },
    { input: 'Tỉ lệ $1$:$2$ và hiệu suất $80\\%$.', expectedMath: ['1', '2', '80\\%'] },
  ];

  for (const c of cases) {
    const segs = splitMathSegments(c.input);
    const mathValues = segs.filter((s) => s.type === 'inline').map((s) => s.value);
    assert.deepEqual(mathValues, c.expectedMath, `Failed for input: ${c.input}`);
  }
});

test('avoids mistaking everyday currency prose for math formulas', () => {
  const proseCases = [
    'Giá từ $5 đến $10 cho mỗi cuốn.',
    'Khoảng $5-$10 một buổi.',
    'Chi phí $5–$10 mỗi ngày.',
    'Giá $5 USD ($10 USD hai cuốn).',
  ];

  for (const input of proseCases) {
    const segs = splitMathSegments(input);
    assert.equal(
      segs.every((s) => s.type === 'text'),
      true,
      `Unexpected math segment in currency prose: ${input} -> ${JSON.stringify(segs)}`
    );
  }

  // Mixed currency prose and real math on the same line
  const mixed = splitMathSegments('Giá $5-$10 và nghiệm $x = 2$.');
  const mathParts = mixed.filter((s) => s.type === 'inline').map((s) => s.value);
  assert.deepEqual(mathParts, ['x = 2']);
});

test('handles escaped dollar signs \\$ without triggering math mode', () => {
  const segs = splitMathSegments('Chi phí là \\$5 và \\$10, biết $x^2 = 4$.');
  assert.deepEqual(segs, [
    { type: 'text', value: 'Chi phí là $5 và $10, biết ' },
    { type: 'inline', value: 'x^2 = 4' },
    { type: 'text', value: '.' },
  ]);

  const onlyEscaped = splitMathSegments('Tổng cộng \\$50.');
  assert.deepEqual(onlyEscaped, [{ type: 'text', value: 'Tổng cộng $50.' }]);
});

test('supports display math $$...$$, \\[...\\], and inline \\(...\\)', () => {
  const segs = splitMathSegments('Ta có \\(a + b\\) và $$x^2 + 1$$ với \\[y = 0\\]');
  assert.deepEqual(
    segs.filter((s) => s.type !== 'text'),
    [
      { type: 'inline', value: 'a + b' },
      { type: 'display', value: 'x^2 + 1' },
      { type: 'display', value: 'y = 0' },
    ]
  );
});
