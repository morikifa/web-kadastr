'use strict';

const { describe, before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createSandboxServer } = require('../sandbox/server');
const { Store } = require('../sandbox/store');

const root = path.resolve(__dirname, '..');
let dataDir;
let app;
let base;

class Client {
  constructor() {
    this.cookie = '';
  }

  async request(route, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (this.cookie) headers.cookie = this.cookie;
    let body = options.body;
    if (Object.hasOwn(options, 'json')) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.json);
    }
    const response = await fetch(`${base}${route}`, {
      method: options.method || (Object.hasOwn(options, 'json') || body ? 'POST' : 'GET'),
      headers,
      body,
      redirect: 'manual',
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const buffer = Buffer.from(await response.arrayBuffer());
    const contentType = response.headers.get('content-type') || '';
    let data = null;
    if (contentType.includes('application/json') && buffer.length) data = JSON.parse(buffer.toString('utf8'));
    return { status: response.status, headers: response.headers, buffer, data, text: buffer.toString('utf8') };
  }

  async login(login, password) {
    return this.request('/api/auth/login', { json: { login, password } });
  }
}

before(async () => {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kadastr-api-'));
  app = await createSandboxServer({ dataDir, seedDir: path.join(root, 'uploads') });
  await new Promise((resolve) => app.server.listen(0, '0.0.0.0', resolve));
  base = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  if (app) await new Promise((resolve) => app.server.close(resolve));
  if (dataDir) await fs.rm(dataDir, { recursive: true, force: true });
});

