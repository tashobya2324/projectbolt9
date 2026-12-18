import { apiGet, apiPost } from "../shared/api.js";

const noTokenSection = document.getElementById("no-token-section");
const waitingSection = document.getElementById("waiting-section");
const tripSection = document.getElementById("trip-section");
const rateSection = document.getElementById("rate-section");
const thankYouSection = document.getElementById("thank-you-section");
const rateForm = document.getElementById("rate-form");
const rateMessage = document.getElementById("rate-message");

function showMessage(el, text, kind) {
  el.textContent = text;
  el.className = kind;
}

const token = new URLSearchParams(window.location.search).get("t");

if (!token) {
  noTokenSection.classList.remove("hidden");
} else {
  loadTrip(token);
}

let selectedPoint = null;

async function loadTrip(tripToken) {
  try {
    const trip = await apiGet(`/api/trips/mine?t=${encodeURIComponent(tripToken)}`);
    if (!trip.has_trip) {
      waitingSection.classList.remove("hidden");
      return;
    }

    tripSection.classList.remove("hidden");
    const map = L.map("map");
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    const track = L.polyline(trip.points, { color: "#2563eb", weight: 3 }).addTo(map);
    map.fitBounds(track.getBounds());
    setTimeout(() => map.invalidateSize(), 0);

    map.on("click", (event) => {
      selectedPoint = event.latlng;
      rateSection.classList.remove("hidden");
      thankYouSection.classList.add("hidden");
      rateMessage.classList.add("hidden");
      rateSection.scrollIntoView({ behavior: "smooth" });
    });

    rateForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!selectedPoint) {
        showMessage(rateMessage, "Tap a point on the map first.", "error");
        return;
      }
      try {
        await apiPost("/api/feedback", {
          trip_token: tripToken,
          lat: selectedPoint.lat,
          lon: selectedPoint.lng,
          rating: Number(document.getElementById("rating").value),
          text: document.getElementById("rate-text").value,
        });
        rateSection.classList.add("hidden");
        thankYouSection.classList.remove("hidden");
        rateForm.reset();
      } catch (err) {
        showMessage(rateMessage, err.message, "error");
      }
    });
  } catch {
    waitingSection.classList.remove("hidden");
  }
}
