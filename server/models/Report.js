// models/Report.js
// Mongoose schema for road issue reports submitted by drivers

const mongoose = require('mongoose');

const reportSchema = new mongoose.Schema({
  user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  // Geographic coordinates of the reported issue
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },

  // Type of road issue
  type: {
    type: String,
    enum: [
      'pothole',      // hole in road
      'crack',        // road surface crack
      'uneven',       // uneven/bumpy surface
      'flooding',     // waterlogging
      'pole',         // fallen electric pole / street light pole
      'debris',       // rocks, rubble, garbage blocking road
      'tree',         // fallen tree or branch
      'accident',     // vehicle accident or breakdown
      'construction', // construction blockage
      'animal',       // animal on road
    ],
    required: true,
  },

  // Severity maps to numeric weight: low=1, medium=2, high=3
  severity: {
    type: String,
    enum: ['low', 'medium', 'high'],
    required: true,
  },

  description: {
    type: String,
    trim: true,
    default: '',
  },

  // URL/path to uploaded photo (optional)
  photo_url: {
    type: String,
    default: null,
  },

  timestamp: {
    type: Date,
    default: Date.now,
  },

  // Lifecycle status of this report
  status: {
    type: String,
    enum: ['open', 'confirmed', 'dismissed'],
    default: 'open',
  },

  // Which road segment this report belongs to (set on creation)
  segment_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'RoadSegment',
    default: null,
  },
});

// Virtual: numeric severity (used in danger score calculation)
reportSchema.virtual('severity_value').get(function () {
  return { low: 1, medium: 2, high: 3 }[this.severity] || 1;
});

module.exports = mongoose.model('Report', reportSchema);
