'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const createSeed = require('../sandbox/seed');
const { publicUser } = require('../sandbox/security');
const { requestList, requestDetail } = require('../sandbox/api');

const root = path.resolve(__dirname, '..');
const commonSource = fs.readFileSync(path.join(root, 'static/common.js'), 'utf8');
const authSource = fs.readFileSync(path.join(root, 'static/auth.js'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'static/app.js'), 'utf8');

function response(body, status = 200, contentType = 'application/json') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : null },
    json: async () => body,
    text: async () => typeof body === 'string' ? body : JSON.stringify(body),
  };
}

async function waitFor(predicate, message, timeout = 2500) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error(message);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function createDom(file, url) {
  return new JSDOM(fs.readFileSync(path.join(root, 'static', file), 'utf8'), {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
}

test('login page switches forms, toggles password and displays API errors', async () => {
  const dom = createDom('login.html', 'https://kadastr.test/static/login.html');
  const { window } = dom;
  window.fetch = async () => response({ error: 'Неверный логин или пароль' }, 401);
  window.eval(commonSource);
  window.eval(authSource);

  window.document.getElementById('toRegisterBtn').click();
  assert.equal(window.document.getElementById('loginCard').style.display, 'none');
  assert.equal(window.document.getElementById('registerCard').style.display, 'block');
  window.document.getElementById('toLoginBtn').click();
  assert.equal(window.document.getElementById('loginCard').style.display, 'block');
  assert.equal(window.document.getElementById('registerCard').style.display, 'none');

  const toggle = window.document.getElementById('togglePass');
  toggle.checked = true;
  toggle.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(window.document.getElementById('passwordInput').type, 'text');
  window.document.getElementById('loginInput').value = 'admin';
  window.document.getElementById('passwordInput').value = 'wrong';
  window.document.getElementById('loginForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await waitFor(() => window.document.getElementById('loginAlert').textContent.includes('Неверный логин'), 'Login error was not rendered');
  assert.equal(window.document.querySelector('#loginForm button[type="submit"]').disabled, false);
  window.close();
});

test('administrator cabinet renders registry, filters and request detail without runtime errors', async () => {
  const dom = createDom('index.html', 'https://kadastr.test/');
  const { window } = dom;
  const state = createSeed();
  const admin = publicUser(state.users.find((row) => row.login === 'admin'));
  const requestedUrls = [];
  window.fetch = async (url) => {
    const value = String(url);
    requestedUrls.push(value);
    if (value === '/api/auth/me') return response({ user: admin });
    if (value === '/api/reference') {
      return response({
        districts: state.cadastral_districts,
        operations: state.operation_types,
        specialists: state.users.filter((row) => row.role === 'specialist').map((row) => ({ user_id: row.user_id, full_name: row.full_name })),
      });
    }
    if (value.startsWith('/api/requests?')) {
      const parsed = new URL(value, 'https://kadastr.test');
      return response({ requests: requestList(state, admin, Object.fromEntries(parsed.searchParams.entries())) });
    }
    const detailMatch = value.match(/^\/api\/requests\/(\d+)$/);
    if (detailMatch) return response(requestDetail(state, Number(detailMatch[1]), admin));
    return response({ error: `Unexpected test URL: ${value}` }, 500);
  };
  window.eval(commonSource);
  window.eval(appSource);

  await waitFor(() => window.document.querySelectorAll('.req-card').length === 5, 'Registry cards were not rendered');
  assert.match(window.document.getElementById('userBadge').textContent, /АЛЕКСАНДРОВ/);
  assert.match(window.document.getElementById('navTabs').textContent, /Пользователи/);
  assert.equal(window.document.getElementById('globalAlert').textContent, '');

  const search = window.document.querySelector('.filter-bar input');
  search.value = '23:43';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  await waitFor(() => requestedUrls.some((url) => url.includes('q=23%3A43')), 'Debounced search request was not sent');
  await waitFor(() => window.document.querySelectorAll('.req-card').length === 3, 'Filtered cards were not rendered');

  window.eval('renderDetailView(4)');
  await waitFor(() => window.document.querySelector('h1')?.textContent.includes('Постановка объекта'), 'Detail view was not rendered');
  assert.match(window.document.getElementById('appRoot').textContent, /История обработки заявки/);
  assert.match(window.document.getElementById('appRoot').textContent, /Комментарий к назначению/);
  assert.equal(window.document.getElementById('globalAlert').textContent, '');
  assert.ok(window.document.querySelectorAll('.table-scroll').length >= 3);
  window.close();
});
