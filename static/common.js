async function apiFetch(url, opts = {}) {
  const headers = { Accept: "application/json", ...(opts.headers || {}) };
  let res;
  try {
    res = await fetch(url, { credentials: "same-origin", ...opts, headers });
  } catch (error) {
    throw new Error("Не удалось связаться с сервером. Проверьте соединение и повторите попытку.");
  }

  const contentType = res.headers.get("content-type") || "";
  let body = null;
  if (res.status !== 204) {
    if (contentType.includes("application/json")) {
      try {
        body = await res.json();
      } catch (error) {
        throw new Error("Сервер вернул некорректный JSON-ответ");
      }
    } else {
      body = await res.text();
    }
  }
  if (!res.ok) {
    throw new Error((body && body.error) || ("Ошибка HTTP " + res.status));
  }
  return body;
}

function el(tag, attrs = {}, text = null) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (value === false || value === null || value === undefined) continue;
    else if (value === true) node.setAttribute(key, "");
    else node.setAttribute(key, String(value));
  }
  if (text !== null) node.textContent = String(text);
  return node;
}

function clearEl(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function showAlert(container, message) {
  if (!container) return;
  clearEl(container);
  if (!message) return;
  container.appendChild(el("div", { class: "alert", role: "alert" }, message));
}

function makeField(labelText, inputEl) {
  const wrap = el("div", { class: "field" });
  wrap.appendChild(el("label", {}, labelText));
  wrap.appendChild(inputEl);
  return wrap;
}

function setFormBusy(form, busy) {
  form.setAttribute("aria-busy", String(busy));
  form.querySelectorAll("button[type='submit']").forEach((button) => {
    button.disabled = busy;
  });
}

function showEmptyRow(table, columns, message = "Записей пока нет") {
  const row = el("tr");
  const cell = el("td", { colspan: columns, class: "empty-cell" }, message);
  row.appendChild(cell);
  table.appendChild(row);
}

function enhanceTables(scope = null) {
  const target = scope || (typeof document !== "undefined" ? document : null);
  if (!target) return;
  target.querySelectorAll("table:not([data-wrapped])").forEach((table) => {
    const wrapper = document.createElement("div");
    wrapper.className = "table-scroll";
    table.parentNode.insertBefore(wrapper, table);
    wrapper.appendChild(table);
    table.setAttribute("data-wrapped", "true");
  });
}

if (typeof MutationObserver !== "undefined") {
  const tableObserver = new MutationObserver(() => enhanceTables());
  tableObserver.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("pagehide", () => tableObserver.disconnect(), { once: true });
}
document.addEventListener("DOMContentLoaded", () => enhanceTables());

window.addEventListener("unhandledrejection", (event) => {
  const container = document.getElementById("globalAlert")
    || document.getElementById("loginAlert")
    || document.getElementById("registerAlert");
  const message = event.reason && event.reason.message ? event.reason.message : "Неожиданная ошибка интерфейса";
  showAlert(container, message);
  event.preventDefault();
});
