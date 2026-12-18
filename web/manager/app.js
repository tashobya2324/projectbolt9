import { ApiError, apiGet, apiPost } from "../shared/api.js";

const loginSection = document.getElementById("login-section");
const appSection = document.getElementById("app-section");
const loginForm = document.getElementById("login-form");
const loginError = document.getElementById("login-error");
const logoutButton = document.getElementById("logout-button");
const refreshMapButton = document.getElementById("refresh-map-button");
const mapMessage = document.getElementById("map-message");
const gateCountsBody = document.getElementById("gate-counts-body");
const supplyChart = document.getElementById("supply-chart");
const refreshFeedbackButton = document.getElementById("refresh-feedback-button");
const feedbackList = document.getElementById("feedback-list");
const feedbackMessage = document.getElementById("feedback-message");

const LOGGED_IN_KEY = "bolt_manager_logged_in";

function showMessage(el, text, kind) {
  el.textContent = text;
  el.className = kind;
}

function setLoggedIn(loggedIn) {
  sessionStorage.setItem(LOGGED_IN_KEY, loggedIn ? "1" : "0");
  loginSection.classList.toggle("hidden", loggedIn);
  appSection.classList.toggle("hidden", !loggedIn);
}

// Leaflet with OpenStreetMap tiles, per docs/SRS.md Section 2 and
// Section 11; attribution kept exactly as OSM's own usage policy asks.
const map = L.map("map").setView([0, 32.5], 7);
L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);

const layerGroups = {
  heat: L.layerGroup().addTo(map),
  slow: L.layerGroup(),
  interest: L.layerGroup(),
};

const LAYER_STYLE = {
  heat: { color: "#b00020", weight: 1, fillOpacity: 0.4 },
  slow: { color: "#997404", weight: 3 },
  interest: { color: "#0b5fff", radius: 8 },
};

async function loadLayer(layer) {
  const from = document.getElementById("date-from").value;
  const to = document.getElementById("date-to").value;
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);

  const geojson = await apiGet(`/api/map/${layer}?${params.toString()}`);
  layerGroups[layer].clearLayers();

  const style = LAYER_STYLE[layer];
  L.geoJSON(geojson, {
    style: () => style,
    pointToLayer: (_feature, latlng) => L.circleMarker(latlng, style),
  }).addTo(layerGroups[layer]);
}

async function refreshMap() {
  mapMessage.classList.add("hidden");
  try {
    for (const [layer, enabled] of [
      ["heat", document.getElementById("layer-heat").checked],
      ["slow", document.getElementById("layer-slow").checked],
      ["interest", document.getElementById("layer-interest").checked],
    ]) {
      if (enabled) {
        await loadLayer(layer);
        if (!map.hasLayer(layerGroups[layer])) layerGroups[layer].addTo(map);
      } else {
        map.removeLayer(layerGroups[layer]);
      }
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setLoggedIn(false);
      return;
    }
    showMessage(mapMessage, err.message, "error");
  }
}

function renderSupplyChart(byGate) {
  const totals = new Map();
  for (const row of byGate) {
    totals.set(row.gate, (totals.get(row.gate) || 0) + row.issued);
  }
  const gates = [...totals.keys()];
  const max = Math.max(1, ...totals.values());
  const barWidth = gates.length ? 100 / gates.length : 100;

  supplyChart.innerHTML = gates
    .map((gate, i) => {
      const value = totals.get(gate);
      const height = (value / max) * 120;
      const x = i * barWidth;
      return `
        <rect x="${x + 5}%" y="${140 - height}" width="${barWidth - 10}%" height="${height}" fill="#0b5fff" />
        <text x="${x + barWidth / 2}%" y="155" font-size="12" text-anchor="middle">${gate}</text>
        <text x="${x + barWidth / 2}%" y="${130 - height}" font-size="12" text-anchor="middle">${value}</text>
      `;
    })
    .join("");
}

async function refreshGateCounts() {
  try {
    const stats = await apiGet("/api/gate/stats");
    const byGate = stats.by_gate || [];

    gateCountsBody.innerHTML = "";
    for (const row of byGate) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${row.gate}</td><td>${row.day}</td><td>${row.issued}</td><td>${row.returned}</td>`;
      gateCountsBody.appendChild(tr);
    }

    renderSupplyChart(byGate);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setLoggedIn(false);
    }
  }
}

async function refreshFeedback() {
  try {
    const { feedback } = await apiGet("/api/feedback?status=pending");
    feedbackList.innerHTML = "";
    for (const item of feedback) {
      const li = document.createElement("li");
      const stars = "*".repeat(item.rating);
      li.innerHTML = `
        <strong>${stars}</strong> ${item.text ? item.text : "(no note)"}
        <br />
        <button class="secondary" data-action="approve" data-id="${item.id}">Approve</button>
        <button class="danger" data-action="reject" data-id="${item.id}">Reject</button>
      `;
      feedbackList.appendChild(li);
    }
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      setLoggedIn(false);
    }
  }
}

feedbackList.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  try {
    await apiPost("/api/feedback/moderate", {
      id: Number(button.dataset.id),
      action: button.dataset.action,
    });
    refreshFeedback();
  } catch (err) {
    showMessage(feedbackMessage, err.message, "error");
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.classList.add("hidden");
  try {
    await apiPost("/api/auth/login", {
      email: document.getElementById("login-email").value,
      password: document.getElementById("login-password").value,
    });
    setLoggedIn(true);
    refreshMap();
    refreshGateCounts();
    refreshFeedback();
  } catch (err) {
    showMessage(loginError, err.message, "error");
  }
});

logoutButton.addEventListener("click", async () => {
  await apiPost("/api/auth/logout", {});
  setLoggedIn(false);
});

refreshMapButton.addEventListener("click", refreshMap);
refreshFeedbackButton.addEventListener("click", refreshFeedback);

if (sessionStorage.getItem(LOGGED_IN_KEY) === "1") {
  setLoggedIn(true);
  refreshMap();
  refreshGateCounts();
  refreshFeedback();
} else {
  setLoggedIn(false);
}
