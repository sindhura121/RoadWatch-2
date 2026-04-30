# 🚦 RoadWatch – Smart Road Safety Platform

> **Hackathon project** – Full-stack road issue reporting, danger scoring, and safe-route suggestions.

---

## 🗂️ Project Structure

```
RoadWatch/
├── client/               # Frontend (plain HTML + Leaflet.js)
│   ├── index.html
│   ├── css/styles.css
│   └── js/
│       ├── api.js        # All HTTP calls to backend
│       └── app.js        # Map, UI, interactions
└── server/               # Backend (Node.js + Express + MongoDB)
    ├── server.js          # Entry point + seed data
    ├── .env               # Environment variables
    ├── package.json
    ├── models/
    │   ├── User.js
    │   ├── Report.js
    │   └── RoadSegment.js
    ├── controllers/
    │   ├── userController.js
    │   ├── reportController.js
    │   └── segmentController.js
    ├── middleware/
    │   └── auth.js
    └── routes/
        └── index.js
```

---

## ⚙️ Prerequisites

- **Node.js** v18+ and npm
- **MongoDB** (local install OR MongoDB Atlas free tier)

---

## 🚀 Setup & Run

### 1. Install backend dependencies

```bash
cd RoadWatch/server
npm install
```

### 2. Configure environment

Edit `server/.env`:

```env
# For local MongoDB:
MONGO_URI=mongodb://localhost:27017/roadwatch

# For MongoDB Atlas (cloud):
# MONGO_URI=mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/roadwatch

JWT_SECRET=roadwatch_super_secret_key_change_me
PORT=5000
```

### 3. Start the backend

```bash
node server.js
# or for auto-reload during development:
npx nodemon server.js
```

You should see:
```
✅  MongoDB connected
🌱  Seeding demo road segments...
✅  Created 16 road segments
✅  Demo admin created – admin@roadwatch.com / admin123
✅  Demo driver created – driver@roadwatch.com / driver123
🚀  Server running on http://localhost:5000
```

### 4. Open the frontend

Simply open `client/index.html` in your browser:
- Double-click the file, OR
- Use a VS Code Live Server extension, OR
- Run `npx serve client` for a quick static server

---

## 👤 Demo Accounts

| Role   | Email                    | Password   |
|--------|--------------------------|------------|
| Driver | driver@roadwatch.com     | driver123  |
| Admin  | admin@roadwatch.com      | admin123   |

---

## 🗺️ Features

| Feature | Description |
|---|---|
| **Interactive Map** | Leaflet + OpenStreetMap, dark-themed |
| **Color-coded segments** | 🟢 Green (0–30) · 🟡 Yellow (31–60) · 🔴 Red (61–100) |
| **Report submission** | Click map or use GPS; photo upload supported |
| **Danger Score** | Formula: 0.5×R + 0.3×S + 0.2×A, weighted by trust score |
| **Smart alerts** | Banner warning when you pan near high-risk areas |
| **Admin dashboard** | Side panel with all open reports; confirm/dismiss |
| **Trust scores** | Users gain/lose trust when reports are confirmed/dismissed |
| **Safe routes** | Compares 3 route options by average danger score |
| **Segment status** | Admin can mark roads: Open / Under Repair / Resolved |
| **Segment timeline** | GET /api/segments/:id returns full report history |

---

## 📡 API Reference

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| POST | `/api/auth/register` | None | Register driver or admin |
| POST | `/api/auth/login` | None | Login, returns JWT |
| GET | `/api/auth/me` | Bearer | Get current user |
| POST | `/api/reports` | Driver | Submit report (multipart) |
| GET | `/api/reports` | Bearer | List reports |
| PATCH | `/api/reports/:id` | Admin | Confirm / dismiss report |
| GET | `/api/segments` | None | All segments with danger scores |
| GET | `/api/segments/:id` | None | Single segment + report timeline |
| POST | `/api/segments/:id/status` | Admin | Update segment status |
| GET | `/api/route` | None | Safe route suggestion |

---

## 🧮 Danger Score Formula

```
R_norm = min(reports_last_7d / 10, 1) × 100
S_norm = trust-weighted avg severity (1–3) / 3 × 100
A_norm = trust-weighted age-decay factor × 100

danger_score = 0.5 × R_norm + 0.3 × S_norm + 0.2 × A_norm
```

- Age decay: linear from 1.0 (new) → 0.0 (30 days old)
- Trust weight: user_trust_score / 50 (baseline = 1.0)

---

## 📦 Zip for submission

```bash
cd ..
zip -r RoadWatch.zip RoadWatch/
```

**You can zip the entire `RoadWatch/` folder into `RoadWatch.zip` and use it for the hackathon.**
