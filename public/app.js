
const vehicleList = document.getElementById("vehicleList");
const vehicleSelect = document.getElementById("vehicleId");
const searchInput = document.getElementById("search");
const typeFilter = document.getElementById("typeFilter");
const vehicleMessage = document.getElementById("vehicleMessage");
const bookingForm = document.getElementById("bookingForm");
const bookingMessage = document.getElementById("bookingMessage");
const priceEstimate = document.getElementById("priceEstimate");

let vehicles = [];

const money = (amount) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  }).format(amount);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function loadVehicles() {
  vehicleMessage.textContent = "Loading vehicles...";

  try {
    const response = await fetch("/api/vehicles");

    if (!response.ok) {
      throw new Error("Could not load vehicles.");
    }

    vehicles = await response.json();
    renderVehicles();
    updateEstimate();
  } catch (error) {
    vehicleMessage.textContent =
      "Unable to load vehicles. Check whether the server is running.";
  }
}

function renderVehicles() {
  vehicleList.replaceChildren();
  vehicleSelect.replaceChildren();

  vehicleSelect.add(new Option("Select a vehicle", ""));

  const query = searchInput.value.trim().toLowerCase();
  const type = typeFilter.value;

  const filtered = vehicles.filter((vehicle) => {
    const matchesText =
      `${vehicle.name} ${vehicle.type} ${vehicle.description}`
        .toLowerCase()
        .includes(query);

    return matchesText &&
      (type === "all" || vehicle.type === type);
  });

  vehicleMessage.textContent = filtered.length
    ? `${filtered.length} vehicle(s) available in our catalogue.`
    : "No matching vehicles found.";

  filtered.forEach((vehicle) => {
    const card = element("article", "vehicle-card");

    const img = element("img");
    img.src = vehicle.image;
    img.alt = vehicle.name;
    img.loading = "lazy";
    img.onerror = () => {
      img.hidden = true;
    };

    const info = element("div", "vehicle-info");
    info.append(
      element("span", "vehicle-type", vehicle.type),
      element("h3", "", vehicle.name),
      element("p", "", vehicle.description),
      element("p", "price", `${money(vehicle.price_per_day)} / day`)
    );

    const button = element("button", "primary-btn", "Book this vehicle");
    button.type = "button";
    button.addEventListener("click", () => {
      vehicleSelect.value = String(vehicle.id);
      updateEstimate();
      document.getElementById("booking").scrollIntoView({
        behavior: "smooth"
      });
    });

    info.append(button);
    card.append(img, info);
    vehicleList.append(card);

    vehicleSelect.add(
      new Option(
        `${vehicle.name} — ${money(vehicle.price_per_day)}/day`,
        String(vehicle.id)
      )
    );
  });
}

searchInput.addEventListener("input", renderVehicles);
typeFilter.addEventListener("change", renderVehicles);

const pickupInput = document.getElementById("pickupDate");
const returnInput = document.getElementById("returnDate");

const today = new Date();
const todayString = [
  today.getFullYear(),
  String(today.getMonth() + 1).padStart(2, "0"),
  String(today.getDate()).padStart(2, "0")
].join("-");

pickupInput.min = todayString;
returnInput.min = todayString;

pickupInput.addEventListener("change", () => {
  returnInput.min = pickupInput.value || todayString;

  if (returnInput.value && returnInput.value <= pickupInput.value) {
    returnInput.value = "";
  }

  updateEstimate();
});

returnInput.addEventListener("change", updateEstimate);
vehicleSelect.addEventListener("change", updateEstimate);

function updateEstimate() {
  const vehicle = vehicles.find(
    (item) => item.id === Number(vehicleSelect.value)
  );

  const start = new Date(`${pickupInput.value}T00:00:00`);
  const end = new Date(`${returnInput.value}T00:00:00`);

  if (
    !vehicle ||
    !pickupInput.value ||
    !returnInput.value ||
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end <= start
  ) {
    priceEstimate.textContent =
      "Choose a vehicle and valid pickup and return dates to estimate your cost.";
    return;
  }

  const days = Math.round((end - start) / 86400000);

  if (days > 90) {
    priceEstimate.textContent = "Bookings can be up to 90 days.";
    return;
  }

  priceEstimate.textContent =
    `${days} day(s) × ${money(vehicle.price_per_day)} = ` +
    money(days * vehicle.price_per_day);
}

bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  bookingMessage.textContent = "Saving your booking...";

  const submitButton = bookingForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;

  const payload = {
    customerName: document.getElementById("customerName").value.trim(),
    email: document.getElementById("email").value.trim(),
    vehicleId: Number(vehicleSelect.value),
    pickupDate: pickupInput.value,
    returnDate: returnInput.value
  };

  try {
    const response = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Booking failed.");
    }

    bookingMessage.textContent =
      `${result.message} Booking ID: ${result.bookingId}. ` +
      `Total: ${money(result.totalPrice)}.`;

    bookingForm.reset();
    pickupInput.min = todayString;
    returnInput.min = todayString;
    updateEstimate();
  } catch (error) {
    bookingMessage.textContent =
      error.message || "Could not connect to the server.";
  } finally {
    submitButton.disabled = false;
  }
});

const lookupForm = document.getElementById("lookupForm");
const bookingResults = document.getElementById("bookingResults");

lookupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  bookingResults.replaceChildren(
    element("p", "", "Searching for bookings...")
  );

  const email = document.getElementById("lookupEmail").value.trim();

  try {
    const response = await fetch(
      `/api/bookings?email=${encodeURIComponent(email)}`
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Could not find bookings.");
    }

    bookingResults.replaceChildren();

    if (!result.length) {
      bookingResults.append(
        element("p", "", "No bookings found for this email.")
      );
      return;
    }

    result.forEach((booking) => {
      const card = element("article", "result-card");

      card.append(
        element("h3", "", booking.vehicle_name),
        element("p", "", `Booking ID: ${booking.id}`),
        element("p", "", `Customer: ${booking.customer_name}`),
        element("p", "", `Pickup: ${booking.pickup_date}`),
        element("p", "", `Return: ${booking.return_date}`),
        element("p", "", `Total: ${money(booking.total_price)}`),
        element("p", "", `Status: ${booking.status}`)
      );

      bookingResults.append(card);
    });
  } catch (error) {
    bookingResults.replaceChildren(
      element("p", "", error.message || "Unable to find bookings.")
    );
  }
});

loadVehicles();