describe('sandbox HTTP and API', { concurrency: false }, () => {
  test('public pages, private files and unauthorized API responses', async () => {
    const client = new Client();
    const login = await client.request('/static/login.html');
    assert.equal(login.status, 200);
    assert.match(login.text, /id="loginForm"/);
    const script = await client.request('/static/app.js');
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /javascript/);
    const rootPage = await client.request('/');
    assert.equal(rootPage.status, 302);
    assert.equal(rootPage.headers.get('location'), '/static/login.html');
    assert.equal((await client.request('/api/auth/me')).data.user, null);
    assert.equal((await client.request('/api/requests')).status, 401);
    assert.equal((await client.request('/uploads/scan_pravo_208.png')).status, 404);
    assert.equal((await client.request('/sandbox/data/state.json')).status, 404);
    assert.equal((await client.request('/database/cadastral_mysql.sql')).status, 404);
    assert.equal((await client.request('/api/not-a-route')).status, 404);
  });

  test('administrator login, registry, analytics and exports', async () => {
    const client = new Client();
    assert.equal((await client.login('admin', 'wrong-password')).status, 401);
    const login = await client.login('admin', 'admin123');
    assert.equal(login.status, 200);
    assert.equal(login.data.user.role, 'admin');
    assert.equal(Object.hasOwn(login.data.user, 'password_hash'), false);
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
    assert.match(login.headers.get('set-cookie'), /SameSite=Lax/);
    assert.match(login.headers.get('set-cookie'), /Max-Age=43200/);

    const me = await client.request('/api/auth/me');
    assert.equal(me.data.user.login, 'admin');
    const reference = await client.request('/api/reference');
    assert.equal(reference.data.districts.length, 4);
    assert.equal(reference.data.operations.length, 5);
    assert.equal(reference.data.specialists.length, 2);
    const requests = await client.request('/api/requests');
    assert.equal(requests.status, 200);
    assert.equal(requests.data.requests.length, 5);
    const filtered = await client.request('/api/requests?q=23%3A43&district_id=2');
    assert.equal(filtered.data.requests.length, 3);
    const analytics = await client.request('/api/analytics');
    assert.deepEqual(analytics.data.kpi, { total: 5, new: 1, in_progress: 1, approved: 1, other: 2 });

    const csv = await client.request('/api/export/csv');
    assert.equal(csv.status, 200);
    assert.deepEqual([...csv.buffer.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.match(csv.headers.get('content-disposition'), /cadastral_report\.csv/);
    assert.match(csv.text, /КАД-2026-0001/);
    const json = await client.request('/api/export/json');
    assert.equal(json.data.total, 5);
    assert.equal(json.data.requests.length, 5);
    assert.match(json.headers.get('content-disposition'), /cadastral_registry\.json/);
    const page = await client.request('/');
    assert.equal(page.status, 200);
    assert.match(page.text, /id="appRoot"/);
  });

  test('applicants can read only their own objects, requests and documents', async () => {
    const ivanov = new Client();
    assert.equal((await ivanov.login('ivanov', 'user123')).status, 200);
    const requests = await ivanov.request('/api/requests');
    assert.equal(requests.data.requests.length, 2);
    assert.equal(requests.data.requests.every((row) => row.applicant_id === 4), true);
    const objects = await ivanov.request('/api/objects');
    assert.equal(objects.data.objects.length, 2);
    assert.equal(objects.data.objects.every((row) => row.owner_id === 4), true);
    assert.equal((await ivanov.request('/api/requests/2')).status, 403);
    assert.equal((await ivanov.request('/api/requests/2/decision', { json: { status: 'В работе', comment: '' } })).status, 403);
    assert.equal((await ivanov.request('/api/users')).status, 403);
    assert.equal((await ivanov.request('/api/export/json')).status, 403);
    assert.equal((await ivanov.request('/api/documents/1/view')).status, 200);

    const petrov = new Client();
    assert.equal((await petrov.login('petrov', 'user123')).status, 200);
    assert.equal((await petrov.request('/api/requests/1')).status, 403);
    assert.equal((await petrov.request('/api/documents/1/view')).status, 403);
    assert.equal((await petrov.request('/api/objects')).data.objects.length, 2);
  });

  test('document preview and download enforce MIME and disposition', async () => {
    const ivanov = new Client();
    await ivanov.login('ivanov', 'user123');
    const text = await ivanov.request('/api/documents/1/view');
    assert.equal(text.status, 200);
    assert.match(text.headers.get('content-type'), /text\/plain/);
    assert.match(text.headers.get('content-disposition'), /inline/);
    assert.match(text.text, /МЕЖЕВОЙ ПЛАН/);

    const specialist = new Client();
    await specialist.login('spec1', 'spec123');
    const image = await specialist.request('/api/documents/3/view');
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.equal(image.buffer.length, 18112);
    const download = await specialist.request('/api/documents/3/download');
    assert.match(download.headers.get('content-disposition'), /attachment/);
    assert.equal((await specialist.request('/api/users')).status, 403);
    assert.equal((await specialist.request('/api/export/csv')).status, 403);
    assert.equal((await specialist.request('/api/analytics')).status, 200);
  });

  test('specialist decisions require assignment and conclusion and create an extract', async () => {
    const otherSpecialist = new Client();
    await otherSpecialist.login('spec2', 'spec123');
    const forbidden = await otherSpecialist.request('/api/requests/2/decision', {
      json: { status: 'Приостановлена', comment: 'Чужая заявка' },
    });
    assert.equal(forbidden.status, 403);

    const specialist = new Client();
    await specialist.login('spec1', 'spec123');
    const noComment = await specialist.request('/api/requests/2/decision', {
      json: { status: 'Одобрена', comment: '' },
    });
    assert.equal(noComment.status, 400);
    const approved = await specialist.request('/api/requests/2/decision', {
      json: { status: 'Одобрена', comment: 'Реконструкция и комплект документов проверены.' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.ok, true);
    assert.match(approved.data.extract_number, /^ВЫП-\d{4}-0002$/);

    const detail = await specialist.request('/api/requests/2');
    assert.equal(detail.data.request.status, 'Одобрена');
    assert.equal(detail.data.extract.request_id, 2);
    assert.match(detail.data.extract.summary_text, /УЧЕБНЫЙ ОБРАЗЕЦ/);
    assert.equal(detail.data.history.at(-1).new_status, 'Одобрена');
    const repeated = await specialist.request('/api/requests/2/decision', {
      json: { status: 'В работе', comment: 'Повторное изменение' },
    });
    assert.equal(repeated.status, 409);

    const petrov = new Client();
    await petrov.login('petrov', 'user123');
    const extract = await petrov.request('/api/requests/2/extract');
    assert.equal(extract.status, 200);
    assert.match(extract.text, /КАДАСТРОВАЯ ВЫПИСКА/);
    assert.match(extract.headers.get('content-disposition'), /attachment/);
  });

  test('administrator assigns a specialist and the assignee can process the request', async () => {
    const admin = new Client();
    await admin.login('admin', 'admin123');
    const assigned = await admin.request('/api/requests/4/assign', {
      json: { specialist_id: 3, comment: 'Прошу проверить комплект документов.' },
    });
    assert.equal(assigned.status, 200);
    const detail = await admin.request('/api/requests/4');
    assert.equal(detail.data.request.specialist_id, 3);
    assert.equal(detail.data.request.specialist_name, 'Сергеев Сергей Сергеевич');
    assert.match(detail.data.history.at(-1).comment, /Прошу проверить комплект документов/);

    const specialist = new Client();
    await specialist.login('spec2', 'spec123');
    const decision = await specialist.request('/api/requests/4/decision', {
      json: { status: 'В работе', comment: 'Принято в работу после назначения.' },
    });
    assert.equal(decision.status, 200);
    const wrongSpecialist = new Client();
    await wrongSpecialist.login('spec1', 'spec123');
    assert.equal((await wrongSpecialist.request('/api/requests/4/decision', {
      json: { status: 'Приостановлена', comment: 'Не мой исполнитель' },
    })).status, 403);
  });

  test('administrator maintains references and users with role protections', async () => {
    const admin = new Client();
    await admin.login('admin', 'admin123');
    const operation = await admin.request('/api/reference/operations', {
      json: { code: 'gku-06', title: 'Тестовый вид работ', norm_days: 3, state_duty: 100, description: 'Проверка' },
    });
    assert.equal(operation.status, 201);
    assert.equal((await admin.request('/api/reference/operations', {
      json: { code: 'GKU-06', title: 'Дубликат', norm_days: 3, state_duty: 100 },
    })).status, 409);
    assert.equal((await admin.request('/api/reference/districts', {
      json: { district_code: '23:50', district_name: 'Тестовый район', region_name: 'Краснодарский край' },
    })).status, 201);
    assert.equal((await admin.request('/api/reference/districts', {
      json: { district_code: '23:50', district_name: 'Дубликат', region_name: 'Краснодарский край' },
    })).status, 409);

    const created = await admin.request('/api/users', {
      json: { full_name: 'Новый Специалист Тестовый', login: 'new_spec', password: 'spec123', role: 'specialist' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.user.role, 'specialist');
    assert.equal(Object.hasOwn(created.data.user, 'password_hash'), false);
    const userId = created.data.user.user_id;
    assert.equal((await admin.request('/api/users', {
      json: { full_name: 'Второй Администратор', login: 'admin2', password: 'admin123', role: 'admin' },
    })).status, 403);
    assert.equal((await admin.request('/api/users/1/toggle', { method: 'POST' })).status, 403);

    const blocked = await admin.request(`/api/users/${userId}/toggle`, { method: 'POST' });
    assert.equal(blocked.data.is_active, 0);
    const newSpecialist = new Client();
    assert.equal((await newSpecialist.login('new_spec', 'spec123')).status, 403);
    assert.equal((await admin.request(`/api/users/${userId}/toggle`, { method: 'POST' })).data.is_active, 1);
    assert.equal((await newSpecialist.login('new_spec', 'spec123')).status, 200);
    assert.equal((await newSpecialist.request('/api/reference/operations', {
      json: { code: 'NOPE', title: 'Запрещено', norm_days: 1, state_duty: 0 },
    })).status, 403);
    assert.equal((await newSpecialist.request('/api/analytics')).status, 200);
  });

  test('applicant creates an object and a request with a validated attachment', async () => {
    const client = new Client();
    await client.login('ivanov', 'user123');
    const invalid = await client.request('/api/objects', {
      json: { cadastral_number: '23:07:0301004:900', district_id: 2, object_type: 'Земельный участок', area_sqm: 25.5, address: 'г. Краснодар, тестовый адрес' },
    });
    assert.equal(invalid.status, 400);
    const object = await client.request('/api/objects', {
      json: { cadastral_number: '23:43:0105012:900', district_id: 2, object_type: 'Земельный участок', area_sqm: 25.5, address: 'г. Краснодар, тестовый адрес', purpose: 'Тестирование' },
    });
    assert.equal(object.status, 201);
    const objectId = object.data.object_id;
    assert.equal((await client.request('/api/objects', {
      json: { cadastral_number: '23:43:0105012:900', district_id: 2, object_type: 'Земельный участок', area_sqm: 25.5, address: 'г. Краснодар, тестовый адрес' },
    })).status, 409);

    const form = new FormData();
    form.append('object_id', String(objectId));
    form.append('operation_type_id', '2');
    form.append('description', 'Тестовая заявка с приложенным текстовым межевым планом.');
    form.append('doc_category', 'Межевой план');
    form.append('file', new Blob(['Тестовый межевой план\n'], { type: 'text/plain' }), 'test_plan.txt');
    const created = await client.request('/api/requests', { body: form });
    assert.equal(created.status, 201, created.text);
    const requestId = created.data.request_id;
    const detail = await client.request(`/api/requests/${requestId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.request.applicant_id, 4);
    assert.equal(detail.data.documents.length, 1);
    assert.equal(detail.data.documents[0].original_filename, 'test_plan.txt');
    assert.match(detail.data.request.due_date, /^\d{4}-\d{2}-\d{2}$/);
    const document = await client.request(`/api/documents/${detail.data.documents[0].document_id}/view`);
    assert.equal(document.text, 'Тестовый межевой план\n');

    const beforeInvalid = await client.request('/api/requests');
    const badForm = new FormData();
    badForm.append('object_id', String(objectId));
    badForm.append('operation_type_id', '2');
    badForm.append('description', 'Заявка с поддельным изображением должна быть отклонена.');
    badForm.append('doc_category', 'Схема участка');
    badForm.append('file', new Blob(['not an image'], { type: 'image/png' }), 'fake.png');
    assert.equal((await client.request('/api/requests', { body: badForm })).status, 415);
    const afterInvalid = await client.request('/api/requests');
    assert.equal(afterInvalid.data.requests.length, beforeInvalid.data.requests.length);
  });

  test('registration opens a session, duplicate login fails and logout closes access', async () => {
    const client = new Client();
    const input = {
      full_name: 'Новый Заявитель Тестовый', phone: '+7-900-000-00-00',
      email: 'new.user@example.test', login: 'new_user', password: 'user123',
    };
    const registered = await client.request('/api/auth/register', { json: input });
    assert.equal(registered.status, 201);
    assert.equal(registered.data.user.role, 'applicant');
    assert.equal((await client.request('/api/auth/me')).data.user.login, 'new_user');
    assert.equal((await new Client().request('/api/auth/register', { json: input })).status, 409);
    assert.equal((await client.request('/api/auth/logout', { method: 'POST' })).status, 200);
    assert.equal((await client.request('/api/auth/me')).data.user, null);
    assert.equal((await client.request('/api/requests')).status, 401);
    assert.equal((await client.login('new_user', 'user123')).status, 200);
  });

  test('JSON state and uploaded documents persist across store restarts', async () => {
    const raw = JSON.parse(await fs.readFile(path.join(dataDir, 'state.json'), 'utf8'));
    assert.equal(raw.users.some((row) => row.login === 'new_user'), true);
    assert.equal(raw.operation_types.some((row) => row.code === 'GKU-06'), true);
    const document = raw.request_documents.find((row) => row.original_filename === 'test_plan.txt');
    assert.ok(document);
    const uploaded = await fs.readFile(path.join(dataDir, 'uploads', document.stored_filename), 'utf8');
    assert.equal(uploaded, 'Тестовый межевой план\n');

    const restarted = await new Store({ dataDir, seedDir: path.join(root, 'uploads') }).init();
    const state = await restarted.snapshot();
    assert.equal(state.users.some((row) => row.login === 'new_user'), true);
    assert.equal(state.cadastral_requests.some((row) => row.request_id === document.request_id), true);
  });
});
