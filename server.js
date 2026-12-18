
const express = require("express");
const Database = require("better-sqlite3");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const db = new Database(
  path.join(__dirname, "vehicle_rental.db")
);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

// Create database tables.
db.exec(`
  CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    price_per_day INTEGER NOT NULL CHECK(price_per_day >= 0),
    image TEXT NOT NULL,
    description TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    email TEXT NOT NULL,
    vehicle_id INTEGER NOT NULL,
    pickup_date TEXT NOT NULL,
    return_date TEXT NOT NULL,
    total_price INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(vehicle_id) REFERENCES vehicles(id)
  );
`);

// Insert sample vehicles only when the table is empty.
const vehicleCount = db
  .prepare("SELECT COUNT(*) AS count FROM vehicles")
  .get().count;

if (vehicleCount === 0) {
  const insertVehicle = db.prepare(`
    INSERT INTO vehicles
      (name, type, price_per_day, image, description)
    VALUES (?, ?, ?, ?, ?)
  `);

  const sampleVehicles = [
    [
      "City Hatchback",
      "Car",
      1800,
      "https://images.unsplash.com/photo-1494976388531-d1058494cdd8?auto=format&fit=crop&w=900&q=80",
      "Comfortable car for city travel."
    ],
    [
      "Family SUV",
      "Car",
      3000,
      "https://images.unsplash.com/photo-1519641471654-76ce0107ad1b?auto=format&fit=crop&w=900&q=80",
      "Spacious vehicle for family trips."
    ],
    [
      "Urban Scooter",
      "Bike",
      600,
      "https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=900&q=80",
      "Convenient two-wheeler for local travel."
    ],
    [
      "Touring Motorcycle",
      "Bike",
      1000,
      "https://images.unsplash.com/photo-1558981403-c5f9899a28bc?auto=format&fit=crop&w=900&q=80",
      "Motorcycle for longer journeys."
    ]
  ];

  const insertMany = db.transaction((vehicles) => {
    for (const vehicle of vehicles) {
      insertVehicle.run(...vehicle);
    }
  });

  insertMany(sampleVehicles);
}

// Return all active vehicles.
app.get("/api/vehicles", (req, res) => {
  const vehicles = db.prepare(`
    SELECT id, name, type, price_per_day, image, description
    FROM vehicles
    WHERE active = 1
    ORDER BY id DESC
  `).all();

  res.json(vehicles);
});

// Create a booking after checking dates and availability.
app.post("/api/bookings", (req, res) => {
  const {
    customerName,
    email,
    vehicleId,
    pickupDate,
    returnDate
  } = req.body;

  if (
    typeof customerName !== "string" ||
    typeof email !== "string" ||
    typeof pickupDate !== "string" ||
    typeof returnDate !== "string" ||
    !Number.isSafeInteger(vehicleId) ||
    !customerName.trim() ||
    customerName.trim().length > 100 ||
    email.trim().length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(pickupDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(returnDate)
  ) {
    return res.status(400).json({
      error: "Please enter valid booking details."
    });
  }

  // Strictly validate real calendar dates.
  function validDate(value) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value;
  }

  if (!validDate(pickupDate) || !validDate(returnDate)) {
    return res.status(400).json({
      error: "Please select valid calendar dates."
    });
  }

  const start = new Date(`${pickupDate}T00:00:00.000Z`);
  const end = new Date(`${returnDate}T00:00:00.000Z`);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  if (start < today || end <= start) {
    return res.status(400).json({
      error: "Choose a valid pickup date and a later return date."
    });
  }

  const days = (end - start) / 86400000;

  if (days > 90) {
    return res.status(400).json({
      error: "Bookings can be up to 90 days."
    });
  }

  const createBooking = db.transaction(() => {
    const vehicle = db.prepare(`
      SELECT id, price_per_day
      FROM vehicles
      WHERE id = ? AND active = 1
    `).get(vehicleId);

    if (!vehicle) {
      return { error: "Vehicle not found." };
    }

    const conflict = db.prepare(`
      SELECT id
      FROM bookings
      WHERE vehicle_id = ?
        AND status != 'cancelled'
        AND pickup_date < ?
        AND return_date > ?
      LIMIT 1
    `).get(vehicleId, returnDate, pickupDate);

    if (conflict) {
      return {
        error: "This vehicle is already booked for those dates."
      };
    }

    const totalPrice = days * vehicle.price_per_day;

    if (!Number.isSafeInteger(totalPrice)) {
      return { error: "Booking price is out of range." };
    }

    const result = db.prepare(`
      INSERT INTO bookings (
        customer_name, email, vehicle_id,
        pickup_date, return_date, total_price
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      customerName.trim(),
      email.trim().toLowerCase(),
      vehicleId,
      pickupDate,
      returnDate,
      totalPrice
    );

    return {
      bookingId: Number(result.lastInsertRowid),
      totalPrice,
      days
    };
  });

  try {
    const result = createBooking();

    if (result.error) {
      return res.status(409).json({ error: result.error });
    }

    res.status(201).json({
      message: "Booking saved successfully!",
      ...result
    });
  } catch (error) {
    console.error("Booking error:", error);
    res.status(500).json({
      error: "Could not save the booking."
    });
  }
});

// Return a simple booking lookup by email.
app.get("/api/bookings", (req, res) => {
  const email = req.query.email;

  if (
    typeof email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  ) {
    return res.status(400).json({
      error: "Enter a valid email address."
    });
  }

  const bookings = db.prepare(`
    SELECT
      b.id, b.customer_name, b.email,
      b.pickup_date, b.return_date,
      b.total_price, b.status, v.name AS vehicle_name
    FROM bookings b
    JOIN vehicles v ON v.id = b.vehicle_id
    WHERE b.email = ?
    ORDER BY b.id DESC
  `).all(email.trim().toLowerCase());

  res.json(bookings);
});

// Handle unknown API endpoints.
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});

app.listen(PORT, () => {
  console.log(`Vehicle Rental System running at http://localhost:${PORT}`);
});
