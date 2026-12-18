'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { TextDecoder } = require('node:util');

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const SESSION_LIFETIME = 12 * 60 * 60;
const PBKDF2_ITERATIONS = 120000;
const DOCUMENT_CATEGORIES = [
  'Межевой план',
  'Технический план',
  'Схема участка',
  'Правоустанавливающий документ',
  'Иной документ',
];
const OBJECT_TYPES = ['Земельный участок', 'Здание', 'Помещение', 'Сооружение'];
const REQUEST_STATUSES = ['Новая', 'В работе', 'Приостановлена', 'Одобрена', 'Отклонена'];
const SEED_FILENAMES = ['mezh_plan_23_43_145.txt', 'shema_uchastka_145.png', 'scan_pravo_208.png'];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function text(value, maxLength = 5000) {
  if (value === null || value === undefined || typeof value === 'object') return '';
  return String(value).trim().slice(0, maxLength);
}

function textLength(value) {
  return Array.from(String(value ?? '')).length;
}

function dateTime(date = new Date()) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function dateOnly(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt}$${hash}`;
}

function verifyPassword(password, encoded) {
  const parts = String(encoded).split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256' || !/^\d+$/.test(parts[1])) return false;
  const iterations = Number(parts[1]);
  if (iterations < 1 || iterations > 10000000 || !/^[a-f0-9]+$/i.test(parts[2]) || !/^[a-f0-9]+$/i.test(parts[3])) {
    return false;
  }
  const expected = Buffer.from(parts[3], 'hex');
  const actual = crypto.pbkdf2Sync(password, parts[2], iterations, expected.length, 'sha256');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function publicUser(user) {
  if (!user) return null;
  const { password_hash: _passwordHash, ...safe } = user;
  return { ...safe, user_id: Number(user.user_id), is_active: Number(user.is_active) };
}

function isValidCadastralNumber(number) {
  return /^(\d{2}:\d{2}):\d{7}:\d{1,6}$/.test(number);
}

function cadastralDistrictPrefix(number) {
  const parts = number.split(':');
  return `${parts[0]}:${parts[1]}`;
}

function addWorkdays(start, days) {
  if (!Number.isInteger(days) || days < 1) throw new HttpError(400, 'Количество рабочих дней должно быть положительным');
  const current = new Date(`${String(start).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(current.getTime())) throw new HttpError(400, 'Некорректная дата');
  let added = 0;
  while (added < days) {
    current.setUTCDate(current.getUTCDate() + 1);
    const day = current.getUTCDay();
    if (day !== 0 && day !== 6) added += 1;
  }
  return dateOnly(current);
}

function safeOriginalFilename(filename) {
  let clean = String(filename ?? 'document').replace(/\\/g, '/').split('/').pop();
  clean = clean.replace(/[\x00-\x1F\x7F]/g, '').trim().slice(0, 255);
  return !clean || clean === '.' || clean === '..' ? 'document' : clean;
}

const MIME_BY_EXTENSION = {
  txt: 'text/plain',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

function hasPrefix(buffer, bytes) {
  return buffer.length >= bytes.length && buffer.subarray(0, bytes.length).equals(Buffer.from(bytes));
}

function validateFile(file) {
  if (!file || !Buffer.isBuffer(file.buffer)) throw new HttpError(400, 'Файл не был загружен');
  const { buffer } = file;
  if (buffer.length < 1) throw new HttpError(400, 'Пустые файлы не поддерживаются');
  if (buffer.length > MAX_FILE_SIZE) throw new HttpError(413, 'Размер файла превышает 10 МБ');

  const originalFilename = safeOriginalFilename(file.originalname);
  const extension = path.extname(originalFilename).slice(1).toLowerCase();
  if (!Object.hasOwn(MIME_BY_EXTENSION, extension)) {
    throw new HttpError(415, 'Разрешены только TXT, PDF, DOC, DOCX, PNG, JPG, JPEG и WEBP');
  }

  let valid = false;
  if (extension === 'txt') {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      valid = !buffer.includes(0);
    } catch {
      valid = false;
    }
  } else if (extension === 'pdf') {
    valid = hasPrefix(buffer, [0x25, 0x50, 0x44, 0x46, 0x2d]);
  } else if (extension === 'doc') {
    valid = hasPrefix(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  } else if (extension === 'docx') {
    valid = hasPrefix(buffer, [0x50, 0x4b, 0x03, 0x04]) && buffer.includes(Buffer.from('word/'));
  } else if (extension === 'png') {
    valid = hasPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  } else if (extension === 'jpg' || extension === 'jpeg') {
    valid = hasPrefix(buffer, [0xff, 0xd8, 0xff]);
  } else if (extension === 'webp') {
    valid = hasPrefix(buffer, [0x52, 0x49, 0x46, 0x46])
      && buffer.length >= 12 && buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  }

  if (!valid) throw new HttpError(415, 'Содержимое файла не соответствует его расширению');
  return {
    original_filename: originalFilename,
    stored_filename: '',
    mime_type: MIME_BY_EXTENSION[extension],
    file_size: buffer.length,
    extension,
    buffer,
  };
}

function csvCell(value) {
  let valueText = String(value ?? '');
  if (/^\s*[=+\-@]/u.test(valueText)) valueText = `'${valueText}`;
  return `"${valueText.replace(/"/g, '""')}"`;
}

function contentDisposition(type, filename) {
  const fallback = String(filename).replace(/[^A-Za-z0-9._-]/g, '_') || 'document.txt';
  const encoded = encodeURIComponent(String(filename)).replace(/['()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function parseCookies(header = '') {
  const cookies = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(value);
    } catch {
      cookies[key] = value;
    }
  }
  return cookies;
}

function nextId(state, table, key) {
  return state[table].reduce((maximum, row) => Math.max(maximum, Number(row[key]) || 0), 0) + 1;
}

module.exports = {
  MAX_FILE_SIZE,
  SESSION_LIFETIME,
  DOCUMENT_CATEGORIES,
  OBJECT_TYPES,
  REQUEST_STATUSES,
  SEED_FILENAMES,
  HttpError,
  text,
  textLength,
  dateTime,
  dateOnly,
  hashPassword,
  verifyPassword,
  publicUser,
  isValidCadastralNumber,
  cadastralDistrictPrefix,
  addWorkdays,
  safeOriginalFilename,
  validateFile,
  csvCell,
  contentDisposition,
  parseCookies,
  nextId,
};
