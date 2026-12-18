const loginCard = document.getElementById("loginCard");
const registerCard = document.getElementById("registerCard");
const loginAlert = document.getElementById("loginAlert");
const registerAlert = document.getElementById("registerAlert");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

document.getElementById("togglePass").addEventListener("change", (event) => {
  document.getElementById("passwordInput").type = event.target.checked ? "text" : "password";
});

function showAuthCard(card) {
  const register = card === registerCard;
  loginCard.style.display = register ? "none" : "block";
  registerCard.style.display = register ? "block" : "none";
  showAlert(loginAlert, "");
  showAlert(registerAlert, "");
  const input = card.querySelector("input");
  if (input) input.focus();
}

document.getElementById("toRegisterBtn").addEventListener("click", () => showAuthCard(registerCard));
document.getElementById("toLoginBtn").addEventListener("click", () => showAuthCard(loginCard));

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showAlert(loginAlert, "");
  const credentials = {
    login: document.getElementById("loginInput").value.trim(),
    password: document.getElementById("passwordInput").value,
  };
  setFormBusy(loginForm, true);
  try {
    await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
    });
    window.location.assign("/index.php");
  } catch (error) {
    showAlert(loginAlert, error.message);
    setFormBusy(loginForm, false);
  }
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showAlert(registerAlert, "");
  const data = {
    full_name: document.getElementById("regFullName").value.trim(),
    phone: document.getElementById("regPhone").value.trim(),
    email: document.getElementById("regEmail").value.trim(),
    login: document.getElementById("regLogin").value.trim(),
    password: document.getElementById("regPassword").value,
  };
  setFormBusy(registerForm, true);
  try {
    await apiFetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    window.location.assign("/index.php");
  } catch (error) {
    showAlert(registerAlert, error.message);
    setFormBusy(registerForm, false);
  }
});

if (window.location.hash === "#register") showAuthCard(registerCard);
