import assert from 'node:assert/strict';
import { test } from 'node:test';
const source = './phone-match.ts';
const { phoneMatchKey, phoneSearchDigits, samePhoneNumber } = await import(source) as typeof import('./phone-match');

test('the same Brazilian number matches with or without country code and mobile nine', () => {
  assert.equal(samePhoneNumber('+5561998124410', '61998124410'), true);
  assert.equal(samePhoneNumber('+5561998124410', '556198124410'), true);
  assert.equal(samePhoneNumber('+55 (61) 99812-4410', '+5561998124410'), true);
});

test('another area code or another number does not match', () => {
  assert.equal(samePhoneNumber('+5561998124410', '+5511998124410'), false);
  assert.equal(samePhoneNumber('+5561998124410', '+5561998124411'), false);
  assert.equal(samePhoneNumber('', ''), false);
  assert.equal(samePhoneNumber('123', '123'), false);
});

test('search uses the last eight digits and keys ignore formatting', () => {
  assert.equal(phoneSearchDigits('+55 (61) 99812-4410'), '98124410');
  assert.equal(phoneSearchDigits('1234'), '');
  assert.equal(phoneMatchKey('+5561998124410'), '61:98124410');
});
