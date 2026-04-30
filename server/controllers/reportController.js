// controllers/reportController.js
// Handles report submission, listing, and admin confirm/dismiss

const Report = require('../models/Report');
const RoadSegment = require('../models/RoadSegment');
const User = require('../models/User');
const { recalcSegmentScore } = require('./segmentController');

// Helper: find which segment a lat/lng belongs to
async function findSegmentForPoint(lat, lng) {
  const segment = await RoadSegment.findOne({
    'bbox.minLat': { $lte: lat },
    'bbox.maxLat': { $gte: lat },
    'bbox.minLng': { $lte: lng },
    'bbox.maxLng': { $gte: lng },
  });
  return segment;
}

// POST /api/reports – driver submits a report
exports.createReport = async (req, res) => {
  try {
    const { lat, lng, type, severity, description } = req.body;

    if (!lat || !lng || !type || !severity) {
      return res.status(400).json({ message: 'lat, lng, type, severity are required.' });
    }

    // Find the segment this point falls into
    const segment = await findSegmentForPoint(parseFloat(lat), parseFloat(lng));

    const report = await Report.create({
      user_id: req.user._id,
      lat: parseFloat(lat),
      lng: parseFloat(lng),
      type,
      severity,
      description: description || '',
      photo_url: req.file ? `/uploads/${req.file.filename}` : null,
      segment_id: segment ? segment._id : null,
    });

    // Recalculate danger score for the affected segment
    if (segment) {
      await recalcSegmentScore(segment._id, req.user.trust_score);
    }

    // Populate user info for response
    await report.populate('user_id', 'name email trust_score');

    res.status(201).json({ report });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/reports
// ALL drivers see ALL open+confirmed reports (crowdsourced – every driver sees every hazard)
// Admin sees everything including dismissed
exports.getReports = async (req, res) => {
  try {
    const filter = req.user.role === 'admin'
      ? {}
      : { status: { $in: ['open', 'confirmed'] } };

    const reports = await Report.find(filter)
      .populate('user_id', 'name email trust_score')
      .populate('segment_id', 'name danger_score status')
      .sort({ timestamp: -1 })
      .limit(500);

    res.json({ reports });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// PATCH /api/reports/:id – admin confirms, dismisses, OR resolves a report
// resolved = the specific obstacle (pole, debris etc.) has been fixed/removed
// It disappears from the map immediately, unlike dismiss (which means fake)
exports.updateReport = async (req, res) => {
  try {
    const { status } = req.body; // 'confirmed' | 'dismissed' | 'resolved'
    if (!['confirmed', 'dismissed', 'resolved'].includes(status)) {
      return res.status(400).json({ message: 'status must be confirmed, dismissed, or resolved.' });
    }

    const report = await Report.findById(req.params.id).populate('user_id');
    if (!report) return res.status(404).json({ message: 'Report not found.' });

    const oldStatus = report.status;
    report.status = status;
    await report.save();

    // Adjust trust score of the reporting user
    if (oldStatus === 'open') {
      // confirmed = real report → reward reporter
      // dismissed = fake/spam  → penalise reporter
      // resolved  = was real, now fixed → reward reporter
      const delta = (status === 'confirmed' || status === 'resolved') ? 5 : -5;
      await User.findByIdAndUpdate(report.user_id._id, {
        $inc: { trust_score: delta },
      });
    }

    // Recalculate danger score for the segment
    if (report.segment_id) {
      const reporter = await User.findById(report.user_id._id);
      await recalcSegmentScore(report.segment_id, reporter?.trust_score || 50);
    }

    res.json({ report });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
