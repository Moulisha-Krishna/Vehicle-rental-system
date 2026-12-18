
const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(
  path.join(__dirname, "vehicle_rental.db"),
  { readonly: true }
);

console.log("Vehicles:");
console.table(
  db.prepare("SELECT * FROM vehicles").all()
);

console.log("Bookings:");
console.table(
  db.prepare(`
    SELECT id, customer_name, email, vehicle_id,
           pickup_date, return_date, total_price, status
    FROM bookings
  `).all()
);

console.log(
  "Total bookings:",
  db.prepare("SELECT COUNT(*) AS total FROM bookings").get().total
);

db.close();
