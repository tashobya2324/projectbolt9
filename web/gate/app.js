import { ApiError, apiGet, apiPost } from "../shared/api.js";

const loginSection = document.getElementById("login-section");
const appSection = document.getElementById("app-section");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");
const logoutButton = document.getElementById("logout-button");
const issueForm = document.getElementById("issue-form");
const issueMessage = document.getElementById("issue-message");
const returnForm = document.getElementById("return-form");
const returnMessage = document.getElementById("return-message");
const refreshStatsButton = document.getElementById("refresh-stats-button");
const unreturnedBody = document.getElementById("unreturned-body");

// Server auth is the real check (a session cookie Section 9.1's
// endpoints verify on every call); this flag only decides which
// section the UI shows before the first API call confirms it.
const LOGGED_IN_KEY = "bolt_gate_logged_in";

function showMessage(el, text, kind) {
  el.textContent = text;
  el.className = kind;
}

function setLoggedIn(loggedIn) {
  sessionStorage.setItem(LOGGED_IN_KEY, loggedIn ? "1" : "0");
  loginSection.classList.toggle("hidden", loggedIn);
  appSection.classList.toggle("hidden", !loggedIn);
}

async function refreshStats() {
  try {
    const stats = await apiGet("/api/gate/stats");
    document.getElementById("stat-issued-today").textContent = stats.issued_today;
    document.getElementById("stat-returned-today").textContent = stats.returned_today;
    document.getElementById("stat-seven-day-avg").textContent = Number(stats.seven_day_avg_issued).toFixed(1);
    document.getElementById("stat-supply").textContent = stats.supply_estimate;

    unreturnedBody.innerHTML = "";
    for (const row of stats.devices_out) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${row.device_id}</td><td>${row.plate}</td><td>${row.issued_at}</td>`;
      unreturnedBody.appendChild(tr);
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setLoggedIn(false);
    }
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.classList.add("hidden");
  try {
    await apiPost("/api/auth/login", {
      email: document.getElementById("login-email").value,
      password: document.getElementById("login-password").value,
    });
    setLoggedIn(true);
    refreshStats();
  } catch (err) {
    showMessage(loginError, err.message, "error");
  }
});

logoutButton.addEventListener("click", async () => {
  await apiPost("/api/auth/logout", {});
  setLoggedIn(false);
});

issueForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const partySize = document.getElementById("issue-party-size").value;
  try {
    // No gate field here: the server takes it from the logged-in
    // account's own session.gate (server/src/index.ts), so a gate
    // account cannot issue under a different gate's name.
    const result = await apiPost("/api/issue", {
      device_id: document.getElementById("issue-device-id").value,
      plate: document.getElementById("issue-plate").value,
      party_size: partySize ? Number(partySize) : undefined,
    });
    showMessage(issueMessage, `Issued. Trip token ${result.trip_token}. Feedback link: ${result.feedback_url}`, "ok");
    issueForm.reset();
    refreshStats();
  } catch (err) {
    showMessage(issueMessage, err.message, "error");
  }
});

returnForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const result = await apiPost("/api/return", {
      device_id: document.getElementById("return-device-id").value,
    });
    const arrived = result.trip_arrived ? "A trip file has arrived." : "No trip file has arrived yet.";
    showMessage(returnMessage, `Returned at ${result.returned_at}. ${arrived}`, "ok");
    returnForm.reset();
    refreshStats();
  } catch (err) {
    showMessage(returnMessage, err.message, "error");
  }
});

refreshStatsButton.addEventListener("click", refreshStats);

if (sessionStorage.getItem(LOGGED_IN_KEY) === "1") {
  setLoggedIn(true);
  refreshStats();
} else {
  setLoggedIn(false);
}
