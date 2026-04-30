// models/RoadSegment.js
// Mongoose schema for road segments (geographic grid cells or named roads)

const mongoose = require('mongoose');

// A "segment" is a rectangular bounding box on the map.
// We store its SW (min) and NE (max) corners.
const roadSegmentSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },

  // Bounding box: [minLat, minLng, maxLat, maxLng]
  bbox: {
    minLat: Number,
    minLng: Number,
    maxLat: Number,
    maxLng: Number,
  },

  // Center point (for map marker display)
  center_lat: Number,
  center_lng: Number,

  // Computed danger score 0–100
  danger_score: {
    type: Number,
    default: 0,
    min: 0,
    max: 100,
  },

  // Snapshot of score history [{date, score}] for timeline chart
  score_history: [
    {
      date: { type: Date, default: Date.now },
      score: Number,
    },
  ],

  last_updated: {
    type: Date,
    default: Date.now,
  },

  total_reports: {
    type: Number,
    default: 0,
  },

  // Reports submitted in the last 7 days
  reports_count_7d: {
    type: Number,
    default: 0,
  },

  status: {
    type: String,
    enum: ['open', 'under_repair', 'resolved'],
    default: 'open',
  },
});

module.exports = mongoose.model('RoadSegment', roadSegmentSchema);
