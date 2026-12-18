import { apiGet, apiPost } from "../shared/api.js";

const openSection = document.getElementById("open-section");
const tripSection = document.getElementById("trip-section");
const openForm = document.getElementById("open-form");
const openError = document.getElementById("open-error");
const backButton = document.getElementById("back-button");
const tripMessage = document.getElementById("trip-message");
const stopsList = document.getElementById("stops-list");
const myTripsList = document.getElementById("my-trips-list");
const noTripsMessage = document.getElementById("no-trips-message");

const KNOWN_TOKENS_KEY = "bolt_operator_tokens";

function knownTokens() {
  try {
    return JSON.parse(localStorage.getItem(KNOWN_TOKENS_KEY) || "[]");
  } catch {
    return [];
  }
}

function rememberToken(token) {
  const tokens = knownTokens().filter((t) => t !== token);
  tokens.unshift(token);
  localStorage.setItem(KNOWN_TOKENS_KEY, JSON.stringify(tokens.slice(0, 20)));
}

function renderMyTrips() {
  const tokens = knownTokens();
  noTripsMessage.classList.toggle("hidden", tokens.length > 0);
  myTripsList.innerHTML = "";
  for (const token of tokens) {
    const li = document.createElement("li");
    const button = document.createElement("button");
    button.className = "secondary";
    button.textContent = token;
    button.addEventListener("click", () => openTrip(token));
    li.appendChild(button);
    myTripsList.appendChild(li);
  }
}

let map;
let trackLayer;
let currentToken = null;

function ensureMap() {
  if (map) return map;
  map = L.map("map");
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  map.on("click", async (event) => {
    if (!currentToken) return;
    const label = prompt("Label for this pin:");
    if (label === null) return;
    try {
      await apiPost("/api/pins", {
        trip_token: currentToken,
        lat: event.latlng.lat,
        lon: event.latlng.lng,
        label,
      });
      L.marker(event.latlng).addTo(map).bindPopup(label).openPopup();
      showMessage(tripMessage, "Pin added.", "ok");
    } catch (err) {
      showMessage(tripMessage, err.message, "error");
    }
  });
  return map;
}

function showMessage(el, text, kind) {
  el.textContent = text;
  el.className = kind;
}

function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  return `${minutes} min`;
}

async function openTrip(token) {
  openError.classList.add("hidden");
  try {
    const trip = await apiGet(`/api/trips/mine?t=${encodeURIComponent(token)}`);
    currentToken = token;
    rememberToken(token);
    renderMyTrips();

    openSection.classList.add("hidden");
    tripSection.classList.remove("hidden");

    if (!trip.has_trip) {
      showMessage(tripMessage, "No trip file has arrived yet for this token.", "error");
      document.getElementById("summary-distance").textContent = "-";
      document.getElementById("summary-stop-count").textContent = "-";
      document.getElementById("summary-longest-stop").textContent = "-";
      stopsList.innerHTML = "";
      return;
    }

    tripMessage.classList.add("hidden");
    document.getElementById("summary-distance").textContent = `${(trip.distance_m / 1000).toFixed(2)} km`;
    document.getElementById("summary-stop-count").textContent = trip.stops.length;
    document.getElementById("summary-longest-stop").textContent = trip.stops.length
      ? formatDuration(trip.longest_stop_s)
      : "-";

    stopsList.innerHTML = "";
    for (const stop of trip.stops) {
      const li = document.createElement("li");
      li.textContent = `${stop.startUtc} for ${formatDuration(stop.durationS)}`;
      stopsList.appendChild(li);
    }

    const leafletMap = ensureMap();
    if (trackLayer) leafletMap.removeLayer(trackLayer);
    trackLayer = L.polyline(trip.points, { color: "#0b5fff", weight: 3 }).addTo(leafletMap);
    leafletMap.fitBounds(trackLayer.getBounds());
    setTimeout(() => leafletMap.invalidateSize(), 0);
  } catch (err) {
    showMessage(openError, err.message, "error");
  }
}

openForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const raw = document.getElementById("open-token").value.trim();
  // Accept either a bare token or a full feedback link ending in ?t=<token>.
  const match = /[?&]t=([^&]+)/.exec(raw);
  const token = match ? decodeURIComponent(match[1]) : raw;
  openTrip(token);
});

backButton.addEventListener("click", () => {
  currentToken = null;
  tripSection.classList.add("hidden");
  openSection.classList.remove("hidden");
});

renderMyTrips();

const urlToken = new URLSearchParams(window.location.search).get("t");
if (urlToken) {
  openTrip(urlToken);
}
