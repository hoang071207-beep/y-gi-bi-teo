import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBulkFlashcards } from './flashcardParser';

test('parses valid "Front | Back" lines and ignores blank or malformed lines', () => {
  const input = `
    Enzyme nối đoạn Okazaki? | ADN ligase
    Công thức ester no đơn chức | CnH2nO2 | n >= 2

    Dòng này thiếu dấu ngăn cách
    | Thiếu mặt trước
    Thiếu mặt sau |
  `;

  const result = parseBulkFlashcards(input, 'Hóa học');
  assert.equal(result.items.length, 2);
  assert.equal(result.skippedLines, 3);

  assert.deepEqual(result.items[0], {
    subject: 'Hóa học',
    front: 'Enzyme nối đoạn Okazaki?',
    back: 'ADN ligase',
  });
  assert.deepEqual(result.items[1], {
    subject: 'Hóa học',
    front: 'Công thức ester no đơn chức',
    back: 'CnH2nO2 | n >= 2',
  });
});
