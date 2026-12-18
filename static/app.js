let CURRENT_USER = null;
let REF_DATA = null;
let ACTIVE_TAB = "requests";

const roleNames = {
  applicant: "Заявитель",
  specialist: "Кадастровый специалист",
  admin: "Администратор",
};

const roleTabs = {
  applicant:  [["requests", "Мои заявки"], ["submit", "Подать заявку"], ["objects", "Мои объекты"]],
  specialist: [["requests", "Очередь заявок"], ["analytics", "Статистика"]],
  admin:      [["requests", "Реестр заявок"], ["analytics", "Аналитика"], ["users", "Пользователи"], ["references", "Справочники"]],
};

const root = document.getElementById("appRoot");
const globalAlert = document.getElementById("globalAlert");

async function initApp() {
  try {
    const me = await apiFetch("/api/auth/me");
    if (!me.user) {
      window.location.href = "/static/login.html";
      return;
    }
    CURRENT_USER = me.user;
    REF_DATA = await apiFetch("/api/reference");
    document.getElementById("userBadge").textContent =
      CURRENT_USER.full_name.toUpperCase() + " — " + roleNames[CURRENT_USER.role].toUpperCase();
    renderNav();
    switchTab("requests");
  } catch (err) {
    showAlert(globalAlert, err.message);
  }
}

function renderNav() {
  const nav = document.getElementById("navTabs");
  clearEl(nav);
  for (const [id, title] of roleTabs[CURRENT_USER.role]) {
    nav.appendChild(el("button", {
      class: "btn" + (ACTIVE_TAB === id ? " active" : ""),
      onclick: () => switchTab(id),
    }, title));
  }
  nav.appendChild(el("button", {
    class: "btn",
    onclick: async () => {
      await apiFetch("/api/auth/logout", { method: "POST" });
      window.location.href = "/static/login.html";
    },
  }, "Выход"));
}

function switchTab(tab) {
  if (!CURRENT_USER || !roleTabs[CURRENT_USER.role].some(([id]) => id === tab)) {
    showAlert(globalAlert, "У вашей роли нет доступа к этому разделу");
    return;
  }
  ACTIVE_TAB = tab;
  showAlert(globalAlert, "");
  renderNav();
  const renderers = {
    requests: renderRequestsView,
    objects: renderObjectsView,
    submit: renderSubmitView,
    analytics: renderAnalyticsView,
    users: renderUsersView,
    references: renderReferencesView,
  };
  root.setAttribute("aria-busy", "true");
  Promise.resolve(renderers[tab]())
    .catch((error) => showAlert(globalAlert, error.message))
    .finally(() => root.setAttribute("aria-busy", "false"));
}

