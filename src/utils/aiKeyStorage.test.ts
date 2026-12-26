import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHeaderKeyValue } from './aiKeyStorage';

test('sanitizeHeaderKeyValue joins multi-line keys and strips non-ISO-8859-1 / control chars', () => {
  assert.equal(sanitizeHeaderKeyValue('  AIzaKey1 \n AIzaKey2 \r\n AIzaKey3 '), 'AIzaKey1,AIzaKey2,AIzaKey3');
  assert.equal(sanitizeHeaderKeyValue('gsk_abc; gsk_def, gsk_ghi'), 'gsk_abc,gsk_def,gsk_ghi');
  assert.equal(sanitizeHeaderKeyValue('AIza\u200BKey“TiếngViệt”😀123'), 'AIzaKeyTingVit123');
  assert.equal(sanitizeHeaderKeyValue('   \n\t  '), '');
  assert.equal(sanitizeHeaderKeyValue(undefined), '');
});
