// routes/index.js
// Wires all API routes together

const express = require('express');
const multer = require('multer');
const path = require('path');
const router = express.Router();

const { protect, adminOnly } = require('../middleware/auth');
const userCtrl = require('../controllers/userController');
const reportCtrl = require('../controllers/reportController');
const segmentCtrl = require('../controllers/segmentController');

// ── Multer: file uploads ──────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, '../uploads')),
  filename: (req, file, cb) =>
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`),
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only images allowed'));
  },
});

// ── Auth ──────────────────────────────────────────────────────────────────────
router.post('/auth/register', userCtrl.register);
router.post('/auth/login', userCtrl.login);
router.get('/auth/me', protect, userCtrl.getMe);

// ── Reports ───────────────────────────────────────────────────────────────────
router.post('/reports', protect, upload.single('photo'), reportCtrl.createReport);
router.get('/reports', protect, reportCtrl.getReports);
router.patch('/reports/:id', protect, adminOnly, reportCtrl.updateReport);

// ── Segments ──────────────────────────────────────────────────────────────────
router.get('/segments', segmentCtrl.getSegments);
router.get('/segments/:id', segmentCtrl.getSegment);
router.post('/segments/:id/status', protect, adminOnly, segmentCtrl.updateSegmentStatus);

// ── Route suggestion ──────────────────────────────────────────────────────────
router.get('/route', segmentCtrl.getRoute);

module.exports = router;
