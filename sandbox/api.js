'use strict';

const crypto = require('node:crypto');
const Busboy = require('busboy');
const {
  MAX_FILE_SIZE,
  SESSION_LIFETIME,
  DOCUMENT_CATEGORIES,
  OBJECT_TYPES,
  REQUEST_STATUSES,
  HttpError,
  text,
  textLength,
  dateTime,
  dateOnly,
  verifyPassword,
  hashPassword,
  publicUser,
  isValidCadastralNumber,
  cadastralDistrictPrefix,
  addWorkdays,
  validateFile,
  csvCell,
  contentDisposition,
  parseCookies,
  nextId,
} = require('./security');

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers,
  });
  res.end(body);
}

function sendBuffer(res, status, body, contentType, filename, disposition = 'attachment', headers = {}) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Content-Disposition': contentDisposition(disposition, filename),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers,
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => {
      if (tooLarge) return reject(new HttpError(413, 'Слишком большой JSON-запрос'));
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
          return reject(new HttpError(400, 'Тело запроса должно содержать JSON-объект'));
        }
        resolve(parsed);
      } catch {
        reject(new HttpError(400, 'Некорректный JSON в теле запроса'));
      }
    });
    req.on('aborted', () => reject(new HttpError(400, 'Запрос прерван')));
    req.on('error', reject);
  });
}

function readMultipart(req) {
  return new Promise((resolve, reject) => {
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('multipart/form-data')) {
      reject(new HttpError(415, 'Ожидается multipart/form-data'));
      return;
    }

    const fields = {};
    let file = null;
    let fileTooLarge = false;
    let fieldError = null;
    let parser;
    try {
      parser = Busboy({
        headers: req.headers,
        defParamCharset: 'utf8',
        limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 30, parts: 31 },
      });
    } catch (error) {
      reject(new HttpError(400, `Некорректный multipart-запрос: ${error.message}`));
      return;
    }

    parser.on('field', (name, value) => {
      if (Object.hasOwn(fields, name)) {
        fieldError = new HttpError(400, `Поле ${name} передано повторно`);
        return;
      }
      fields[name] = value;
    });
    parser.on('file', (name, stream, info) => {
      if (name !== 'file' || file) {
        stream.resume();
        return;
      }
      const chunks = [];
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('limit', () => { fileTooLarge = true; });
      stream.on('error', reject);
      stream.on('end', () => {
        file = { originalname: info.filename, buffer: Buffer.concat(chunks) };
      });
    });
    parser.on('filesLimit', () => reject(new HttpError(400, 'Можно прикрепить не более одного файла')));
    parser.on('fieldsLimit', () => reject(new HttpError(400, 'Слишком много полей формы')));
    parser.on('error', reject);
    parser.on('finish', () => {
      if (fieldError) reject(fieldError);
      else if (fileTooLarge) reject(new HttpError(413, 'Размер файла превышает 10 МБ'));
      else resolve({ fields, file });
    });
    req.on('aborted', () => reject(new HttpError(400, 'Запрос прерван')));
    req.on('error', reject);
    req.pipe(parser);
  });
}

