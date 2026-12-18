'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const createSeed = require('../sandbox/seed');
const {
  MAX_FILE_SIZE,
  verifyPassword,
  hashPassword,
  addWorkdays,
  isValidCadastralNumber,
  cadastralDistrictPrefix,
  csvCell,
  validateFile,
  safeOriginalFilename,
  contentDisposition,
} = require('../sandbox/security');

const root = path.resolve(__dirname, '..');

test('all documented demo passwords match SQL and sandbox PBKDF2 hashes', () => {
  const state = createSeed();
  const sql = fs.readFileSync(path.join(root, 'database/cadastral_mysql.sql'), 'utf8');
  const passwords = { admin: 'admin123', spec1: 'spec123', spec2: 'spec123', ivanov: 'user123', petrov: 'user123', sidorov: 'user123' };
  for (const user of state.users) {
    assert.equal(verifyPassword(passwords[user.login], user.password_hash), true, user.login);
    assert.equal(verifyPassword(`${passwords[user.login]}-wrong`, user.password_hash), false, user.login);
    assert.equal(sql.includes(user.password_hash), true, `${user.login} hash differs in SQL`);
    assert.equal(Object.hasOwn(user, 'password'), false);
  }
});

test('new PBKDF2 hashes use random salts and verify in constant time', () => {
  const first = hashPassword('secret123');
  const second = hashPassword('secret123');
  assert.notEqual(first, second);
  assert.equal(verifyPassword('secret123', first), true);
  assert.equal(verifyPassword('secret123', second), true);
  assert.equal(verifyPassword('secret124', first), false);
  assert.equal(verifyPassword('secret123', 'not-a-valid-hash'), false);
});

test('working-day calculation skips weekends', () => {
  assert.equal(addWorkdays('2026-12-02', 7), '2026-12-11');
  assert.equal(addWorkdays('2026-12-18', 1), '2026-12-21');
  assert.equal(addWorkdays('2026-12-05', 5), '2026-12-11');
  assert.throws(() => addWorkdays('2026-12-02', 0), /положительным/);
});

test('cadastral number validation includes district prefix', () => {
  assert.equal(isValidCadastralNumber('23:43:0105012:145'), true);
  assert.equal(isValidCadastralNumber('23:07:0301004:89'), true);
  assert.equal(isValidCadastralNumber('23-43-0105012-145'), false);
  assert.equal(isValidCadastralNumber('23:43:123:145'), false);
  assert.equal(cadastralDistrictPrefix('23:43:0105012:145'), '23:43');
});

test('CSV cells are quoted and spreadsheet formulas are neutralized', () => {
  assert.equal(csvCell('=1+1'), '"\'=1+1"');
  assert.equal(csvCell('  @SUM(A1:A2)'), '"\'  @SUM(A1:A2)"');
  assert.equal(csvCell('-2+3'), '"\'-2+3"');
  assert.equal(csvCell('Обычный текст'), '"Обычный текст"');
  assert.equal(csvCell('Он сказал "да"'), '"Он сказал ""да"""');
});

test('file validation checks both extension and binary signature', () => {
  const textFile = validateFile({ originalname: 'plan.txt', buffer: Buffer.from('Межевой план\n', 'utf8') });
  assert.equal(textFile.mime_type, 'text/plain');
  const png = fs.readFileSync(path.join(root, 'uploads/shema_uchastka_145.png'));
  assert.equal(validateFile({ originalname: 'scheme.png', buffer: png }).mime_type, 'image/png');
  assert.throws(() => validateFile({ originalname: 'fake.png', buffer: Buffer.from('not a png') }), (error) => error.status === 415);
  assert.throws(() => validateFile({ originalname: 'script.exe', buffer: Buffer.from('MZ') }), (error) => error.status === 415);
  assert.throws(() => validateFile({ originalname: 'empty.txt', buffer: Buffer.alloc(0) }), (error) => error.status === 400);
  assert.throws(() => validateFile({ originalname: 'large.txt', buffer: Buffer.alloc(MAX_FILE_SIZE + 1, 1) }), (error) => error.status === 413);
});

test('filenames and Content-Disposition cannot inject paths or headers', () => {
  assert.equal(safeOriginalFilename('../../etc/passwd'), 'passwd');
  assert.equal(safeOriginalFilename('..\\..\\plan.txt'), 'plan.txt');
  assert.equal(safeOriginalFilename('\r\nX-Evil: yes.txt'), 'X-Evil: yes.txt');
  const disposition = contentDisposition('attachment', 'ВЫП-2026-0001.txt');
  assert.match(disposition, /^attachment; filename="/);
  assert.match(disposition, /filename\*=UTF-8''/);
  assert.equal(disposition.includes('\r'), false);
  assert.equal(disposition.includes('\n'), false);
});