async function renderRequestsView() {
  clearEl(root);
  root.appendChild(el("div", { class: "hero-title" }, "КАДАСТРОВЫЙ ПОРТАЛ"));
  root.appendChild(el("p", { class: "hero-sub" }, "« Единая информационная система приема, экспертизы и учета кадастровых заявок »"));

  const qInput = el("input", { placeholder: "Номер заявки, кадастровый номер, адрес или заявитель" });
  const stSel  = el("select");
  stSel.appendChild(el("option", { value: "" }, "Все статусы"));
  for (const s of ["Новая", "В работе", "Приостановлена", "Одобрена", "Отклонена"]) {
    stSel.appendChild(el("option", { value: s }, s));
  }
  const dSel = el("select");
  dSel.appendChild(el("option", { value: "" }, "Все районы"));
  for (const d of REF_DATA.districts) {
    dSel.appendChild(el("option", { value: d.district_id }, d.district_name));
  }

  const counter = el("div", { style: "font-size:13px;color:#666560;margin-bottom:10px;" });
  const grid = el("div", { class: "grid-3" });
  let listVersion = 0;

  async function loadList() {
    const version = ++listVersion;
    counter.textContent = "Загрузка заявок…";
    const qs = new URLSearchParams();
    if (qInput.value.trim()) qs.set("q", qInput.value.trim());
    if (stSel.value) qs.set("status", stSel.value);
    if (dSel.value) qs.set("district_id", dSel.value);
    const data = await apiFetch("/api/requests?" + qs.toString());
    if (version !== listVersion) return;
    counter.textContent = "Найдено заявок: " + data.requests.length;
    clearEl(grid);
    for (const r of data.requests) {
      const card = el("div", { class: "req-card" });
      const top = el("div");
      const meta = el("div", { class: "req-meta" });
      meta.appendChild(el("span", {}, r.request_number));
      meta.appendChild(el("span", {}, r.created_at));
      top.appendChild(meta);
      top.appendChild(el("div", { class: "req-title", style: "margin:6px 0;" }, r.operation_title));
      top.appendChild(el("div", { class: "req-desc" }, r.description));
      top.appendChild(el("div", { style: "font-size:12px;color:#666560;margin-top:8px;" },
        `Объект: ${r.cadastral_number} (${r.object_type}) | Срок до: ${r.due_date} | Документов: ${r.docs_count}`
      ));
      const foot = el("div", { class: "req-foot" });
      const isDark = r.status === "Одобрена" || r.status === "Отклонена";
      foot.appendChild(el("span", { class: "badge" + (isDark ? " badge-dark" : "") }, r.status));
      foot.appendChild(el("button", { class: "btn btn-dark", onclick: () => renderDetailView(r.request_id) }, "Карточка →"));
      card.appendChild(top);
      card.appendChild(foot);
      grid.appendChild(card);
    }
    if (data.requests.length === 0) {
      grid.appendChild(el("div", { class: "panel empty-cell" }, "Заявки по заданным условиям не найдены"));
    }
  }

  const bar = el("div", { class: "filter-bar" });
  bar.appendChild(qInput);
  bar.appendChild(stSel);
  bar.appendChild(dSel);
  bar.appendChild(el("button", { class: "btn btn-dark", onclick: loadList }, "Найти"));
  bar.appendChild(el("button", { class: "btn", onclick: () => { qInput.value = ""; stSel.value = ""; dSel.value = ""; loadList(); } }, "Сбросить"));

  let searchTimer = null;
  qInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadList, 250);
  });
  stSel.addEventListener("change", loadList);
  dSel.addEventListener("change", loadList);

  root.appendChild(el("h2", { class: "section-title" }, "Реестр кадастровых заявок"));
  root.appendChild(bar);
  root.appendChild(counter);
  root.appendChild(grid);
  await loadList();
}

