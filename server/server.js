// server/server.js
// Entry point for the RoadWatch Express backend

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const routes = require('./routes/index');
const RoadSegment = require('./models/RoadSegment');
const User = require('./models/User');

const app = express();
const PORT = process.env.PORT || 5000;

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded photos as static files
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
app.use('/uploads', express.static(uploadDir));

// ── API Routes ────────────────────────────────────────────────────────────────
app.use('/api', routes);

// ── Connect to MongoDB and start server ───────────────────────────────────────
mongoose
  .connect(process.env.MONGO_URI)
  .then(async () => {
    console.log('✅  MongoDB connected');
    await seedData(); // seed demo data on first run
    app.listen(PORT, () => console.log(`🚀  Server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('❌  MongoDB connection error:', err.message);
    process.exit(1);
  });

// ── Seed: create demo road segments and admin user ────────────────────────────
// We create a 4×4 grid of segments around New Delhi (India).
// Adjust BASE_LAT / BASE_LNG to centre on your city.
async function seedData() {
  const segCount = await RoadSegment.countDocuments();
  if (segCount > 0) return; // already seeded

  console.log('🌱  Seeding demo road segments...');

  // Centre point – New Delhi, India
  const BASE_LAT = 28.6139;
  const BASE_LNG = 77.2090;
  const CELL = 0.01; // ~1 km per cell

  const names = [
    'Connaught Place', 'Rajpath Boulevard', 'India Gate Road', 'Janpath',
    'Barakhamba Road', 'Minto Road', 'Deen Dayal Rd', 'Ashoka Road',
    'Tolstoy Marg', 'Kasturba Gandhi Marg', 'Parliament St', 'Sansad Marg',
    'Akbar Rd', 'Safdarjung Rd', 'Teen Murti Marg', 'Race Course Rd',
  ];

  const segments = [];
  let i = 0;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      const minLat = BASE_LAT + row * CELL;
      const minLng = BASE_LNG + col * CELL;
      segments.push({
        name: names[i] || `Segment ${i + 1}`,
        bbox: { minLat, minLng, maxLat: minLat + CELL, maxLng: minLng + CELL },
        center_lat: minLat + CELL / 2,
        center_lng: minLng + CELL / 2,
        danger_score: 0,
        status: 'open',
      });
      i++;
    }
  }

  await RoadSegment.insertMany(segments);
  console.log(`✅  Created ${segments.length} road segments`);

  // Create a demo admin user (password: admin123)
  const adminExists = await User.findOne({ email: 'admin@roadwatch.com' });
  if (!adminExists) {
    await User.create({
      name: 'Admin Officer',
      email: 'admin@roadwatch.com',
      password: 'admin123',
      role: 'admin',
      trust_score: 100,
    });
    console.log('✅  Demo admin created – admin@roadwatch.com / admin123');
  }

  // Create a demo driver user (password: driver123)
  const driverExists = await User.findOne({ email: 'driver@roadwatch.com' });
  if (!driverExists) {
    await User.create({
      name: 'Demo Driver',
      email: 'driver@roadwatch.com',
      password: 'driver123',
      role: 'driver',
    });
    console.log('✅  Demo driver created – driver@roadwatch.com / driver123');
  }
}
