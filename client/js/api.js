// client/js/api.js
// All HTTP calls to the RoadWatch backend live here.

const API_BASE = 'http://localhost:5001/api';

// ── Auth helpers ──────────────────────────────────────────────────────────────
function getToken() { return localStorage.getItem('rw_token'); }
function getUser()  { return JSON.parse(localStorage.getItem('rw_user') || 'null'); }

function authHeaders(extra = {}) {
  return { 'Authorization': `Bearer ${getToken()}`, ...extra };
}

// Generic fetch wrapper
async function apiFetch(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || 'Request failed');
  return data;
}

// ── Auth ──────────────────────────────────────────────────────────────────────
const API = {
  async register(name, email, password, role = 'driver') {
    return apiFetch('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password, role }),
    });
  },

  async login(email, password) {
    return apiFetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
  },

  async getMe() {
    return apiFetch('/auth/me', { headers: authHeaders() });
  },

  // ── Reports ────────────────────────────────────────────────────────────────
  async createReport(formData) {
    return apiFetch('/reports', {
      method: 'POST',
      headers: authHeaders(), // NO Content-Type: browser sets multipart boundary
      body: formData,
    });
  },

  async getReports() {
    return apiFetch('/reports', { headers: authHeaders() });
  },

  async updateReport(id, status) {
    return apiFetch(`/reports/${id}`, {
      method: 'PATCH',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status }),
    });
  },

  // ── Segments ───────────────────────────────────────────────────────────────
  async getSegments() {
    return apiFetch('/segments');
  },

  async getSegment(id) {
    return apiFetch(`/segments/${id}`, { headers: authHeaders() });
  },

  async updateSegmentStatus(id, status) {
    return apiFetch(`/segments/${id}/status`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ status }),
    });
  },

  // ── Route suggestion ───────────────────────────────────────────────────────
  async getRoute(from_lat, from_lng, to_lat, to_lng) {
    const q = new URLSearchParams({ from_lat, from_lng, to_lat, to_lng });
    return apiFetch(`/route?${q}`);
  },
};
