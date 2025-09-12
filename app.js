// /workspace/app.js
const htmlElement = document.documentElement;
const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
const storedTheme = localStorage.getItem('theme');
if (storedTheme === 'dark' || (!storedTheme && prefersDark)) {
  htmlElement.classList.add('dark');
}

const els = {
  search: document.getElementById('search'),
  filterType: document.getElementById('filter-type'),
  filterState: document.getElementById('filter-state'),
  filterSeverity: document.getElementById('filter-severity'),
  cards: document.getElementById('cards'),
  statActive: document.getElementById('stat-active'),
  statMonitoring: document.getElementById('stat-monitoring'),
  statResolved: document.getElementById('stat-resolved'),
  themeToggle: document.getElementById('theme-toggle'),
};

document.getElementById('year').textContent = new Date().getFullYear();

els.themeToggle.addEventListener('click', () => {
  const isDark = htmlElement.classList.toggle('dark');
  localStorage.setItem('theme', isDark ? 'dark' : 'light');
});

let allDisasters = [];
let filtered = [];
let map;
let markersLayer;
const idToMarker = new Map();

init();

async function init() {
  try {
    const response = await fetch('/data/disasters.json', { cache: 'no-store' });
    allDisasters = await response.json();
  } catch (err) {
    console.error('Failed to load data', err);
    allDisasters = [];
  }

  setupFilters(allDisasters);
  setupMap();
  applyFilters();

  els.search.addEventListener('input', applyFilters);
  els.filterType.addEventListener('change', applyFilters);
  els.filterState.addEventListener('change', applyFilters);
  els.filterSeverity.addEventListener('change', applyFilters);
}

function setupFilters(items) {
  const types = Array.from(new Set(items.map(i => i.type))).filter(Boolean).sort();
  const states = Array.from(new Set(items.map(i => i.state))).filter(Boolean).sort();

  for (const t of types) {
    const opt = document.createElement('option');
    opt.value = t; opt.textContent = t; els.filterType.appendChild(opt);
  }
  for (const s of states) {
    const opt = document.createElement('option');
    opt.value = s; opt.textContent = s; els.filterState.appendChild(opt);
  }
}

function setupMap() {
  map = L.map('map', { zoomControl: true, attributionControl: false });
  map.setView([22.9734, 78.6569], 5);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
  }).addTo(map);
  markersLayer = L.layerGroup().addTo(map);
}

function applyFilters() {
  const q = (els.search.value || '').toLowerCase().trim();
  const type = els.filterType.value;
  const state = els.filterState.value;
  const severity = els.filterSeverity.value;

  filtered = allDisasters.filter(d => {
    if (type && d.type !== type) return false;
    if (state && d.state !== state) return false;
    if (severity && d.severity !== severity) return false;
    if (q) {
      const hay = [d.title, d.state, d.district, d.description, d.type].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  renderStats(filtered);
  renderCards(filtered);
  renderMarkers(filtered);
}

function renderStats(items) {
  const active = items.filter(i => i.status === 'Active').length;
  const monitoring = items.filter(i => i.status === 'Monitoring').length;
  const resolved = items.filter(i => i.status === 'Resolved').length;
  els.statActive.textContent = String(active);
  els.statMonitoring.textContent = String(monitoring);
  els.statResolved.textContent = String(resolved);
}

function renderCards(items) {
  els.cards.innerHTML = '';
  if (items.length === 0) {
    els.cards.innerHTML = '<p class="muted">No incidents match your filters.</p>';
    return;
  }
  for (const d of items) {
    const card = document.createElement('article');
    card.className = 'card';
    card.id = `card-${d.id}`;
    card.innerHTML = `
      <div class="row">
        <h3 style="margin:0;font-size:1.05rem;">${escapeHtml(d.title)}</h3>
        ${badgeForStatus(d.status)}
      </div>
      <div class="meta">${escapeHtml(d.state)}${d.district ? ', ' + escapeHtml(d.district) : ''} • Severity: ${escapeHtml(d.severity)} • ${new Date(d.lastUpdated).toLocaleString('en-IN')}</div>
      <p class="muted" style="margin:4px 0 0;">${escapeHtml(d.description || '')}</p>
      <div class="tags">
        <span class="tag">${escapeHtml(d.type)}</span>
        ${d.tags?.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('') || ''}
      </div>
      <div class="actions">
        ${d.sources?.[0] ? `<a class="btn" href="${encodeURI(d.sources[0].url)}" target="_blank" rel="noopener">Source</a>` : ''}
        <button class="btn primary" data-pan="${d.id}">View on map</button>
      </div>
    `;
    card.querySelector('[data-pan]')?.addEventListener('click', () => panTo(d.id));
    els.cards.appendChild(card);
  }
}

function renderMarkers(items) {
  markersLayer.clearLayers();
  idToMarker.clear();
  if (!items.length) return;
  const bounds = L.latLngBounds([]);
  for (const d of items) {
    if (!d.coordinates || d.coordinates.length !== 2) continue;
    const color = colorFor(d);
    const marker = L.circleMarker([d.coordinates[0], d.coordinates[1]], {
      radius: 8,
      color,
      weight: 2,
      opacity: 0.9,
      fillColor: color,
      fillOpacity: 0.25,
    });
    marker.bindPopup(`<strong>${escapeHtml(d.title)}</strong><br/><small>${escapeHtml(d.state)}${d.district ? ', ' + escapeHtml(d.district) : ''}</small>`);
    marker.on('click', () => {
      const el = document.getElementById(`card-${d.id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        el.classList.add('highlight');
        setTimeout(() => el.classList.remove('highlight'), 1200);
      }
    });
    marker.addTo(markersLayer);
    idToMarker.set(d.id, marker);
    bounds.extend(marker.getLatLng());
  }
  if (items.length > 1) {
    map.fitBounds(bounds.pad(0.15));
  } else if (items.length === 1) {
    const [lat, lng] = items[0].coordinates;
    map.setView([lat, lng], 8);
  }
}

function panTo(id) {
  const marker = idToMarker.get(id);
  if (!marker) return;
  map.setView(marker.getLatLng(), Math.max(map.getZoom(), 8), { animate: true });
  marker.openPopup();
}

function colorFor(d) {
  const byType = {
    Flood: '#0ea5a4',
    Cyclone: '#6366f1',
    Heatwave: '#f59e0b',
    Landslide: '#ef4444',
    Earthquake: '#e11d48',
    Drought: '#a16207',
    Wildfire: '#fb7185',
  };
  const bySeverity = {
    Low: '#10b981',
    Moderate: '#f59e0b',
    High: '#f97316',
    Severe: '#ef4444',
  };
  return byType[d.type] || bySeverity[d.severity] || '#0f766e';
}

function badgeForStatus(status) {
  const cls = status === 'Active' ? 'active' : status === 'Monitoring' ? 'monitoring' : 'resolved';
  return `<span class="badge ${cls}">${status}</span>`;
}

function escapeHtml(input) {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}