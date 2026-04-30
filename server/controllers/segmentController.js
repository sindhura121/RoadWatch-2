// controllers/segmentController.js
// Handles road segment queries, danger-score recalculation, and status updates

const RoadSegment = require('../models/RoadSegment');
const Report = require('../models/Report');

// ─────────────────────────────────────────────────────────────────────────────
// DANGER SCORE FORMULA
//
//  score = clamp(0.5 × R_norm + 0.3 × S_norm + 0.2 × A_norm, 0, 100)
//
//  R_norm  = min(reports_7d / 10, 1) × 100   (10 reports = max R)
//  S_norm  = average severity (1–3) / 3 × 100
//  A_norm  = age-decay weighted score
//  Each report weighted by user trust_score / 50 (baseline = 1)
// ─────────────────────────────────────────────────────────────────────────────
const SEVERITY_MAP = { low: 1, medium: 2, high: 3 };

// Urgent types get a score BOOST — these block roads immediately
// A fallen pole or accident is dangerous regardless of report count
const URGENT_TYPES = ['pole', 'tree', 'debris', 'accident'];
const URGENT_BOOST = 25; // adds 25 points directly to final score

async function recalcSegmentScore(segmentId) {
  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  // Fetch all non-dismissed reports for this segment
  const reports = await Report.find({
    segment_id: segmentId,
    status: { $ne: 'dismissed' },
  }).populate('user_id', 'trust_score');

  if (reports.length === 0) {
    await RoadSegment.findByIdAndUpdate(segmentId, {
      danger_score: 0,
      total_reports: 0,
      reports_count_7d: 0,
      last_updated: new Date(),
      $push: { score_history: { date: new Date(), score: 0 } },
    });
    return;
  }

  const recent = reports.filter((r) => now - new Date(r.timestamp).getTime() < sevenDaysMs);

  // R component: normalise recent count (10 = full score)
  const R_norm = Math.min(recent.length / 10, 1) * 100;

  // S component: trust-weighted average severity
  let totalWeight = 0;
  let weightedSeverity = 0;
  let ageDecaySum = 0;

  for (const r of reports) {
    const trustWeight = (r.user_id?.trust_score || 50) / 50; // 1 = baseline
    const sev = SEVERITY_MAP[r.severity] || 1;
    const ageMs = now - new Date(r.timestamp).getTime();
    // Age decay: 1 = brand new, approaches 0 as report ages past 30 days
    const ageFactor = Math.max(0, 1 - ageMs / (30 * 24 * 60 * 60 * 1000));

    weightedSeverity += sev * trustWeight;
    totalWeight += trustWeight;
    ageDecaySum += ageFactor * trustWeight;
  }

  const S_norm = totalWeight > 0 ? (weightedSeverity / totalWeight / 3) * 100 : 0;
  const A_norm = totalWeight > 0 ? (ageDecaySum / totalWeight) * 100 : 0;

  // Check if any report is an urgent obstacle type → apply boost
  const hasUrgent = reports.some(r => URGENT_TYPES.includes(r.type) && r.status !== 'dismissed');
  const urgentBoost = hasUrgent ? URGENT_BOOST : 0;
  const score = Math.min(Math.round(0.5 * R_norm + 0.3 * S_norm + 0.2 * A_norm) + urgentBoost, 100);

  await RoadSegment.findByIdAndUpdate(segmentId, {
    danger_score: score,
    total_reports: reports.length,
    reports_count_7d: recent.length,
    last_updated: new Date(),
    $push: { score_history: { date: new Date(), score } },
  });
}

// GET /api/segments – return all segments with their danger scores
exports.getSegments = async (req, res) => {
  try {
    const segments = await RoadSegment.find().select('-score_history');
    res.json({ segments });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/segments/:id – get single segment with full timeline
exports.getSegment = async (req, res) => {
  try {
    const segment = await RoadSegment.findById(req.params.id);
    if (!segment) return res.status(404).json({ message: 'Segment not found.' });

    // Get all reports for this segment
    const reports = await Report.find({ segment_id: segment._id })
      .populate('user_id', 'name trust_score')
      .sort({ timestamp: -1 });

    res.json({ segment, reports });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/segments/:id/status – admin marks segment status
exports.updateSegmentStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['open', 'under_repair', 'resolved'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status.' });
    }

    const segment = await RoadSegment.findByIdAndUpdate(
      req.params.id,
      { status, last_updated: new Date() },
      { new: true }
    );
    if (!segment) return res.status(404).json({ message: 'Segment not found.' });

    res.json({ segment });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/route – simple danger-aware route suggestion
exports.getRoute = async (req, res) => {
  try {
    const { from_lat, from_lng, to_lat, to_lng } = req.query;
    if (!from_lat || !from_lng || !to_lat || !to_lng) {
      return res.status(400).json({ message: 'from_lat, from_lng, to_lat, to_lng are required.' });
    }

    const fLat = parseFloat(from_lat);
    const fLng = parseFloat(from_lng);
    const tLat = parseFloat(to_lat);
    const tLng = parseFloat(to_lng);

    // Get all segments
    const allSegments = await RoadSegment.find().select('-score_history');

    // We simulate 3 routes by slightly varying the waypoints
    const offsets = [0, 0.002, -0.002]; // latitude nudge
    const routes = offsets.map((offset, i) => {
      // Midpoint with a slight variation
      const midLat = (fLat + tLat) / 2 + offset;
      const midLng = (fLng + tLng) / 2 + offset;

      // Find segments near this route (simple bounding-box check)
      const routeSegs = allSegments.filter((seg) => {
        const cLat = seg.center_lat;
        const cLng = seg.center_lng;
        if (!cLat || !cLng) return false;
        // Rough: segment center within 0.05 degrees of the direct line
        const dLat = Math.abs(cLat - midLat);
        const dLng = Math.abs(cLng - midLng);
        return dLat < 0.08 && dLng < 0.08;
      });

      const totalDanger = routeSegs.reduce((sum, s) => sum + s.danger_score, 0);
      const avgDanger = routeSegs.length > 0 ? totalDanger / routeSegs.length : 0;

      return {
        route_id: i + 1,
        label: i === 0 ? 'Direct Route' : i === 1 ? 'Northern Bypass' : 'Southern Bypass',
        waypoints: [
          { lat: fLat, lng: fLng },
          { lat: midLat, lng: midLng },
          { lat: tLat, lng: tLng },
        ],
        segments_on_route: routeSegs.map((s) => ({
          id: s._id,
          name: s.name,
          danger_score: s.danger_score,
          status: s.status,
        })),
        total_danger: Math.round(totalDanger),
        avg_danger: Math.round(avgDanger),
      };
    });

    // Sort by average danger (safest first)
    routes.sort((a, b) => a.avg_danger - b.avg_danger);
    routes[0].recommended = true;

    res.json({ routes });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// Export recalcSegmentScore so reportController can use it
exports.recalcSegmentScore = recalcSegmentScore;