async function renderDetailView(requestId) {
  clearEl(root);
  const data = await apiFetch("/api/requests/" + requestId);
  const r = data.request;

  root.appendChild(el("button", { class: "btn", style: "margin-bottom:14px;", onclick: () => switchTab("requests") }, "← К списку заявок"));
  root.appendChild(el("div", { style: "font-size:12px;color:#666560;" }, `${r.operation_code} — ${r.request_number}`));
  root.appendChild(el("h1", { class: "section-title" }, r.operation_title));

  const cols = el("div", { class: "grid-2" });
  const tbl = el("table");
  const rows = [
    ["Номер заявки", r.request_number],
    ["Дата подачи / Срок", `${r.created_at} — до ${r.due_date}`],
    ["Заявитель", r.applicant_name],
    ["Специалист", r.specialist_name || "Не назначен"],
    ["Кадастровый номер", r.cadastral_number],
    ["Объект и площадь", `${r.object_type}, ${r.area_sqm} кв. м`],
    ["Адрес объекта", r.address],
  ];
  for (const [k, v] of rows) {
    const tr = el("tr");
    tr.appendChild(el("th", { style: "width:40%;" }, k));
    tr.appendChild(el("td", {}, v));
    tbl.appendChild(tr);
  }
  const left = el("div");
  left.appendChild(tbl);

  const previewHost = el("div");
  left.appendChild(previewHost);

  function openPreview(doc) {
    clearEl(previewHost);
    const box = el("div", { class: "preview-box" });
    box.appendChild(el("div", { style: "font-weight:700;margin-bottom:8px;" }, "ПРЕДПРОСМОТР: " + doc.original_filename));
    if (doc.mime_type.startsWith("image/")) {
      box.appendChild(el("img", { src: `/api/documents/${doc.document_id}/view`, alt: doc.original_filename }));
    } else if (doc.mime_type.startsWith("text/")) {
      const pre = el("pre", {}, "Загрузка...");
      box.appendChild(pre);
      apiFetch(`/api/documents/${doc.document_id}/view`)
        .then((content) => { pre.textContent = content; })
        .catch((error) => { pre.textContent = error.message; });
    } else {
      box.appendChild(el("a", { class: "btn btn-dark", href: `/api/documents/${doc.document_id}/download` }, "Скачать файл"));
    }
    previewHost.appendChild(box);
  }
  if (CURRENT_USER.role === "specialist" && data.documents.length > 0) {
    openPreview(data.documents[0]);
  }

  const right = el("div", { class: "panel" });
  right.appendChild(el("h3", { class: "section-title", style: "font-size:15px;" }, "Статус и обработка заявки"));
  right.appendChild(el("p", { style: "margin-bottom:10px;" }, "Текущий статус: " + r.status));
  if (r.decision_comment) {
    right.appendChild(el("p", { style: "margin-bottom:12px;" }, "Заключение: " + r.decision_comment));
  }
  if (data.extract) {
    right.appendChild(el("p", { style: "margin-bottom:10px;" }, `Выписка № ${data.extract.extract_number} от ${data.extract.issued_at}`));
    right.appendChild(el("a", { class: "btn btn-dark", href: `/api/requests/${r.request_id}/extract` }, "Скачать выписку"));
  }

  // Specialist/Admin decision panel for active requests.
  const canDecide = CURRENT_USER.role === "admin" || (
    CURRENT_USER.role === "specialist" && Number(r.specialist_id) === Number(CURRENT_USER.user_id)
  );
  const isActive = r.status !== "Одобрена" && r.status !== "Отклонена";
  if (canDecide && isActive) {
    const sel = el("select");
    for (const st of ["В работе", "Приостановлена", "Одобрена", "Отклонена"]) {
      sel.appendChild(el("option", { value: st }, st));
    }
    const ta = el("textarea", { rows: 4, placeholder: "Комментарий / заключение" });
    const updateCommentRequirement = () => {
      ta.required = sel.value === "Одобрена" || sel.value === "Отклонена";
    };
    sel.addEventListener("change", updateCommentRequirement);
    updateCommentRequirement();
    const form = el("form", { style: "margin-top:14px;" });
    form.appendChild(makeField("Решение по заявке", sel));
    form.appendChild(makeField("Комментарий / заключение", ta));
    form.appendChild(el("button", { type: "submit", class: "btn btn-dark" }, "Применить решение"));
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      setFormBusy(form, true);
      try {
        await apiFetch(`/api/requests/${r.request_id}/decision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: sel.value, comment: ta.value.trim() }),
        });
        await renderDetailView(r.request_id);
      } catch (err) {
        showAlert(globalAlert, err.message);
      } finally {
        setFormBusy(form, false);
      }
    });
    right.appendChild(form);
  } else if (CURRENT_USER.role === "specialist" && isActive) {
    right.appendChild(el("p", { class: "hint" }, "Решение доступно после назначения заявки на вашего специалиста."));
  }

  // Admin specialist assignment
  if (CURRENT_USER.role === "admin") {
    const spSel = el("select");
    for (const sp of REF_DATA.specialists) {
      spSel.appendChild(el("option", { value: sp.user_id }, sp.full_name));
    }
    if (r.specialist_id) spSel.value = String(r.specialist_id);
    const assignComment = el("input", { maxlength: 2000, placeholder: "Необязательно" });
    const af = el("form", { style: "margin-top:16px;padding-top:14px;border-top:1px solid #d4d2c9;" });
    af.appendChild(makeField("Назначить специалиста", spSel));
    af.appendChild(makeField("Комментарий к назначению", assignComment));
    const assignButton = el("button", { type: "submit", class: "btn", disabled: REF_DATA.specialists.length === 0 }, "Назначить");
    af.appendChild(assignButton);
    if (REF_DATA.specialists.length === 0) af.appendChild(el("p", { class: "hint" }, "Сначала создайте активного специалиста."));
    af.addEventListener("submit", async (e) => {
      e.preventDefault();
      setFormBusy(af, true);
      try {
        await apiFetch(`/api/requests/${r.request_id}/assign`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ specialist_id: Number(spSel.value), comment: assignComment.value.trim() }),
        });
        await renderDetailView(r.request_id);
      } catch (err) {
        showAlert(globalAlert, err.message);
      } finally {
        setFormBusy(af, false);
      }
    });
    right.appendChild(af);
  }

  cols.appendChild(left);
  cols.appendChild(right);
  root.appendChild(cols);

  // Documents table
  root.appendChild(el("h2", { class: "section-title", style: "margin-top:24px;" }, "Приложенные документы и сканы"));
  const dt = el("table");
  const dth = el("tr");
  for (const h of ["Категория документа", "Имя файла", "Размер", "Загрузил", "Действия"]) dth.appendChild(el("th", {}, h));
  dt.appendChild(dth);
  for (const d of data.documents) {
    const tr = el("tr");
    tr.appendChild(el("td", {}, d.doc_category));
    tr.appendChild(el("td", {}, d.original_filename));
    tr.appendChild(el("td", {}, d.file_size + " Б"));
    tr.appendChild(el("td", {}, d.uploader_name));
    const act = el("td", { style: "display:flex;gap:8px;" });
    act.appendChild(el("button", { class: "btn", onclick: () => openPreview(d) }, "Просмотр"));
    act.appendChild(el("a", { class: "btn btn-dark", href: `/api/documents/${d.document_id}/download` }, "Скачать"));
    tr.appendChild(act);
    dt.appendChild(tr);
  }
  if (data.documents.length === 0) showEmptyRow(dt, 5, "Документы не прикреплены");
  root.appendChild(dt);

  // History table
  root.appendChild(el("h2", { class: "section-title", style: "margin-top:24px;" }, "История обработки заявки"));
  const ht = el("table");
  const hth = el("tr");
  for (const h of ["Дата", "Инициатор", "Переход статуса", "Комментарий"]) hth.appendChild(el("th", {}, h));
  ht.appendChild(hth);
  for (const h of data.history) {
    const tr = el("tr");
    tr.appendChild(el("td", {}, h.changed_at));
    tr.appendChild(el("td", {}, h.actor_name));
    tr.appendChild(el("td", {}, (h.old_status ? h.old_status + " → " : "") + h.new_status));
    tr.appendChild(el("td", {}, h.comment || ""));
    ht.appendChild(tr);
  }
  if (data.history.length === 0) showEmptyRow(ht, 4, "История пока пуста");
  root.appendChild(ht);
}

async function renderObjectsView() {
  clearEl(root);
  root.appendChild(el("h1", { class: "section-title" }, "Объекты недвижимости"));
  const panel = el("div", { class: "panel" });
  panel.appendChild(el("h3", { class: "section-title", style: "font-size:15px;" }, "Добавление нового объекта недвижимости"));

  const cnIn = el("input", { placeholder: "23:43:0105012:310", required: true });
  const dSel = el("select");
  for (const d of REF_DATA.districts) dSel.appendChild(el("option", { value: d.district_id }, `${d.district_code} — ${d.district_name}`));
  const tSel = el("select");
  for (const t of ["Земельный участок", "Здание", "Помещение", "Сооружение"]) tSel.appendChild(el("option", { value: t }, t));
  const areaIn = el("input", { type: "number", step: "0.01", min: "0.01", required: true });
  const addrIn = el("input", { required: true });
  const purpIn = el("input");

  const form = el("form");
  const g = el("div", { class: "grid-2" });
  g.appendChild(makeField("Кадастровый номер", cnIn));
  g.appendChild(makeField("Кадастровый район", dSel));
  g.appendChild(makeField("Вид объекта", tSel));
  g.appendChild(makeField("Площадь (кв. м)", areaIn));
  g.appendChild(makeField("Адрес", addrIn));
  g.appendChild(makeField("Назначение", purpIn));
  form.appendChild(g);
  form.appendChild(el("button", { type: "submit", class: "btn btn-dark" }, "Добавить объект"));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await apiFetch("/api/objects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cadastral_number: cnIn.value.trim(),
          district_id: Number(dSel.value),
          object_type: tSel.value,
          area_sqm: Number(areaIn.value),
          address: addrIn.value.trim(),
          purpose: purpIn.value.trim(),
        }),
      });
      renderObjectsView();
    } catch (err) {
      showAlert(globalAlert, err.message);
    }
  });
  panel.appendChild(form);
  root.appendChild(panel);

  const data = await apiFetch("/api/objects");
  const tbl = el("table");
  const th = el("tr");
  for (const h of ["Кадастровый номер", "Вид объекта", "Район", "Адрес", "Площадь, кв. м", "Назначение"]) th.appendChild(el("th", {}, h));
  tbl.appendChild(th);
  for (const o of data.objects) {
    const tr = el("tr");
    tr.appendChild(el("td", {}, o.cadastral_number));
    tr.appendChild(el("td", {}, o.object_type));
    tr.appendChild(el("td", {}, o.district_name));
    tr.appendChild(el("td", {}, o.address));
    tr.appendChild(el("td", {}, o.area_sqm));
    tr.appendChild(el("td", {}, o.purpose));
    tbl.appendChild(tr);
  }
  root.appendChild(tbl);
}

async function renderSubmitView() {
  clearEl(root);
  root.appendChild(el("h1", { class: "section-title" }, "Подача новой кадастровой заявки"));
  const objs = (await apiFetch("/api/objects")).objects;
  if (objs.length === 0) {
    const empty = el("div", { class: "panel" });
    empty.appendChild(el("p", {}, "Сначала добавьте хотя бы один объект недвижимости."));
    empty.appendChild(el("button", { class: "btn btn-dark", onclick: () => switchTab("objects") }, "Перейти к объектам"));
    root.appendChild(empty);
    return;
  }
  const panel = el("div", { class: "panel" });
  const oSel = el("select");
  for (const o of objs) oSel.appendChild(el("option", { value: o.object_id }, `${o.cadastral_number} — ${o.object_type} (${o.address})`));
  const opSel = el("select");
  for (const op of REF_DATA.operations) opSel.appendChild(el("option", { value: op.operation_type_id }, `${op.code} — ${op.title} (${op.norm_days} дн., ${op.state_duty} руб.)`));
  const descIn = el("textarea", { rows: 4, minlength: 10, required: true });
  const catSel = el("select");
  for (const c of ["Межевой план", "Технический план", "Схема участка", "Правоустанавливающий документ", "Иной документ"]) catSel.appendChild(el("option", { value: c }, c));
  const fileIn = el("input", { type: "file", accept: ".txt,.pdf,.doc,.docx,.png,.jpg,.jpeg,.webp" });

  const form = el("form");
  const g1 = el("div", { class: "grid-2" });
  g1.appendChild(makeField("Объект недвижимости", oSel));
  g1.appendChild(makeField("Вид кадастровых работ", opSel));
  form.appendChild(g1);
  form.appendChild(makeField("Описание обращения", descIn));
  const g2 = el("div", { class: "grid-2" });
  g2.appendChild(makeField("Категория документа (необязательно)", catSel));
  g2.appendChild(makeField("Прикрепить файл", fileIn));
  form.appendChild(g2);
  form.appendChild(el("p", { class: "hint" }, "TXT, PDF, DOC, DOCX, PNG, JPG, JPEG или WEBP; максимальный размер — 10 МБ."));
  form.appendChild(el("button", { type: "submit", class: "btn btn-dark" }, "Подать кадастровую заявку"));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const file = fileIn.files[0];
    if (file && file.size > 10 * 1024 * 1024) {
      showAlert(globalAlert, "Размер файла превышает 10 МБ");
      return;
    }
    const fd = new FormData();
    fd.append("object_id", oSel.value);
    fd.append("operation_type_id", opSel.value);
    fd.append("description", descIn.value.trim());
    fd.append("doc_category", catSel.value);
    if (file) fd.append("file", file);
    setFormBusy(form, true);
    try {
      const res = await apiFetch("/api/requests", { method: "POST", body: fd });
      await renderDetailView(res.request_id);
    } catch (err) {
      showAlert(globalAlert, err.message);
    } finally {
      setFormBusy(form, false);
    }
  });
  panel.appendChild(form);
  root.appendChild(panel);
}

async function renderAnalyticsView() {
  clearEl(root);
  const head = el("div", { style: "display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:16px;" });
  head.appendChild(el("h1", { class: "section-title", style: "margin:0;" }, "Сводная статистика обработки заявок"));
  if (CURRENT_USER.role === "admin") {
    const acts = el("div", { style: "display:flex;gap:10px;" });
    acts.appendChild(el("a", { class: "btn btn-dark", href: "/api/export/csv" }, "Сводный отчет (CSV)"));
    acts.appendChild(el("a", { class: "btn", href: "/api/export/json" }, "Выгрузка реестра (JSON)"));
    head.appendChild(acts);
  }
  root.appendChild(head);

  const data = await apiFetch("/api/analytics");
  const kpi = el("div", { class: "kpi-row" });
  for (const [lbl, val] of [
    ["Всего заявок", data.kpi.total],
    ["Новые", data.kpi.new],
    ["В работе", data.kpi.in_progress],
    ["Одобрены", data.kpi.approved],
    ["Отклонены / пауза", data.kpi.other],
  ]) {
    const c = el("div", { class: "kpi-cell" });
    c.appendChild(el("div", { class: "meta-lbl" }, lbl));
    c.appendChild(el("div", { class: "kpi-val" }, val));
    kpi.appendChild(c);
  }
  root.appendChild(kpi);

  function addChart(title, rows) {
    const p = el("div", { class: "panel" });
    p.appendChild(el("h3", { class: "section-title", style: "font-size:15px;" }, title));
    const maxV = Math.max(1, ...rows.map((x) => Number(x.cnt)));
    const tbl = el("table");
    const th = el("tr");
    for (const h of ["Показатель", "Заявок", "Распределение"]) th.appendChild(el("th", {}, h));
    tbl.appendChild(th);
    for (const row of rows) {
      const tr = el("tr");
      tr.appendChild(el("td", {}, row.label));
      tr.appendChild(el("td", { style: "width:90px;" }, row.cnt));
      const td = el("td", { style: "width:42%;" });
      const bg = el("div", { class: "bar-bg" });
      bg.appendChild(el("div", { class: "bar-fill", style: `width:${Math.round((Number(row.cnt) / maxV) * 100)}%;` }));
      td.appendChild(bg);
      tr.appendChild(td);
      tbl.appendChild(tr);
    }
    p.appendChild(tbl);
    root.appendChild(p);
  }
  addChart("Распределение по видам кадастровых работ", data.by_operation);
  addChart("Распределение по кадастровым районам", data.by_district);
}

async function renderUsersView() {
  clearEl(root);
  root.appendChild(el("h1", { class: "section-title" }, "Панель администратора — Пользователи"));
  const panel = el("div", { class: "panel" });
  const fnIn = el("input", { required: true });
  const lgIn = el("input", { required: true });
  const pwIn = el("input", { type: "password", minlength: 6, required: true });
  const rlSel = el("select");
  rlSel.appendChild(el("option", { value: "specialist" }, "Кадастровый специалист"));
  rlSel.appendChild(el("option", { value: "applicant" }, "Заявитель"));
  const form = el("form");
  const g = el("div", { class: "grid-2" });
  g.appendChild(makeField("ФИО", fnIn));
  g.appendChild(makeField("Логин", lgIn));
  g.appendChild(makeField("Пароль", pwIn));
  g.appendChild(makeField("Роль", rlSel));
  form.appendChild(g);
  form.appendChild(el("button", { type: "submit", class: "btn btn-dark" }, "Создать пользователя"));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await apiFetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fnIn.value.trim(), login: lgIn.value.trim(), password: pwIn.value, role: rlSel.value }),
      });
      renderUsersView();
    } catch (err) {
      showAlert(globalAlert, err.message);
    }
  });
  panel.appendChild(form);
  root.appendChild(panel);

  const users = (await apiFetch("/api/users")).users;
  const tbl = el("table");
  const th = el("tr");
  for (const h of ["ФИО", "Логин", "Роль", "Состояние", "Действие"]) th.appendChild(el("th", {}, h));
  tbl.appendChild(th);
  for (const u of users) {
    const tr = el("tr");
    tr.appendChild(el("td", {}, u.full_name));
    tr.appendChild(el("td", {}, u.login));
    tr.appendChild(el("td", {}, roleNames[u.role] || u.role));
    tr.appendChild(el("td", {}, Number(u.is_active) === 1 ? "Активна" : "Заблокирована"));
    const td = el("td");
    if (Number(u.user_id) === Number(CURRENT_USER.user_id) || u.role === "admin") {
      td.textContent = "Защищено";
    } else {
      td.appendChild(el("button", {
        class: "btn",
        onclick: async (event) => {
          event.target.disabled = true;
          try {
            await apiFetch(`/api/users/${u.user_id}/toggle`, { method: "POST" });
            await renderUsersView();
          } catch (error) {
            showAlert(globalAlert, error.message);
            event.target.disabled = false;
          }
        },
      }, Number(u.is_active) === 1 ? "Заблокировать" : "Разблокировать"));
    }
    tr.appendChild(td);
    tbl.appendChild(tr);
  }
  root.appendChild(tbl);
}

async function renderReferencesView() {
  clearEl(root);
  REF_DATA = await apiFetch("/api/reference");
  root.appendChild(el("h1", { class: "section-title" }, "Системные справочники"));

  // Operations panel
  const opPanel = el("div", { class: "panel" });
  opPanel.appendChild(el("h3", { class: "section-title", style: "font-size:15px;" }, "Виды кадастровых работ"));
  const cIn = el("input", { required: true }), tIn = el("input", { required: true }),
        dIn = el("input", { type: "number", min: 1, required: true }),
        pIn = el("input", { type: "number", min: 0, step: "0.01", required: true }),
        dsIn = el("input");
  const opForm = el("form", { style: "margin-bottom:16px;" });
  const og = el("div", { class: "grid-2" });
  og.appendChild(makeField("Код", cIn));
  og.appendChild(makeField("Наименование", tIn));
  og.appendChild(makeField("Срок (раб. дн.)", dIn));
  og.appendChild(makeField("Пошлина (руб.)", pIn));
  opForm.appendChild(og);
  opForm.appendChild(makeField("Описание", dsIn));
  opForm.appendChild(el("button", { type: "submit", class: "btn btn-dark" }, "Добавить вид работ"));
  opForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await apiFetch("/api/reference/operations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cIn.value.trim(), title: tIn.value.trim(), norm_days: Number(dIn.value), state_duty: Number(pIn.value), description: dsIn.value.trim() }),
      });
      renderReferencesView();
    } catch (err) {
      showAlert(globalAlert, err.message);
    }
  });
  opPanel.appendChild(opForm);
  const ot = el("table");
  const oth = el("tr");
  for (const h of ["Код", "Наименование", "Срок, дн.", "Пошлина, руб.", "Описание"]) oth.appendChild(el("th", {}, h));
  ot.appendChild(oth);
  for (const op of REF_DATA.operations) {
    const tr = el("tr");
    for (const v of [op.code, op.title, op.norm_days, op.state_duty, op.description || ""]) tr.appendChild(el("td", {}, v));
    ot.appendChild(tr);
  }
  opPanel.appendChild(ot);
  root.appendChild(opPanel);

  // Districts panel
  const dPanel = el("div", { class: "panel" });
  dPanel.appendChild(el("h3", { class: "section-title", style: "font-size:15px;" }, "Кадастровые районы"));
  const dcIn = el("input", { required: true }), dnIn = el("input", { required: true }), drIn = el("input", { value: "Краснодарский край", required: true });
  const dForm = el("form", { style: "margin-bottom:16px;" });
  const dg = el("div", { class: "grid-2" });
  dg.appendChild(makeField("Код района", dcIn));
  dg.appendChild(makeField("Наименование", dnIn));
  dg.appendChild(makeField("Субъект РФ", drIn));
  dForm.appendChild(dg);
  dForm.appendChild(el("button", { type: "submit", class: "btn btn-dark" }, "Добавить район"));
  dForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await apiFetch("/api/reference/districts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ district_code: dcIn.value.trim(), district_name: dnIn.value.trim(), region_name: drIn.value.trim() }),
      });
      renderReferencesView();
    } catch (err) {
      showAlert(globalAlert, err.message);
    }
  });
  dPanel.appendChild(dForm);
  const dt = el("table");
  const dth = el("tr");
  for (const h of ["Код", "Наименование района", "Субъект РФ"]) dth.appendChild(el("th", {}, h));
  dt.appendChild(dth);
  for (const d of REF_DATA.districts) {
    const tr = el("tr");
    for (const v of [d.district_code, d.district_name, d.region_name]) tr.appendChild(el("td", {}, v));
    dt.appendChild(tr);
  }
  dPanel.appendChild(dt);
  root.appendChild(dPanel);
}

initApp();