function sessionCookie(req, sid, maxAge) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = Boolean(req.socket.encrypted) || forwarded === 'https';
  return `kadastr_sid=${encodeURIComponent(sid)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function destroySession(ctx, req, res) {
  const sid = parseCookies(req.headers.cookie).kadastr_sid;
  if (sid) ctx.sessions.delete(sid);
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
}

function createSession(ctx, req, res, userId) {
  const oldSid = parseCookies(req.headers.cookie).kadastr_sid;
  if (oldSid) ctx.sessions.delete(oldSid);
  const sid = crypto.randomBytes(32).toString('hex');
  ctx.sessions.set(sid, { userId: Number(userId), expiresAt: Date.now() + SESSION_LIFETIME * 1000 });
  res.setHeader('Set-Cookie', sessionCookie(req, sid, SESSION_LIFETIME));
}

async function currentUser(ctx, req, res) {
  const sid = parseCookies(req.headers.cookie).kadastr_sid;
  if (!sid) return null;
  const session = ctx.sessions.get(sid);
  if (!session || session.expiresAt < Date.now()) {
    ctx.sessions.delete(sid);
    res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
    return null;
  }
  const state = await ctx.store.snapshot();
  const user = state.users.find((row) => Number(row.user_id) === Number(session.userId));
  if (!user || Number(user.is_active) !== 1) {
    ctx.sessions.delete(sid);
    res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
    return null;
  }
  return publicUser(user);
}

async function requireUser(ctx, req, res) {
  const user = await currentUser(ctx, req, res);
  if (!user) throw new HttpError(401, 'Требуется авторизация');
  return user;
}

function requireRole(user, roles) {
  if (!roles.includes(user.role)) throw new HttpError(403, 'Недостаточно прав для выполнения операции');
  return user;
}

function canAccessRequest(user, request) {
  return ['specialist', 'admin'].includes(user.role) || Number(request.applicant_id) === Number(user.user_id);
}

function findRawRequest(state, requestId, user) {
  const request = state.cadastral_requests.find((row) => Number(row.request_id) === Number(requestId));
  if (!request) throw new HttpError(404, 'Заявка не найдена');
  if (!canAccessRequest(user, request)) throw new HttpError(403, 'Нет доступа к этой заявке');
  return request;
}

function requestRow(state, request) {
  const operation = state.operation_types.find((row) => Number(row.operation_type_id) === Number(request.operation_type_id));
  const object = state.property_objects.find((row) => Number(row.object_id) === Number(request.object_id));
  const district = state.cadastral_districts.find((row) => Number(row.district_id) === Number(object.district_id));
  const applicant = state.users.find((row) => Number(row.user_id) === Number(request.applicant_id));
  const specialist = state.users.find((row) => Number(row.user_id) === Number(request.specialist_id));
  return {
    ...request,
    operation_code: operation?.code ?? '',
    operation_title: operation?.title ?? '',
    cadastral_number: object?.cadastral_number ?? '',
    object_type: object?.object_type ?? '',
    address: object?.address ?? '',
    area_sqm: Number(object?.area_sqm ?? 0).toFixed(2),
    purpose: object?.purpose ?? '',
    district_id: Number(district?.district_id ?? object?.district_id ?? 0),
    district_name: district?.district_name ?? '',
    applicant_name: applicant?.full_name ?? '',
    specialist_name: specialist?.full_name ?? null,
    docs_count: state.request_documents.filter((doc) => Number(doc.request_id) === Number(request.request_id)).length,
  };
}

function requestList(state, user, filters = {}) {
  const query = text(filters.q, 200).toLocaleLowerCase('ru-RU');
  const status = text(filters.status, 32);
  if (status && !REQUEST_STATUSES.includes(status)) throw new HttpError(400, 'Неизвестный статус заявки');
  let districtId = null;
  if (filters.district_id !== undefined && filters.district_id !== '') {
    districtId = Number(filters.district_id);
    if (!Number.isInteger(districtId) || districtId < 1) throw new HttpError(400, 'Некорректный кадастровый район');
  }

  return state.cadastral_requests
    .filter((request) => user.role !== 'applicant' || Number(request.applicant_id) === Number(user.user_id))
    .filter((request) => filters.request_id === undefined || Number(request.request_id) === Number(filters.request_id))
    .filter((request) => !status || request.status === status)
    .map((request) => requestRow(state, request))
    .filter((row) => !districtId || Number(row.district_id) === districtId)
    .filter((row) => {
      if (!query) return true;
      return [row.request_number, row.cadastral_number, row.address, row.applicant_name, row.operation_title, row.description]
        .some((value) => String(value ?? '').toLocaleLowerCase('ru-RU').includes(query));
    })
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || Number(b.request_id) - Number(a.request_id));
}

function requestDetail(state, requestId, user) {
  const raw = findRawRequest(state, requestId, user);
  const documents = state.request_documents
    .filter((doc) => Number(doc.request_id) === Number(requestId))
    .sort((a, b) => Number(a.document_id) - Number(b.document_id))
    .map((doc) => ({
      ...doc,
      uploader_name: state.users.find((row) => Number(row.user_id) === Number(doc.uploaded_by))?.full_name ?? '',
    }));
  const history = state.status_history
    .filter((row) => Number(row.request_id) === Number(requestId))
    .sort((a, b) => String(a.changed_at).localeCompare(String(b.changed_at)) || Number(a.history_id) - Number(b.history_id))
    .map((row) => ({
      ...row,
      actor_name: state.users.find((userRow) => Number(userRow.user_id) === Number(row.changed_by))?.full_name ?? '',
    }));
  const extract = state.cadastral_extracts.find((row) => Number(row.request_id) === Number(requestId)) ?? null;
  return { request: requestRow(state, raw), documents, history, extract };
}

function objectRow(state, object) {
  const district = state.cadastral_districts.find((row) => Number(row.district_id) === Number(object.district_id));
  const owner = state.users.find((row) => Number(row.user_id) === Number(object.owner_id));
  return {
    ...object,
    district_code: district?.district_code ?? '',
    district_name: district?.district_name ?? '',
    region_name: district?.region_name ?? '',
    owner_name: owner?.full_name ?? '',
    area_sqm: Number(object.area_sqm).toFixed(2),
    cadastral_value: Number(object.cadastral_value).toFixed(2),
  };
}

function validateUserInput(input, registration) {
  const user = {
    full_name: text(input.full_name, 200),
    login: text(input.login, 64),
    password: typeof input.password === 'string' ? input.password : '',
    phone: text(input.phone, 32),
    email: text(input.email, 120),
  };
  if (textLength(user.full_name) < 5) throw new HttpError(400, 'Укажите ФИО полностью');
  if (!/^[A-Za-z0-9_.-]{3,64}$/.test(user.login)) {
    throw new HttpError(400, 'Логин должен содержать 3–64 латинских символа, цифры, точку, дефис или подчеркивание');
  }
  if (user.password.length < 6 || user.password.length > 128) {
    throw new HttpError(400, 'Пароль должен содержать от 6 до 128 символов');
  }
  if (registration && textLength(user.phone) < 6) throw new HttpError(400, 'Укажите контактный телефон');
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email);
  if ((registration || user.email) && !emailValid) throw new HttpError(400, 'Укажите корректный адрес электронной почты');
  return user;
}

function createUser(state, input, role, registration = false) {
  if (!['applicant', 'specialist'].includes(role)) {
    throw new HttpError(403, 'Через сайт можно создавать только заявителей и специалистов');
  }
  const data = validateUserInput(input, registration);
  if (state.users.some((row) => row.login.toLocaleLowerCase('en-US') === data.login.toLocaleLowerCase('en-US'))) {
    throw new HttpError(409, 'Пользователь с таким логином уже существует');
  }
  const user = {
    user_id: nextId(state, 'users', 'user_id'),
    login: data.login,
    password_hash: hashPassword(data.password),
    full_name: data.full_name,
    phone: data.phone,
    email: data.email,
    snils: '',
    role,
    is_active: 1,
    created_at: dateTime(),
  };
  state.users.push(user);
  return publicUser(user);
}

function buildExtractText(request, extractNumber, issuedAt) {
  return `КАДАСТРОВАЯ ВЫПИСКА № ${extractNumber}\n`
    + 'УЧЕБНЫЙ ОБРАЗЕЦ — НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ\n'
    + `Дата выпуска: ${issuedAt}\n`
    + `Заявка: ${request.request_number}\n`
    + `Вид работ: ${request.operation_title} (${request.operation_code})\n`
    + `Объект: ${request.object_type}, КН ${request.cadastral_number}\n`
    + `Адрес: ${request.address}\n`
    + `Площадь: ${request.area_sqm} кв. м\n`
    + `Заявитель: ${request.applicant_name}\n`
    + `Специалист: ${request.specialist_name || 'Не назначен'}\n`
    + `Заключение: ${request.decision_comment}\n`;
}

async function handleApi(req, res, ctx) {
  try {
    const url = new URL(req.url, 'http://kadastr.invalid');
    const method = String(req.method || 'GET').toUpperCase();
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      throw new HttpError(400, 'Некорректный URL');
    }
    const route = `/${pathname.replace(/^\/api\.php/, '').replace(/^\/api/, '').replace(/^\/+|\/+$/g, '')}`;
    const normalizedRoute = route === '/' ? '/' : route.replace(/\/{2,}/g, '/');

    if (normalizedRoute === '/auth/me' && method === 'GET') {
      sendJson(res, 200, { user: await currentUser(ctx, req, res) });
      return;
    }
    if (normalizedRoute === '/auth/login' && method === 'POST') {
      const input = await readJson(req);
      const login = text(input.login, 64);
      const password = typeof input.password === 'string' ? input.password : '';
      if (!login || !password) throw new HttpError(400, 'Введите логин и пароль');
      const state = await ctx.store.snapshot();
      const user = state.users.find((row) => row.login.toLocaleLowerCase('en-US') === login.toLocaleLowerCase('en-US'));
      if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, 'Неверный логин или пароль');
      if (Number(user.is_active) !== 1) throw new HttpError(403, 'Учетная запись заблокирована');
      createSession(ctx, req, res, user.user_id);
      sendJson(res, 200, { user: publicUser(user) });
      return;
    }
    if (normalizedRoute === '/auth/register' && method === 'POST') {
      const input = await readJson(req);
      const user = await ctx.store.update((state) => createUser(state, input, 'applicant', true));
      createSession(ctx, req, res, user.user_id);
      sendJson(res, 201, { user });
      return;
    }
    if (normalizedRoute === '/auth/logout' && method === 'POST') {
      destroySession(ctx, req, res);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (normalizedRoute === '/reference' && method === 'GET') {
      const user = await requireUser(ctx, req, res);
      const state = await ctx.store.snapshot();
      sendJson(res, 200, {
        districts: state.cadastral_districts,
        operations: state.operation_types,
        specialists: user.role === 'admin'
          ? state.users.filter((row) => row.role === 'specialist' && Number(row.is_active) === 1)
            .map((row) => ({ user_id: Number(row.user_id), full_name: row.full_name }))
            .sort((a, b) => a.full_name.localeCompare(b.full_name, 'ru'))
          : [],
      });
      return;
    }

    if (normalizedRoute === '/reference/operations' && method === 'POST') {
      await requireRole(await requireUser(ctx, req, res), ['admin']);
      const input = await readJson(req);
      const code = text(input.code, 32).toUpperCase();
      const title = text(input.title, 200);
      const days = Number(input.norm_days);
      const duty = Number(input.state_duty);
      const description = text(input.description, 2000);
      if (!/^[A-Z0-9_-]{2,32}$/.test(code) || textLength(title) < 3 || !Number.isInteger(days) || days < 1 || days > 365
        || !Number.isFinite(duty) || duty < 0 || duty > 100000000) {
        throw new HttpError(400, 'Проверьте код, наименование, срок и размер пошлины');
      }
      const result = await ctx.store.update((state) => {
        if (state.operation_types.some((row) => row.code.toLocaleLowerCase('en-US') === code.toLocaleLowerCase('en-US'))) {
          throw new HttpError(409, 'Вид работ с таким кодом уже существует');
        }
        const operation = { operation_type_id: nextId(state, 'operation_types', 'operation_type_id'), code, title, norm_days: days, state_duty: duty, description };
        state.operation_types.push(operation);
        return operation;
      });
      sendJson(res, 201, { ok: true, operation_type_id: result.operation_type_id });
      return;
    }

    if (normalizedRoute === '/reference/districts' && method === 'POST') {
      await requireRole(await requireUser(ctx, req, res), ['admin']);
      const input = await readJson(req);
      const code = text(input.district_code, 16);
      const name = text(input.district_name, 160);
      const region = text(input.region_name, 160);
      if (!/^\d{2}:\d{2}$/.test(code) || textLength(name) < 3 || textLength(region) < 3) {
        throw new HttpError(400, 'Проверьте код, наименование района и субъект РФ');
      }
      const result = await ctx.store.update((state) => {
        if (state.cadastral_districts.some((row) => row.district_code === code)) {
          throw new HttpError(409, 'Район с таким кодом уже существует');
        }
        const district = { district_id: nextId(state, 'cadastral_districts', 'district_id'), district_code: code, district_name: name, region_name: region };
        state.cadastral_districts.push(district);
        return district;
      });
      sendJson(res, 201, { ok: true, district_id: result.district_id });
      return;
    }

    if (normalizedRoute === '/objects' && method === 'GET') {
      const user = await requireUser(ctx, req, res);
      const state = await ctx.store.snapshot();
      const objects = state.property_objects
        .filter((row) => user.role !== 'applicant' || Number(row.owner_id) === Number(user.user_id))
        .sort((a, b) => Number(b.object_id) - Number(a.object_id))
        .map((row) => objectRow(state, row));
      sendJson(res, 200, { objects });
      return;
    }

    if (normalizedRoute === '/objects' && method === 'POST') {
      const user = await requireRole(await requireUser(ctx, req, res), ['applicant']);
      const input = await readJson(req);
      const number = text(input.cadastral_number, 40);
      const districtId = Number(input.district_id);
      const type = text(input.object_type, 40);
      const area = Number(input.area_sqm);
      const address = text(input.address, 255);
      const purpose = text(input.purpose, 200);
      if (!isValidCadastralNumber(number)) throw new HttpError(400, 'Кадастровый номер имеет формат 23:43:0105012:145');
      const result = await ctx.store.update((state) => {
        const district = state.cadastral_districts.find((row) => Number(row.district_id) === districtId);
        if (!district || cadastralDistrictPrefix(number) !== district.district_code) {
          throw new HttpError(400, 'Первые две группы кадастрового номера должны совпадать с кодом района');
        }
        if (!OBJECT_TYPES.includes(type) || !Number.isFinite(area) || area <= 0 || area > 1000000000 || textLength(address) < 5) {
          throw new HttpError(400, 'Проверьте вид объекта, площадь и адрес');
        }
        if (state.property_objects.some((row) => row.cadastral_number === number)) {
          throw new HttpError(409, 'Объект с таким кадастровым номером уже существует');
        }
        const object = {
          object_id: nextId(state, 'property_objects', 'object_id'), cadastral_number: number,
          district_id: districtId, object_type: type, address, area_sqm: area,
          purpose, cadastral_value: 0, owner_id: Number(user.user_id),
        };
        state.property_objects.push(object);
        return object;
      });
      sendJson(res, 201, { ok: true, object_id: result.object_id });
      return;
    }

    if (normalizedRoute === '/requests' && method === 'GET') {
      const user = await requireUser(ctx, req, res);
      const state = await ctx.store.snapshot();
      const filters = Object.fromEntries(url.searchParams.entries());
      sendJson(res, 200, { requests: requestList(state, user, filters) });
      return;
    }

    if (normalizedRoute === '/requests' && method === 'POST') {
      const user = await requireRole(await requireUser(ctx, req, res), ['applicant']);
      const { fields, file } = await readMultipart(req);
      const objectId = Number(fields.object_id);
      const operationId = Number(fields.operation_type_id);
      const description = text(fields.description, 5000);
      const category = text(fields.doc_category || 'Иной документ', 64);
      if (textLength(description) < 10) throw new HttpError(400, 'Описание обращения должно содержать не менее 10 символов');
      if (!DOCUMENT_CATEGORIES.includes(category)) throw new HttpError(400, 'Неизвестная категория документа');
      const upload = file ? validateFile(file) : null;

      const requestId = await ctx.store.update(async (state) => {
        const object = state.property_objects.find((row) => Number(row.object_id) === objectId && Number(row.owner_id) === Number(user.user_id));
        if (!object) throw new HttpError(403, 'Объект не найден или принадлежит другому заявителю');
        const operation = state.operation_types.find((row) => Number(row.operation_type_id) === operationId);
        if (!operation) throw new HttpError(404, 'Вид кадастровых работ не найден');
        const id = nextId(state, 'cadastral_requests', 'request_id');
        const now = dateTime();
        const request = {
          request_id: id,
          request_number: `КАД-${new Date().getUTCFullYear()}-${String(id).padStart(4, '0')}`,
          applicant_id: Number(user.user_id), specialist_id: null, object_id: objectId,
          operation_type_id: operationId, status: 'Новая', description,
          decision_comment: null, due_date: addWorkdays(dateOnly(), Number(operation.norm_days)),
          created_at: now, updated_at: now,
        };
        state.cadastral_requests.push(request);
        state.status_history.push({
          history_id: nextId(state, 'status_history', 'history_id'), request_id: id,
          changed_by: Number(user.user_id), old_status: '', new_status: 'Новая',
          comment: 'Заявка подана заявителем', changed_at: now,
        });
        if (upload) {
          const storedFilename = `${crypto.randomBytes(16).toString('hex')}.${upload.extension}`;
          await ctx.store.writeUpload(storedFilename, upload.buffer);
          state.request_documents.push({
            document_id: nextId(state, 'request_documents', 'document_id'), request_id: id,
            uploaded_by: Number(user.user_id), doc_category: category,
            original_filename: upload.original_filename, stored_filename: storedFilename,
            mime_type: upload.mime_type, file_size: upload.file_size, uploaded_at: now,
          });
        }
        return id;
      });
      sendJson(res, 201, { ok: true, request_id: requestId });
      return;
    }

    let match = normalizedRoute.match(/^\/requests\/(\d+)$/);
    if (match && method === 'GET') {
      const user = await requireUser(ctx, req, res);
      const state = await ctx.store.snapshot();
      sendJson(res, 200, requestDetail(state, Number(match[1]), user));
      return;
    }

    match = normalizedRoute.match(/^\/requests\/(\d+)\/decision$/);
    if (match && method === 'POST') {
      const user = await requireRole(await requireUser(ctx, req, res), ['specialist', 'admin']);
      const requestId = Number(match[1]);
      const input = await readJson(req);
      const status = text(input.status, 32);
      const comment = text(input.comment, 5000);
      if (!['В работе', 'Приостановлена', 'Одобрена', 'Отклонена'].includes(status)) {
        throw new HttpError(400, 'Недопустимый новый статус');
      }
      if (['Одобрена', 'Отклонена'].includes(status) && textLength(comment) < 3) {
        throw new HttpError(400, 'Для одобрения или отклонения необходимо указать заключение');
      }
      const result = await ctx.store.update((state) => {
        const request = findRawRequest(state, requestId, user);
        if (user.role === 'specialist' && Number(request.specialist_id) !== Number(user.user_id)) {
          throw new HttpError(403, 'Заявка назначена другому специалисту');
        }
        if (['Одобрена', 'Отклонена'].includes(request.status)) throw new HttpError(409, 'Завершенную заявку изменить нельзя');
        if (request.status === status) throw new HttpError(409, 'Этот статус уже установлен');
        const oldStatus = request.status;
        const now = dateTime();
        request.status = status;
        request.decision_comment = comment || request.decision_comment;
        request.updated_at = now;
        state.status_history.push({
          history_id: nextId(state, 'status_history', 'history_id'), request_id: requestId,
          changed_by: Number(user.user_id), old_status: oldStatus, new_status: status,
          comment, changed_at: now,
        });
        let extractNumber = null;
        if (status === 'Одобрена') {
          let extract = state.cadastral_extracts.find((row) => Number(row.request_id) === requestId);
          if (!extract) {
            extractNumber = `ВЫП-${new Date().getUTCFullYear()}-${String(requestId).padStart(4, '0')}`;
            const row = requestRow(state, request);
            const summary = buildExtractText(row, extractNumber, now);
            extract = {
              extract_id: nextId(state, 'cadastral_extracts', 'extract_id'), request_id: requestId,
              extract_number: extractNumber, issued_by: Number(user.user_id),
              summary_text: summary, issued_at: now,
            };
            state.cadastral_extracts.push(extract);
          } else {
            extractNumber = extract.extract_number;
          }
        }
        return { status, extract_number: extractNumber };
      });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    match = normalizedRoute.match(/^\/requests\/(\d+)\/assign$/);
    if (match && method === 'POST') {
      const user = await requireRole(await requireUser(ctx, req, res), ['admin']);
      const requestId = Number(match[1]);
      const input = await readJson(req);
      const specialistId = Number(input.specialist_id);
      const comment = text(input.comment, 2000);
      if (!Number.isInteger(specialistId) || specialistId < 1) throw new HttpError(400, 'Выберите специалиста');
      await ctx.store.update((state) => {
        const request = findRawRequest(state, requestId, user);
        const specialist = state.users.find((row) => Number(row.user_id) === specialistId && row.role === 'specialist' && Number(row.is_active) === 1);
        if (!specialist) throw new HttpError(404, 'Активный специалист не найден');
        request.specialist_id = specialistId;
        request.updated_at = dateTime();
        state.status_history.push({
          history_id: nextId(state, 'status_history', 'history_id'), request_id: requestId,
          changed_by: Number(user.user_id), old_status: request.status, new_status: request.status,
          comment: `Назначен специалист: ${specialist.full_name}${comment ? `. ${comment}` : ''}`,
          changed_at: dateTime(),
        });
      });
      sendJson(res, 200, { ok: true });
      return;
    }

    match = normalizedRoute.match(/^\/requests\/(\d+)\/extract$/);
    if (match && method === 'GET') {
      const user = await requireUser(ctx, req, res);
      const requestId = Number(match[1]);
      const state = await ctx.store.snapshot();
      findRawRequest(state, requestId, user);
      const extract = state.cadastral_extracts.find((row) => Number(row.request_id) === requestId);
      if (!extract) throw new HttpError(404, 'Выписка еще не сформирована');
      sendBuffer(res, 200, Buffer.from(extract.summary_text, 'utf8'), 'text/plain; charset=utf-8', `${extract.extract_number}.txt`);
      return;
    }

    match = normalizedRoute.match(/^\/documents\/(\d+)\/(view|download)$/);
    if (match && method === 'GET') {
      const user = await requireUser(ctx, req, res);
      const documentId = Number(match[1]);
      const state = await ctx.store.snapshot();
      const document = state.request_documents.find((row) => Number(row.document_id) === documentId);
      if (!document) throw new HttpError(404, 'Документ не найден');
      const request = state.cadastral_requests.find((row) => Number(row.request_id) === Number(document.request_id));
      if (!request || !canAccessRequest(user, request)) throw new HttpError(403, 'Нет доступа к этому документу');
      const body = await ctx.store.readUpload(document.stored_filename);
      let disposition = match[2] === 'view' ? 'inline' : 'attachment';
      if (disposition === 'inline' && !document.mime_type.startsWith('image/') && !document.mime_type.startsWith('text/')
        && document.mime_type !== 'application/pdf') {
        disposition = 'attachment';
      }
      const contentType = document.mime_type.startsWith('text/') && !document.mime_type.includes('charset')
        ? `${document.mime_type}; charset=utf-8` : document.mime_type;
      sendBuffer(res, 200, body, contentType, document.original_filename, disposition);
      return;
    }

    if (normalizedRoute === '/analytics' && method === 'GET') {
      await requireRole(await requireUser(ctx, req, res), ['specialist', 'admin']);
      const state = await ctx.store.snapshot();
      const requests = state.cadastral_requests;
      const count = (statuses) => requests.filter((row) => statuses.includes(row.status)).length;
      const byOperation = state.operation_types.map((operation) => ({
        label: operation.title,
        cnt: requests.filter((row) => Number(row.operation_type_id) === Number(operation.operation_type_id)).length,
      }));
      const byDistrict = state.cadastral_districts.map((district) => {
        const objectIds = state.property_objects.filter((row) => Number(row.district_id) === Number(district.district_id)).map((row) => Number(row.object_id));
        return { label: district.district_name, cnt: requests.filter((row) => objectIds.includes(Number(row.object_id))).length };
      });
      sendJson(res, 200, {
        kpi: {
          total: requests.length,
          new: count(['Новая']),
          in_progress: count(['В работе']),
          approved: count(['Одобрена']),
          other: count(['Отклонена', 'Приостановлена']),
        },
        by_operation: byOperation,
        by_district: byDistrict,
      });
      return;
    }

    if (normalizedRoute === '/users' && method === 'GET') {
      await requireRole(await requireUser(ctx, req, res), ['admin']);
      const state = await ctx.store.snapshot();
      sendJson(res, 200, { users: state.users.map(publicUser) });
      return;
    }
    if (normalizedRoute === '/users' && method === 'POST') {
      await requireRole(await requireUser(ctx, req, res), ['admin']);
      const input = await readJson(req);
      const user = await ctx.store.update((state) => createUser(state, input, text(input.role, 20)));
      sendJson(res, 201, { user });
      return;
    }

    match = normalizedRoute.match(/^\/users\/(\d+)\/toggle$/);
    if (match && method === 'POST') {
      const admin = await requireRole(await requireUser(ctx, req, res), ['admin']);
      const targetId = Number(match[1]);
      const result = await ctx.store.update((state) => {
        const target = state.users.find((row) => Number(row.user_id) === targetId);
        if (!target) throw new HttpError(404, 'Пользователь не найден');
        if (targetId === Number(admin.user_id) || target.role === 'admin') {
          throw new HttpError(403, 'Учетная запись администратора защищена от блокировки');
        }
        target.is_active = Number(target.is_active) === 1 ? 0 : 1;
        return { is_active: target.is_active };
      });
      if (Number(result.is_active) === 0) {
        for (const [sid, session] of ctx.sessions.entries()) {
          if (Number(session.userId) === targetId) ctx.sessions.delete(sid);
        }
      }
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (normalizedRoute === '/export/csv' && method === 'GET') {
      const user = await requireRole(await requireUser(ctx, req, res), ['admin']);
      const state = await ctx.store.snapshot();
      const rows = requestList(state, user);
      const header = ['Номер заявки', 'Статус', 'Код работ', 'Вид работ', 'Кадастровый номер', 'Адрес', 'Район', 'Заявитель', 'Специалист', 'Плановый срок'];
      const lines = [header.map(csvCell).join(';')];
      for (const row of rows) {
        lines.push([
          row.request_number, row.status, row.operation_code, row.operation_title,
          row.cadastral_number, row.address, row.district_name, row.applicant_name,
          row.specialist_name ?? '', row.due_date,
        ].map(csvCell).join(';'));
      }
      const body = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8')]);
      sendBuffer(res, 200, body, 'text/csv; charset=utf-8', 'cadastral_report.csv');
      return;
    }

    if (normalizedRoute === '/export/json' && method === 'GET') {
      const user = await requireRole(await requireUser(ctx, req, res), ['admin']);
      const state = await ctx.store.snapshot();
      const rows = requestList(state, user);
      sendJson(res, 200, { generated_at: new Date().toISOString(), total: rows.length, requests: rows }, {
        'Content-Disposition': contentDisposition('attachment', 'cadastral_registry.json'),
      });
      return;
    }

    throw new HttpError(404, 'Маршрут не найден');
  } catch (error) {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (error instanceof HttpError) {
      sendJson(res, error.status, { error: error.message });
      return;
    }
    console.error('[api]', error);
    sendJson(res, 500, { error: 'Внутренняя ошибка сервера' });
  }
}

module.exports = { handleApi, currentUser, requestList, requestDetail, buildExtractText };
