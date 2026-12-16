const STORAGE_LIST_KEY = 'hds_projects_step_v2';
const STORAGE_ACTIVE_KEY = 'hds_active_id_step_v2';

const views = [...document.querySelectorAll('.view')];
let projects = [];
let activeProject = null;

// Per-project workflow state & results
// state[pid] = { completedSteps: {}, applicableSteps: {}, results: {} }
let projectStates = {};

const ROAD_PRESETS = {
  'Two-lane Highway': { lanes: 2, width: 7.0, pavedShoulder: 1.5, earthenShoulder: 1.0, osdType: 'two', allowOSD: true, eMax: 0.07, standard: 'IRC:73 / IRC:38 / MoRTH Specifications' },
  'Four-lane National Highway': { lanes: 4, width: 14.0, pavedShoulder: 1.5, earthenShoulder: 1.5, osdType: 'one', allowOSD: true, eMax: 0.07, standard: 'IRC:SP:84 (Four-Laning)' },
  'Six-lane Highway': { lanes: 6, width: 21.0, pavedShoulder: 2.0, earthenShoulder: 1.5, osdType: 'one', allowOSD: false, eMax: 0.07, standard: 'IRC:SP:87 (Six-lane Highway)' },
  'Expressway': { lanes: 6, width: 22.5, pavedShoulder: 2.5, earthenShoulder: 1.5, osdType: 'one', allowOSD: false, eMax: 0.07, standard: 'IRC:SP:99 (Expressways)' },
  'Urban Road': { lanes: 4, width: 14.0, pavedShoulder: 1.5, earthenShoulder: 0.0, osdType: 'one', allowOSD: false, eMax: 0.04, standard: 'IRC:86 (Urban Roads)' }
};

const TERRAIN_PRESETS = {
  'Plain': { speed: 100, slopeN: 50, rateN: 150, radius: 400 },
  'Rolling': { speed: 80, slopeN: 50, rateN: 150, radius: 250 },
  'Mountainous': { speed: 50, slopeN: 40, rateN: 60, radius: 100 },
  'Steep': { speed: 40, slopeN: 40, rateN: 60, radius: 60 }
};

const ALL_STEP_IDS = [
  'project', 'camber', 'cross', 'ssd', 'osd',
  'curveGate', 'superelevation', 'widening', 'transition', 'gradeComp',
  'vertical', 'drawings', 'reports'
];

function getState() {
  const pid = activeProject ? activeProject.id : '__none__';
  if (!projectStates[pid]) {
    projectStates[pid] = {
      completed: { project: Boolean(activeProject) },
      applicable: {
        project: true,
        camber: true,
        cross: true,
        ssd: true,
        osd: true,
        curveGate: true,
        superelevation: false,
        widening: false,
        transition: false,
        gradeComp: false,
        vertical: true,
        drawings: true,
        reports: true
      },
      results: {}
    };
  }
  return projectStates[pid];
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function getFrictionForSpeed(V) {
  if (V <= 30) return 0.40;
  if (V <= 40) return 0.38;
  if (V <= 50) return 0.37;
  if (V <= 65) return 0.36;
  return 0.35;
}

function getAccelForSpeed(V) {
  if (V <= 30) return 1.30;
  if (V <= 40) return 1.24;
  if (V <= 50) return 1.11;
  if (V <= 65) return 0.92;
  if (V <= 80) return 0.72;
  return 0.53;
}

// Compute which steps are currently unlocked based on sequential completion
function getUnlockedMap() {
  const st = getState();
  const c = st.completed;
  const a = st.applicable;

  const u = { project: true };
  u.camber = Boolean(c.project);
  u.cross = Boolean(u.camber && c.camber);
  u.ssd = Boolean(u.cross && c.cross);

  // OSD: if road doesn't allow OSD (Expressway), auto-skip OSD to curveGate
  if (a.osd) {
    u.osd = Boolean(u.ssd && c.ssd);
    u.curveGate = Boolean(u.osd && c.osd);
  } else {
    u.osd = false;
    u.curveGate = Boolean(u.ssd && c.ssd);
  }

  // Optional Curve Sub-steps depend on curveGate completion & individual applicability
  let prevDone = Boolean(u.curveGate && c.curveGate);

  ['superelevation', 'widening', 'transition', 'gradeComp'].forEach(step => {
    if (a[step]) {
      u[step] = prevDone;
      prevDone = Boolean(u[step] && c[step]);
    } else {
      u[step] = false;
    }
  });

  u.vertical = prevDone;
  const allDesignDone = Boolean(u.vertical && c.vertical);
  u.drawings = allDesignDone;
  u.reports = allDesignDone;

  return u;
}

function updateSidebarLocks() {
  const st = getState();
  const unlocked = getUnlockedMap();

  ALL_STEP_IDS.forEach(id => {
    const btn = document.getElementById('nav-' + id);
    const badge = document.getElementById('badge-' + id);
    if (!btn || !badge) return;

    // Hide optional curve tabs completely if not applicable for current alignment!
    if (['osd', 'superelevation', 'widening', 'transition', 'gradeComp'].includes(id)) {
      btn.style.display = st.applicable[id] ? 'flex' : 'none';
    }

    if (st.completed[id]) {
      btn.classList.remove('locked');
      badge.textContent = 'DONE ✓';
      badge.className = 'step-badge done';
    } else if (unlocked[id]) {
      btn.classList.remove('locked');
      badge.textContent = 'READY';
      badge.className = 'step-badge ready';
    } else {
      btn.classList.add('locked');
      badge.textContent = 'LOCKED';
      badge.className = 'step-badge locked';
    }
  });
}

function showView(id) {
  const unlocked = getUnlockedMap();
  if (!unlocked[id]) {
    alert('Please complete the previous required design step first before opening this tab.');
    return;
  }

  views.forEach(v => v.classList.toggle('active', v.id === id));
  document.querySelectorAll('.nav').forEach(n => n.classList.toggle('active', n.dataset.view === id));

  const meta = {
    project: ['STEP 1 OF 6 · PROJECT INITIALIZATION', '1. Project Setup & Saved Projects'],
    camber: ['STEP 2A OF 6 · TRANSVERSE SLOPE', '2A. Camber (Crown Height) Design'],
    cross: ['STEP 2B OF 6 · ROADWAY WIDTH', '2B. Typical Cross Section'],
    ssd: ['STEP 3A OF 6 · SIGHT DISTANCE', '3A. Stopping Sight Distance (SSD)'],
    osd: ['STEP 3B OF 6 · PASSING SIGHT DISTANCE', '3B. Overtaking Sight Distance (OSD)'],
    curveGate: ['STEP 4 OF 6 · ALIGNMENT CONDITIONS', '4. Horizontal Curve & Gradient Applicability'],
    superelevation: ['STEP 4A OF 6 · CURVE BANKING', '4A. Superelevation Design'],
    widening: ['STEP 4B OF 6 · CURVE WIDENING', '4B. Extra Widening on Curves'],
    transition: ['STEP 4C OF 6 · SPIRAL TRANSITION', '4C. Transition Curve Design'],
    gradeComp: ['STEP 4D OF 6 · HILL ROAD CURVE', '4D. Grade Compensation'],
    vertical: ['STEP 5 OF 6 · VERTICAL PROFILE', '5. Vertical Curve (Summit / Valley)'],
    drawings: ['STEP 6A OF 6 · CAD SCHEMATICS', '6A. Consolidated Engineering Drawings'],
    reports: ['STEP 6B OF 6 · FINAL DELIVERABLE', '6B. Official Engineering Design Report']
  };

  if (meta[id]) {
    document.getElementById('stepTrackerEyebrow').textContent = meta[id][0];
    document.getElementById('pageTitle').textContent = meta[id][1];
  }

  // Refresh live preview for the opened tab
  if (id === 'camber') previewCamber();
  if (id === 'cross') previewCrossSection();
  if (id === 'ssd') previewSSD();
  if (id === 'osd') previewOSD();
  if (id === 'curveGate') toggleGateFields();
  if (id === 'superelevation') previewSuperelevation();
  if (id === 'widening') previewExtraWidening();
  if (id === 'transition') previewTransitionCurve();
  if (id === 'gradeComp') previewGradeComp();
  if (id === 'vertical') previewVerticalCurve();
  if (id === 'drawings') renderConsolidatedDrawings();
  if (id === 'reports') renderProfessionalReport();

  updateSidebarLocks();
}

document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));

// ==========================================
// STEP 1: PROJECT SETUP & MULTI-PROJECT SAVE
// ==========================================

function applyAutoProjectDefaults() {
  const road = document.getElementById('road').value;
  const terrain = document.getElementById('terrain').value;
  const rPreset = ROAD_PRESETS[road] || ROAD_PRESETS['Two-lane Highway'];
  const tPreset = TERRAIN_PRESETS[terrain] || TERRAIN_PRESETS['Plain'];

  let speed = tPreset.speed;
  if (road === 'Expressway' && (terrain === 'Plain' || terrain === 'Rolling')) speed = 120;
  if (road === 'Urban Road' && speed > 60) speed = 60;

  document.getElementById('speed').value = speed;
  document.getElementById('standard').value = rPreset.standard;
}

function startNewProjectForm() {
  document.getElementById('editingProjectId').value = '';
  document.getElementById('projectName').value = '';
  document.getElementById('contract').value = '';
  document.getElementById('road').value = 'Two-lane Highway';
  document.getElementById('terrain').value = 'Plain';
  applyAutoProjectDefaults();
  showView('project');
  document.getElementById('projectName').focus();
}

function autoSetSlowSpeed(speed) {
  const v = parseFloat(speed);
  if (v > 16) document.getElementById('osdSlowSpeed').value = v - 16;
}

function populateInputsFromProject(p) {
  const rPreset = ROAD_PRESETS[p.road] || ROAD_PRESETS['Two-lane Highway'];
  const tPreset = TERRAIN_PRESETS[p.terrain] || TERRAIN_PRESETS['Plain'];
  const V = parseFloat(p.speed) || tPreset.speed;
  const R = tPreset.radius;
  const st = getState();

  st.applicable.osd = rPreset.allowOSD;

  document.getElementById('camWidth').value = rPreset.width;
  document.getElementById('camSlopeN').value = tPreset.slopeN;

  document.getElementById('csCarriageway').value = rPreset.width;
  document.getElementById('csPavedShoulder').value = rPreset.pavedShoulder;
  document.getElementById('csEarthenShoulder').value = rPreset.earthenShoulder;
  document.getElementById('csCamberPct').value = (100 / tPreset.slopeN).toFixed(1);

  document.getElementById('ssdSpeed').value = V;
  document.getElementById('ssdFriction').value = getFrictionForSpeed(V);

  document.getElementById('osdSpeed').value = V;
  autoSetSlowSpeed(V);
  document.getElementById('osdAccel').value = getAccelForSpeed(V);
  document.getElementById('osdType').value = rPreset.osdType;

  document.getElementById('gateRadius').value = R;
  document.getElementById('seSpeed').value = V;
  document.getElementById('seRadius').value = R;
  document.getElementById('seEMax').value = rPreset.eMax;

  document.getElementById('ewLanes').value = rPreset.lanes;
  document.getElementById('ewRadius').value = R;
  document.getElementById('ewSpeed').value = V;

  document.getElementById('tcSpeed').value = V;
  document.getElementById('tcRadius').value = R;
  document.getElementById('tcRateN').value = tPreset.rateN;

  document.getElementById('gcRadius').value = R;
  document.getElementById('vcSpeed').value = V;
}

function persistProjects() {
  localStorage.setItem(STORAGE_LIST_KEY, JSON.stringify(projects));
  if (activeProject) localStorage.setItem(STORAGE_ACTIVE_KEY, activeProject.id);
}

function renderSavedProjectsList() {
  const chip = document.getElementById('activeProjectChip');
  if (chip) {
    chip.textContent = activeProject ? `${activeProject.name} (${activeProject.speed} km/h)` : 'No Active Project';
  }

  const panel = document.getElementById('savedProjectsPanel');
  if (!panel) return;
  if (!projects.length) {
    panel.innerHTML = `<p class="muted">No saved projects yet. Create and save your first project on the left.</p>`;
    return;
  }

  panel.innerHTML = projects.map(p => {
    const isAct = activeProject && activeProject.id === p.id;
    return `
      <div style="border:1px solid ${isAct ? '#2563eb' : 'var(--line)'};background:${isAct ? '#f0f6ff' : '#fff'};border-radius:8px;padding:11px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div>
          <b style="font-size:12px">${escapeHtml(p.name)}</b>
          <div class="muted tiny">${escapeHtml(p.road)} · ${escapeHtml(p.terrain)} · V=${escapeHtml(p.speed)} km/h</div>
        </div>
        <div style="display:flex;gap:6px">
          <button class="secondary" style="padding:6px 10px;font-size:11px" type="button" onclick="loadProject('${p.id}')">${isAct ? 'Active ✓' : 'Open'}</button>
          <button class="secondary" style="padding:6px 10px;font-size:11px;color:#b91c1c" type="button" onclick="deleteProject('${p.id}')">Delete</button>
        </div>
      </div>
    `;
  }).join('');
}

function loadProject(id) {
  const found = projects.find(p => p.id === id);
  if (!found) return;
  activeProject = found;
  persistProjects();

  document.getElementById('editingProjectId').value = found.id;
  document.getElementById('projectName').value = found.name;
  document.getElementById('location').value = found.location || '';
  document.getElementById('client').value = found.client || '';
  document.getElementById('road').value = found.road;
  document.getElementById('terrain').value = found.terrain;
  document.getElementById('speed').value = found.speed;
  document.getElementById('standard').value = found.standard;
  document.getElementById('engineerName').value = found.engineerName || '';
  document.getElementById('reviewerName').value = found.reviewerName || '';
  document.getElementById('contract').value = found.contract || '';

  const st = getState();
  st.completed.project = true;
  populateInputsFromProject(found);
  renderSavedProjectsList();
  updateSidebarLocks();
}

function deleteProject(id) {
  projects = projects.filter(p => p.id !== id);
  delete projectStates[id];
  if (activeProject && activeProject.id === id) {
    activeProject = projects[0] || null;
  }
  persistProjects();
  if (activeProject) {
    loadProject(activeProject.id);
  } else {
    renderSavedProjectsList();
    updateSidebarLocks();
    showView('project');
  }
}

document.getElementById('projectForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = document.getElementById('projectName').value.trim();
  if (!name) return;

  const existingId = document.getElementById('editingProjectId').value.trim();
  const projectData = {
    id: existingId || ('proj_' + Date.now()),
    name,
    location: document.getElementById('location').value.trim(),
    client: document.getElementById('client').value.trim(),
    road: document.getElementById('road').value,
    terrain: document.getElementById('terrain').value,
    speed: document.getElementById('speed').value,
    standard: document.getElementById('standard').value,
    engineerName: document.getElementById('engineerName').value.trim(),
    reviewerName: document.getElementById('reviewerName').value.trim(),
    contract: document.getElementById('contract').value.trim()
  };

  const idx = projects.findIndex(p => p.id === projectData.id);
  if (idx >= 0) projects[idx] = projectData;
  else projects.unshift(projectData);

  activeProject = projectData;
  document.getElementById('editingProjectId').value = projectData.id;
  persistProjects();

  const st = getState();
  st.completed.project = true;
  populateInputsFromProject(projectData);
  renderSavedProjectsList();
  updateSidebarLocks();
  showView('camber');
});

// ==========================================
// STEP 2A: CAMBER DESIGN
// ==========================================

function previewCamber() {
  const W = parseFloat(document.getElementById('camWidth').value) || 7.0;
  const n = parseFloat(document.getElementById('camSlopeN').value) || 50;
  const crownM = (W / 2) / n;
  const crownMM = crownM * 1000;
  const pct = 100 / n;

  const svg = `
    <svg viewBox="0 0 460 190" width="100%" class="eng-svg">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#334155"/>
        </marker>
      </defs>
      <!-- Subgrade base -->
      <rect x="45" y="128" width="370" height="14" fill="#e2e8f0" stroke="#64748b" stroke-width="1"/>
      <!-- Cambered Pavement -->
      <polygon points="45,128 230,82 415,128" fill="#dbeafe" stroke="#1e40af" stroke-width="2.2"/>
      <!-- Centreline -->
      <line x1="230" y1="54" x2="230" y2="152" stroke="#dc2626" stroke-dasharray="5,3" stroke-width="1.3"/>
      <text x="236" y="64" font-size="10" font-weight="700" fill="#dc2626">CL (Crown)</text>
      <!-- Crown Height Dimension -->
      <line x1="230" y1="82" x2="295" y2="82" stroke="#dc2626" stroke-dasharray="2,2"/>
      <line x1="288" y1="82" x2="288" y2="128" stroke="#dc2626" stroke-width="1.2" marker-start="url(#arr)" marker-end="url(#arr)"/>
      <text x="294" y="108" font-size="10" font-weight="700" fill="#dc2626">h = ${crownMM.toFixed(1)} mm</text>
      <!-- Slope Labels -->
      <text x="135" y="96" font-size="10" text-anchor="middle" fill="#1e3a8a" transform="rotate(-14 135 96)">Slope 1 in ${n} (${pct.toFixed(2)}%)</text>
      <text x="325" y="96" font-size="10" text-anchor="middle" fill="#1e3a8a" transform="rotate(14 325 96)">Slope 1 in ${n}</text>
      <!-- Width Dimension Line -->
      <line x1="45" y1="162" x2="415" y2="162" stroke="#334155" stroke-width="1.2" marker-start="url(#arr)" marker-end="url(#arr)"/>
      <text x="230" y="177" font-size="11" text-anchor="middle" font-weight="700" fill="#0f172a">Carriageway Width W = ${W.toFixed(2)} m (Half-width = ${(W/2).toFixed(2)} m)</text>
    </svg>
  `;

  document.getElementById('camResult').innerHTML = `
    <div class="final-badge">
      <span>FINAL CROWN HEIGHT (h)</span>
      <b>${crownM.toFixed(4)} m (${crownMM.toFixed(1)} mm)</b>
      <small>Transverse Cross-Slope: 1 in ${n} (${pct.toFixed(2)}%)</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Camber Design',
    W,
    pct,
    inputSummary: `W = ${W} m, Cross-fall = 1 in ${n}`,
    finalValue: `Crown h = ${crownM.toFixed(4)} m (${crownMM.toFixed(1)} mm) | ${pct.toFixed(2)}%`,
    status: 'Verified',
    svg
  };
}

function confirmCamber() {
  const data = previewCamber();
  const st = getState();
  st.results.camber = data;
  st.completed.camber = true;

  // Lock Carriageway & Camber into Step 2B Cross Section
  document.getElementById('csCarriageway').value = data.W;
  document.getElementById('csCamberPct').value = data.pct.toFixed(2);

  updateSidebarLocks();
  showView('cross');
}

// ==========================================
// STEP 2B: CROSS SECTION
// ==========================================

function previewCrossSection() {
  const cw = parseFloat(document.getElementById('csCarriageway').value) || 7.0;
  const ps = parseFloat(document.getElementById('csPavedShoulder').value) || 0;
  const es = parseFloat(document.getElementById('csEarthenShoulder').value) || 0;
  const cam = parseFloat(document.getElementById('csCamberPct').value) || 2.0;
  const shoulderSlope = Math.min(Math.max(cam + 0.5, 3.0), 5.0);
  const totalRoadway = cw + 2 * ps + 2 * es;

  const svg = `
    <svg viewBox="0 0 520 205" width="100%" class="eng-svg">
      <!-- Embankment Base -->
      <line x1="25" y1="142" x2="495" y2="142" stroke="#64748b" stroke-width="1.5"/>
      <!-- Left & Right Earthen Shoulders -->
      <polygon points="40,142 90,122 90,142" fill="#fef3c7" stroke="#b45309" stroke-width="1.5"/>
      <polygon points="430,142 480,142 430,122" fill="#fef3c7" stroke="#b45309" stroke-width="1.5"/>
      <!-- Left & Right Paved Shoulders -->
      <polygon points="90,142 90,122 150,110 150,142" fill="#e2e8f0" stroke="#475569" stroke-width="1.5"/>
      <polygon points="370,142 370,110 430,122 430,142" fill="#e2e8f0" stroke="#475569" stroke-width="1.5"/>
      <!-- Main Carriageway -->
      <polygon points="150,142 150,110 260,90 370,110 370,142" fill="#dbeafe" stroke="#1e40af" stroke-width="2"/>
      <!-- Centreline -->
      <line x1="260" y1="58" x2="260" y2="152" stroke="#dc2626" stroke-dasharray="4,3"/>
      <text x="260" y="50" font-size="10" text-anchor="middle" font-weight="700" fill="#dc2626">CL · Camber ${cam}%</text>
      <!-- Labels -->
      <text x="260" y="128" font-size="10" text-anchor="middle" font-weight="700" fill="#1e3a8a">Carriageway = ${cw.toFixed(2)} m</text>
      <text x="120" y="102" font-size="9" text-anchor="middle" fill="#334155">Paved ${ps}m</text>
      <text x="400" y="102" font-size="9" text-anchor="middle" fill="#334155">Paved ${ps}m</text>
      <text x="62" y="114" font-size="9" text-anchor="middle" fill="#92400e">Earth ${es}m</text>
      <text x="458" y="114" font-size="9" text-anchor="middle" fill="#92400e">Earth ${es}m</text>
      <!-- Total Width Bar -->
      <line x1="40" y1="166" x2="480" y2="166" stroke="#0f172a" stroke-width="1.3"/>
      <line x1="40" y1="160" x2="40" y2="172" stroke="#0f172a"/>
      <line x1="480" y1="160" x2="480" y2="172" stroke="#0f172a"/>
      <text x="260" y="185" font-size="11" text-anchor="middle" font-weight="800" fill="#1e40af">Total Roadway Width = ${totalRoadway.toFixed(2)} m (Shoulder Slope = ${shoulderSlope.toFixed(1)}%)</text>
    </svg>
  `;

  document.getElementById('csOutput').innerHTML = `
    <div class="final-badge">
      <span>TOTAL ROADWAY FORMATION WIDTH</span>
      <b>${totalRoadway.toFixed(2)} m</b>
      <small>IRC Shoulder Cross-Slope: ${shoulderSlope.toFixed(1)}% (0.5% steeper than pavement)</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Typical Cross Section',
    inputSummary: `CW = ${cw} m, Paved Sh = ${ps} m, Earthen Sh = ${es} m, Camber = ${cam}%`,
    finalValue: `Total Roadway Width = ${totalRoadway.toFixed(2)} m`,
    status: 'Verified',
    svg
  };
}

function confirmCrossSection() {
  const data = previewCrossSection();
  const st = getState();
  st.results.crossSection = data;
  st.completed.cross = true;
  updateSidebarLocks();
  showView('ssd');
}

// ==========================================
// STEP 3A: STOPPING SIGHT DISTANCE (SSD)
// ==========================================

function previewSSD() {
  const V = parseFloat(document.getElementById('ssdSpeed').value) || 80;
  const t = parseFloat(document.getElementById('ssdTime').value) || 2.5;
  const f = parseFloat(document.getElementById('ssdFriction').value) || 0.35;
  const gPct = parseFloat(document.getElementById('ssdGrade').value) || 0;

  const v = V / 3.6;
  const lagDist = v * t;
  const denom = 2 * 9.81 * (f + gPct / 100);
  const brakeDist = denom > 0 ? (v * v) / denom : 0;
  const ssdOneWay = lagDist + brakeDist;
  const ssdTwoWay = 2 * ssdOneWay;

  const svg = `
    <svg viewBox="0 0 460 185" width="100%" class="eng-svg">
      <!-- Road line -->
      <line x1="25" y1="125" x2="435" y2="125" stroke="#334155" stroke-width="2.5"/>
      <!-- Vehicle -->
      <rect x="35" y="102" width="44" height="20" rx="4" fill="#2563eb"/>
      <circle cx="46" cy="123" r="4" fill="#0f172a"/>
      <circle cx="68" cy="123" r="4" fill="#0f172a"/>
      <!-- Driver Eye Line (1.2m) to Object (0.15m) -->
      <line x1="65" y1="104" x2="405" y2="118" stroke="#dc2626" stroke-dasharray="4,3" stroke-width="1.3"/>
      <!-- Obstruction -->
      <rect x="405" y="114" width="10" height="10" fill="#dc2626"/>
      <text x="410" y="106" font-size="9" text-anchor="middle" font-weight="700" fill="#dc2626">Object (0.15m)</text>
      <!-- Lag vs Braking Split -->
      <line x1="205" y1="88" x2="205" y2="132" stroke="#64748b" stroke-dasharray="3,3"/>
      <text x="135" y="96" font-size="9" text-anchor="middle" fill="#1e3a8a">Lag = ${lagDist.toFixed(1)} m</text>
      <text x="305" y="96" font-size="9" text-anchor="middle" fill="#1e3a8a">Braking = ${brakeDist.toFixed(1)} m</text>
      <!-- Total SSD Dimension -->
      <line x1="65" y1="68" x2="405" y2="68" stroke="#1e40af" stroke-width="1.8"/>
      <line x1="65" y1="62" x2="65" y2="74" stroke="#1e40af"/>
      <line x1="405" y1="62" x2="405" y2="74" stroke="#1e40af"/>
      <text x="235" y="60" font-size="11" text-anchor="middle" font-weight="800" fill="#1e40af">Design SSD = ${ssdOneWay.toFixed(2)} m</text>
      <text x="230" y="162" font-size="10" text-anchor="middle" fill="#1e293b">V = ${V} km/h · f = ${f} · Grade = ${gPct}% · Two-Way Single Lane SSD = ${ssdTwoWay.toFixed(2)} m</text>
    </svg>
  `;

  document.getElementById('ssdResult').innerHTML = `
    <div class="final-badge">
      <span>DESIGN STOPPING SIGHT DISTANCE (SSD)</span>
      <b>${ssdOneWay.toFixed(2)} m</b>
      <small>Two-way traffic on single-lane road: ${ssdTwoWay.toFixed(2)} m</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Stopping Sight Distance',
    ssdOneWay,
    inputSummary: `V = ${V} km/h, t = ${t} s, f = ${f}, Grade = ${gPct}%`,
    finalValue: `SSD = ${ssdOneWay.toFixed(2)} m (Two-way: ${ssdTwoWay.toFixed(2)} m)`,
    status: 'Verified',
    svg
  };
}

function confirmSSD() {
  const data = previewSSD();
  const st = getState();
  st.results.ssd = data;
  st.completed.ssd = true;

  // Pass SSD to Step 5 Vertical Curve automatically
  document.getElementById('vcSD').value = data.ssdOneWay.toFixed(2);

  updateSidebarLocks();
  if (st.applicable.osd) {
    showView('osd');
  } else {
    showView('curveGate');
  }
}

// ==========================================
// STEP 3B: OVERTAKING SIGHT DISTANCE (OSD)
// ==========================================

function previewOSD() {
  const V = parseFloat(document.getElementById('osdSpeed').value) || 80;
  let Vb = parseFloat(document.getElementById('osdSlowSpeed').value);
  const a = parseFloat(document.getElementById('osdAccel').value) || 0.72;
  const type = document.getElementById('osdType').value;

  if (!(Vb > 0) || Vb >= V) {
    Vb = Math.max(V - 16, 10);
    document.getElementById('osdSlowSpeed').value = Vb;
  }

  const v = V / 3.6;
  const vb = Vb / 3.6;
  const s = 0.7 * vb + 6;
  const T = Math.sqrt((4 * s) / a);
  const d1 = vb * 2;
  const d2 = vb * T + 2 * s;
  const d3 = type === 'two' ? v * T : 0;
  const osd = d1 + d2 + d3;
  const minZone = 3 * osd;
  const desirableZone = 5 * osd;

  const svg = `
    <svg viewBox="0 0 460 185" width="100%" class="eng-svg">
      <line x1="20" y1="120" x2="440" y2="120" stroke="#334155" stroke-width="2.2"/>
      <!-- Overtaking Vehicle A -->
      <rect x="30" y="100" width="36" height="16" rx="3" fill="#2563eb"/>
      <text x="48" y="94" font-size="9" text-anchor="middle" font-weight="700" fill="#1e40af">A1</text>
      <!-- Overtaken Vehicle B -->
      <rect x="165" y="100" width="42" height="16" rx="3" fill="#64748b"/>
      <text x="186" y="94" font-size="9" text-anchor="middle" font-weight="700" fill="#475569">B (Slow)</text>
      <!-- Opposing Vehicle C -->
      ${type === 'two' ? `<rect x="385" y="100" width="36" height="16" rx="3" fill="#dc2626"/><text x="403" y="94" font-size="9" text-anchor="middle" font-weight="700" fill="#dc2626">C (Opp.)</text>` : ''}
      <!-- d1, d2, d3 markers -->
      <text x="82" y="136" font-size="9" text-anchor="middle" fill="#334155">d1=${d1.toFixed(1)}m</text>
      <text x="210" y="136" font-size="9" text-anchor="middle" fill="#334155">d2=${d2.toFixed(1)}m</text>
      ${type === 'two' ? `<text x="345" y="136" font-size="9" text-anchor="middle" fill="#334155">d3=${d3.toFixed(1)}m</text>` : ''}
      <!-- Total OSD -->
      <line x1="48" y1="64" x2="403" y2="64" stroke="#1e40af" stroke-width="1.8"/>
      <text x="225" y="56" font-size="11" text-anchor="middle" font-weight="800" fill="#1e40af">OSD = ${osd.toFixed(2)} m (T = ${T.toFixed(2)} s)</text>
      <text x="230" y="164" font-size="10" text-anchor="middle" fill="#0f172a">Min Overtaking Zone (3×OSD) = ${minZone.toFixed(0)} m · Desirable (5×OSD) = ${desirableZone.toFixed(0)} m</text>
    </svg>
  `;

  document.getElementById('osdResult').innerHTML = `
    <div class="final-badge">
      <span>OVERTAKING SIGHT DISTANCE (OSD)</span>
      <b>${osd.toFixed(2)} m</b>
      <small>Min Zone: ${minZone.toFixed(0)} m | Desirable Zone: ${desirableZone.toFixed(0)} m</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Overtaking Sight Distance',
    inputSummary: `V = ${V} km/h, Vb = ${Vb} km/h, ${type === 'two' ? 'Two-way' : 'One-way'}`,
    finalValue: `OSD = ${osd.toFixed(2)} m (Zone: ${minZone.toFixed(0)}–${desirableZone.toFixed(0)} m)`,
    status: 'Verified',
    svg
  };
}

function confirmOSD() {
  const data = previewOSD();
  const st = getState();
  st.results.osd = data;
  st.completed.osd = true;
  updateSidebarLocks();
  showView('curveGate');
}

function skipOSD() {
  const st = getState();
  st.results.osd = null;
  st.completed.osd = true;
  updateSidebarLocks();
  showView('curveGate');
}

// ==========================================
// STEP 4: CURVE & GRADIENT APPLICABILITY GATE
// ==========================================

function toggleGateFields() {
  const hasCurve = document.getElementById('hasHorizontalCurve').value === 'yes';
  const hasGrad = document.getElementById('hasGradient').value === 'yes';

  document.getElementById('gateCurveFields').style.display = hasCurve ? 'block' : 'none';
  document.getElementById('gateGradeFields').style.display = hasGrad ? 'block' : 'none';

  const V = activeProject ? parseFloat(activeProject.speed) : 80;
  const R = parseFloat(document.getElementById('gateRadius').value) || 250;
  const G = parseFloat(document.getElementById('gateGrade').value) || 3.3;

  const camberPct = parseFloat(document.getElementById('csCamberPct').value) || 2.0;
  const e75 = hasCurve && R > 0 ? Math.pow(0.75 * V, 2) / (127 * R) : 0;

  const needSE = hasCurve && e75 > (camberPct / 100);
  const needEW = hasCurve && R <= 300;
  const needTC = needSE;
  const needGC = hasCurve && hasGrad && G > 4.0 && R <= 300;

  const activeList = [];
  if (needSE) activeList.push('4A. Superelevation');
  if (needEW) activeList.push('4B. Extra Widening');
  if (needTC) activeList.push('4C. Transition Curve');
  if (needGC) activeList.push('4D. Grade Compensation');

  const box = document.getElementById('gateSummaryBox');
  if (activeList.length) {
    box.innerHTML = `<b>Applicable Modules Unlocked Next:</b><p>${activeList.join(' → ')}</p>`;
  } else {
    box.innerHTML = `<b>No Horizontal Curve Modules Needed</b><p>Either road is straight or curve radius is large enough that normal camber suffices. Proceeding directly to Step 5 (Vertical Curve).</p>`;
  }
}

function applyAlignmentGate() {
  const hasCurve = document.getElementById('hasHorizontalCurve').value === 'yes';
  const hasGrad = document.getElementById('hasGradient').value === 'yes';
  const V = activeProject ? parseFloat(activeProject.speed) : 80;
  const R = parseFloat(document.getElementById('gateRadius').value) || 250;
  const G = parseFloat(document.getElementById('gateGrade').value) || 3.3;
  const camberPct = parseFloat(document.getElementById('csCamberPct').value) || 2.0;

  const e75 = hasCurve && R > 0 ? Math.pow(0.75 * V, 2) / (127 * R) : 0;
  const needSE = hasCurve && e75 > (camberPct / 100);
  const needEW = hasCurve && R <= 300;
  const needTC = needSE;
  const needGC = hasCurve && hasGrad && G > 4.0 && R <= 300;

  const st = getState();
  st.applicable.superelevation = needSE;
  st.applicable.widening = needEW;
  st.applicable.transition = needTC;
  st.applicable.gradeComp = needGC;

  // Clear results of non-applicable modules
  if (!needSE) { st.results.superelevation = null; st.completed.superelevation = false; }
  if (!needEW) { st.results.widening = null; st.completed.widening = false; }
  if (!needTC) { st.results.transition = null; st.completed.transition = false; }
  if (!needGC) { st.results.gradeComp = null; st.completed.gradeComp = false; }

  // Sync Radius & Grade into applicable curve tabs
  document.getElementById('seSpeed').value = V;
  document.getElementById('seRadius').value = R;
  document.getElementById('ewSpeed').value = V;
  document.getElementById('ewRadius').value = R;
  document.getElementById('tcSpeed').value = V;
  document.getElementById('tcRadius').value = R;
  document.getElementById('gcGrade').value = G;
  document.getElementById('gcRadius').value = R;
  document.getElementById('vcNeeded').value = hasGrad ? 'yes' : 'no';

  st.completed.curveGate = true;
  updateSidebarLocks();

  if (needSE) showView('superelevation');
  else if (needEW) showView('widening');
  else if (needTC) showView('transition');
  else if (needGC) showView('gradeComp');
  else showView('vertical');
}

// ==========================================
// STEP 4A: SUPERELEVATION
// ==========================================

function previewSuperelevation() {
  const V = parseFloat(document.getElementById('seSpeed').value) || 80;
  const R = parseFloat(document.getElementById('seRadius').value) || 250;
  const fMax = parseFloat(document.getElementById('seFriction').value) || 0.15;
  const eMax = parseFloat(document.getElementById('seEMax').value) || 0.07;

  let eDesign = Math.pow(0.75 * V, 2) / (127 * R);
  let status = 'OK (75% Speed Rule)';

  if (eDesign > eMax) {
    eDesign = eMax;
    const fReq = (V * V) / (127 * R) - eMax;
    if (fReq <= fMax) {
      status = `Capped at e_max (f_req = ${fReq.toFixed(3)} ≤ ${fMax})`;
    } else {
      const Va = Math.sqrt(127 * R * (eMax + fMax));
      status = `Restrict Speed to ${Va.toFixed(1)} km/h`;
    }
  }

  const W = parseFloat(document.getElementById('csCarriageway').value) || 7.0;
  const raiseOuterM = eDesign * W;
  const riseY = (135 - Math.min(eDesign * 600, 68)).toFixed(1);

  const svg = `
    <svg viewBox="0 0 460 185" width="100%" class="eng-svg">
      <line x1="45" y1="135" x2="415" y2="135" stroke="#94a3b8" stroke-dasharray="4,3"/>
      <polygon points="55,135 385,135 385,${riseY}" fill="#dbeafe" stroke="#1e40af" stroke-width="2.2"/>
      <line x1="395" y1="${riseY}" x2="395" y2="135" stroke="#dc2626" stroke-width="1.5"/>
      <text x="402" y="${(Number(riseY) + 135) / 2}" font-size="10" font-weight="700" fill="#dc2626">E = ${raiseOuterM.toFixed(3)} m</text>
      <text x="220" y="${Number(riseY) - 8}" font-size="11" text-anchor="middle" font-weight="800" fill="#1e40af">Design e = ${(eDesign * 100).toFixed(2)}% (1 in ${(1 / eDesign).toFixed(1)})</text>
      <text x="230" y="164" font-size="10" text-anchor="middle" fill="#0f172a">V = ${V} km/h · R = ${R} m · W = ${W} m · ${status}</text>
    </svg>
  `;

  document.getElementById('seResult').innerHTML = `
    <div class="final-badge">
      <span>DESIGN SUPERELEVATION (e)</span>
      <b>${eDesign.toFixed(4)} (${(eDesign * 100).toFixed(2)}%)</b>
      <small>Outer Edge Raise E = ${raiseOuterM.toFixed(3)} m · ${escapeHtml(status)}</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Superelevation Design',
    rawE: eDesign,
    inputSummary: `V = ${V} km/h, R = ${R} m, e_max = ${eMax}`,
    finalValue: `e = ${eDesign.toFixed(4)} (${(eDesign * 100).toFixed(2)}%) | Raise = ${raiseOuterM.toFixed(3)} m`,
    status,
    svg
  };
}

function confirmSuperelevation() {
  const data = previewSuperelevation();
  const st = getState();
  st.results.superelevation = data;
  st.completed.superelevation = true;

  // Auto-link e into Transition Curve
  document.getElementById('tcSuper').value = data.rawE.toFixed(4);
  if (!st.applicable.widening) {
    const W = parseFloat(document.getElementById('csCarriageway').value) || 7.0;
    document.getElementById('tcWidth').value = W.toFixed(2);
  }

  updateSidebarLocks();
  if (st.applicable.widening) showView('widening');
  else if (st.applicable.transition) showView('transition');
  else if (st.applicable.gradeComp) showView('gradeComp');
  else showView('vertical');
}

// ==========================================
// STEP 4B: EXTRA WIDENING
// ==========================================

function previewExtraWidening() {
  const n = parseFloat(document.getElementById('ewLanes').value) || 2;
  const l = parseFloat(document.getElementById('ewWheelbase').value) || 6.1;
  const R = parseFloat(document.getElementById('ewRadius').value) || 200;
  const V = parseFloat(document.getElementById('ewSpeed').value) || 80;

  const wm = (n * l * l) / (2 * R);
  const wps = V / (9.5 * Math.sqrt(R));
  const we = wm + wps;

  const svg = `
    <svg viewBox="0 0 460 185" width="100%" class="eng-svg">
      <!-- Normal Curved Corridor -->
      <path d="M 40 145 Q 230 35 420 145" fill="none" stroke="#93c5fd" stroke-width="28"/>
      <!-- Widened Inner Edge -->
      <path d="M 40 145 Q 230 55 420 145" fill="none" stroke="#1e40af" stroke-width="2" stroke-dasharray="5,3"/>
      <path d="M 40 131 Q 230 21 420 131" fill="none" stroke="#1e40af" stroke-width="2"/>
      <text x="230" y="95" font-size="11" text-anchor="middle" font-weight="800" fill="#1e40af">Total Extra Widening We = ${we.toFixed(3)} m</text>
      <text x="230" y="114" font-size="10" text-anchor="middle" fill="#334155">Mechanical Wm = ${wm.toFixed(3)} m + Psychological Wps = ${wps.toFixed(3)} m</text>
      <text x="230" y="164" font-size="10" text-anchor="middle" fill="#0f172a">Lanes n = ${n} · Wheelbase l = ${l} m · R = ${R} m · ${R > 50 ? 'Provide equally on both sides' : 'Provide on inner side'}</text>
    </svg>
  `;

  document.getElementById('ewResult').innerHTML = `
    <div class="final-badge">
      <span>TOTAL EXTRA WIDENING (W<sub>e</sub>)</span>
      <b>${we.toFixed(3)} m</b>
      <small>Wm = ${wm.toFixed(3)} m + Wps = ${wps.toFixed(3)} m</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Extra Widening',
    rawWe: we,
    inputSummary: `n = ${n}, l = ${l} m, R = ${R} m, V = ${V} km/h`,
    finalValue: `We = ${we.toFixed(3)} m`,
    status: 'Verified',
    svg
  };
}

function confirmExtraWidening() {
  const data = previewExtraWidening();
  const st = getState();
  st.results.widening = data;
  st.completed.widening = true;

  // Auto-link W + We into Transition Curve
  const W = parseFloat(document.getElementById('csCarriageway').value) || 7.0;
  document.getElementById('tcWidth').value = (W + data.rawWe).toFixed(3);

  updateSidebarLocks();
  if (st.applicable.transition) showView('transition');
  else if (st.applicable.gradeComp) showView('gradeComp');
  else showView('vertical');
}

// ==========================================
// STEP 4C: TRANSITION CURVE
// ==========================================

function previewTransitionCurve() {
  const V = parseFloat(document.getElementById('tcSpeed').value) || 80;
  const R = parseFloat(document.getElementById('tcRadius').value) || 250;
  const e = parseFloat(document.getElementById('tcSuper').value) || 0.07;
  const W = parseFloat(document.getElementById('tcWidth').value) || 7.5;
  const N = parseFloat(document.getElementById('tcRateN').value) || 150;
  const rot = document.getElementById('tcRotation').value;

  const C = Math.min(Math.max(80 / (75 + V), 0.5), 0.8);
  const v = V / 3.6;
  const ls1 = Math.pow(v, 3) / (C * R);
  const ls2 = rot === 'center' ? (e * N * W) / 2 : (e * N * W);
  const terrain = activeProject ? activeProject.terrain : 'Plain';
  const k = (terrain === 'Mountainous' || terrain === 'Steep') ? 1.0 : 2.7;
  const ls3 = (k * V * V) / R;

  const Ls = Math.max(ls1, ls2, ls3);
  const shift = (Ls * Ls) / (24 * R);

  const svg = `
    <svg viewBox="0 0 460 185" width="100%" class="eng-svg">
      <!-- Tangent Straight -->
      <line x1="35" y1="140" x2="175" y2="140" stroke="#334155" stroke-width="2.5"/>
      <line x1="175" y1="140" x2="290" y2="140" stroke="#94a3b8" stroke-dasharray="4,3"/>
      <!-- Spiral Transition -->
      <path d="M 175 140 Q 255 136 315 92" fill="none" stroke="#dc2626" stroke-width="3"/>
      <!-- Circular Curve -->
      <path d="M 315 92 Q 365 55 415 45" fill="none" stroke="#1e40af" stroke-width="3"/>
      <!-- Key Points -->
      <circle cx="175" cy="140" r="4" fill="#0f172a"/>
      <text x="175" y="155" font-size="9" text-anchor="middle" font-weight="700">TS (Start)</text>
      <circle cx="315" cy="92" r="4" fill="#dc2626"/>
      <text x="325" y="102" font-size="9" font-weight="700" fill="#dc2626">SC (Circular Start)</text>
      <text x="235" y="96" font-size="11" text-anchor="middle" font-weight="800" fill="#dc2626">Spiral Ls = ${Ls.toFixed(2)} m</text>
      <text x="230" y="172" font-size="10" text-anchor="middle" fill="#0f172a">Shift S = ${shift.toFixed(3)} m · (Ls1=${ls1.toFixed(1)}m, Ls2=${ls2.toFixed(1)}m, Ls3=${ls3.toFixed(1)}m)</text>
    </svg>
  `;

  document.getElementById('tcResult').innerHTML = `
    <div class="final-badge">
      <span>TRANSITION CURVE LENGTH (L<sub>s</sub>)</span>
      <b>${Ls.toFixed(2)} m</b>
      <small>Shift S = ${shift.toFixed(3)} m</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Transition Curve',
    inputSummary: `V = ${V} km/h, R = ${R} m, e = ${e}, W+We = ${W} m, 1 in ${N}`,
    finalValue: `Ls = ${Ls.toFixed(2)} m | Shift S = ${shift.toFixed(3)} m`,
    status: 'Verified',
    svg
  };
}

function confirmTransitionCurve() {
  const data = previewTransitionCurve();
  const st = getState();
  st.results.transition = data;
  st.completed.transition = true;
  updateSidebarLocks();

  if (st.applicable.gradeComp) showView('gradeComp');
  else showView('vertical');
}

// ==========================================
// STEP 4D: GRADE COMPENSATION
// ==========================================

function previewGradeComp() {
  const grade = parseFloat(document.getElementById('gcGrade').value) || 5.5;
  const R = parseFloat(document.getElementById('gcRadius').value) || 120;

  const rawGC = Math.min((30 + R) / R, 75 / R);
  const gc = Number(rawGC.toFixed(2));
  const compGrade = Math.max(grade - gc, 4.0);

  const svg = `
    <svg viewBox="0 0 460 185" width="100%" class="eng-svg">
      <line x1="45" y1="140" x2="415" y2="140" stroke="#94a3b8" stroke-dasharray="4,3"/>
      <line x1="55" y1="140" x2="405" y2="48" stroke="#94a3b8" stroke-width="1.8" stroke-dasharray="5,4"/>
      <line x1="55" y1="140" x2="405" y2="75" stroke="#1e40af" stroke-width="2.8"/>
      <text x="400" y="40" font-size="10" text-anchor="end" fill="#64748b">Original Grade = ${grade.toFixed(2)}%</text>
      <text x="400" y="94" font-size="11" text-anchor="end" font-weight="800" fill="#1e40af">Compensated Grade = ${compGrade.toFixed(2)}%</text>
      <text x="230" y="164" font-size="10" text-anchor="middle" fill="#0f172a">Grade Compensation = ${gc.toFixed(2)}% · Radius R = ${R} m (IRC min floor = 4.0%)</text>
    </svg>
  `;

  document.getElementById('gcResult').innerHTML = `
    <div class="final-badge">
      <span>COMPENSATED GRADIENT</span>
      <b>${compGrade.toFixed(2)}%</b>
      <small>Grade Compensation Applied = ${gc.toFixed(2)}%</small>
    </div>
    ${svg}
  `;

  return {
    module: 'Grade Compensation',
    inputSummary: `Gradient = ${grade}%, R = ${R} m`,
    finalValue: `${compGrade.toFixed(2)}% (GC = ${gc.toFixed(2)}%)`,
    status: 'Verified',
    svg
  };
}

function confirmGradeComp() {
  const data = previewGradeComp();
  const st = getState();
  st.results.gradeComp = data;
  st.completed.gradeComp = true;
  updateSidebarLocks();
  showView('vertical');
}

// ==========================================
// STEP 5: VERTICAL CURVE (SUMMIT & VALLEY)
// ==========================================

function previewVerticalCurve() {
  const needed = document.getElementById('vcNeeded').value === 'yes';
  document.getElementById('vcInputs').style.display = needed ? 'block' : 'none';
  const out = document.getElementById('vcResult');

  if (!needed) {
    out.innerHTML = `<div class="notice"><b>Vertical Curve Skipped</b><p>Uniform longitudinal grade selected. Click Complete Design below to unlock CAD Drawings &amp; Official Report.</p></div>`;
    return null;
  }

  const n1 = parseFloat(document.getElementById('vcN1').value) || 0;
  const n2 = parseFloat(document.getElementById('vcN2').value) || 0;
  const S = parseFloat(document.getElementById('vcSD').value) || 120;
  const V = parseFloat(document.getElementById('vcSpeed').value) || 80;

  const N = Math.abs(n1 - n2) / 100; // Deviation angle in radians
  const isSummit = (n1 - n2) > 0;
  let L = 0;
  let curveType = isSummit ? 'Summit (Crest) Curve' : 'Valley (Sag) Curve';

  if (N > 0) {
    if (isSummit) {
      // IRC Summit Curve for SSD (H = 1.2m, h = 0.15m -> 2*(sqrt(H)+sqrt(h))^2 = 4.4)
      L = (N * S * S) / 4.4;
      if (L < S) L = 2 * S - (4.4 / N);
    } else {
      // IRC Valley Curve: max of comfort (0.38 * N * V^3)^0.5 and headlight sight distance
      const v = V / 3.6;
      const lComfort = 2 * Math.pow((N * Math.pow(v, 3)) / 0.6, 0.5);
      let lHeadlight = (N * S * S) / (1.5 + 0.035 * S);
      if (lHeadlight < S) lHeadlight = 2 * S - (1.5 + 0.035 * S) / N;
      L = Math.max(lComfort, lHeadlight);
    }
  }

  const pathD = isSummit
    ? 'M 45 140 L 140 85 Q 230 45 320 85 L 415 140'
    : 'M 45 55 L 140 110 Q 230 150 320 110 L 415 55';

  const svg = `
    <svg viewBox="0 0 460 185" width="100%" class="eng-svg">
      <path d="${pathD}" fill="none" stroke="#1e40af" stroke-width="2.8"/>
      <line x1="140" y1="35" x2="140" y2="150" stroke="#94a3b8" stroke-dasharray="3,3"/>
      <line x1="320" y1="35" x2="320" y2="150" stroke="#94a3b8" stroke-dasharray="3,3"/>
      <line x1="140" y1="150" x2="320" y2="150" stroke="#dc2626" stroke-width="1.5"/>
      <text x="230" y="166" font-size="10" text-anchor="middle" font-weight="800" fill="#dc2626">Vertical Curve Length L = ${L.toFixed(2)} m</text>
      <text x="230" y="26" font-size="11" text-anchor="middle" font-weight="700" fill="#1e40af">${curveType} · n1=${n1}% to n2=${n2}% (N=${(N*100).toFixed(2)}%)</text>
    </svg>
  `;

  out.innerHTML = `
    <div class="final-badge">
      <span>${curveType.toUpperCase()} LENGTH (L)</span>
      <b>${L.toFixed(2)} m</b>
      <small>Algebraic Grade Difference N = ${(N * 100).toFixed(2)}% · Sight Distance S = ${S} m</small>
    </div>
    ${svg}
  `;

  return {
    module: curveType,
    inputSummary: `n1 = ${n1}%, n2 = ${n2}%, S = ${S} m`,
    finalValue: `Length L = ${L.toFixed(2)} m`,
    status: 'Verified',
    svg
  };
}

function confirmVerticalCurve() {
  const data = previewVerticalCurve();
  const st = getState();
  st.results.vertical = data;
  st.completed.vertical = true;
  updateSidebarLocks();
  showView('drawings');
}

// ==========================================
// STEP 6A & 6B: DRAWINGS & OFFICIAL REPORT
// ==========================================

function renderConsolidatedDrawings() {
  const container = document.getElementById('consolidatedDrawings');
  if (!container) return;
  const items = Object.values(getState().results).filter(Boolean);
  if (!items.length) {
    container.innerHTML = `<div class="panel"><p class="muted">No drawings generated yet.</p></div>`;
    return;
  }
  container.innerHTML = items.map(item => `
    <article class="module-card">
      <div class="eyebrow">CAD SCHEMATIC</div>
      <h4>${escapeHtml(item.module)}</h4>
      <p><b>Final Value:</b> ${escapeHtml(item.finalValue)}</p>
      ${item.svg}
    </article>
  `).join('');
}

function renderProfessionalReport() {
  const sheet = document.getElementById('professionalReportSheet');
  if (!sheet) return;
  const p = activeProject;
  if (!p) return;

  const completed = Object.values(getState().results).filter(Boolean);
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const rowsHtml = completed.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><b>${escapeHtml(r.module)}</b></td>
      <td>${escapeHtml(r.inputSummary)}</td>
      <td><b>${escapeHtml(r.finalValue)}</b></td>
      <td><span class="status ready">${escapeHtml(r.status)}</span></td>
    </tr>
  `).join('');

  const drawingsHtml = `<div class="report-drawings-grid">${completed.map(r => `
    <div class="report-drawing-box">
      <div class="eyebrow">${escapeHtml(r.module)}</div>
      ${r.svg}
    </div>
  `).join('')}</div>`;

  sheet.innerHTML = `
    <div class="report-header">
      <div>
        <div class="eyebrow">HIGHWAY DESIGN SUITE · ENGINEERING DESIGN REPORT</div>
        <h2>${escapeHtml(p.name)}</h2>
        <p class="muted">${escapeHtml(p.location)} · ${escapeHtml(p.standard)}</p>
      </div>
      <div class="report-meta">
        <div><b>Report Date:</b> ${today}</div>
        <div><b>Doc Ref:</b> HDS-RPT-01</div>
        <div><b>Status:</b> Verified Sequential Design</div>
      </div>
    </div>

    <div class="report-section">
      <h4>1. Project Design Basis &amp; Parameters</h4>
      <table class="report-table">
        <tbody>
          <tr><th>Client / Authority</th><td>${escapeHtml(p.client || '—')}</td><th>Road Category</th><td>${escapeHtml(p.road)}</td></tr>
          <tr><th>Terrain Classification</th><td>${escapeHtml(p.terrain)}</td><th>Design Speed (V)</th><td>${escapeHtml(p.speed)} km/h</td></tr>
          <tr><th>Governing Standard</th><td>${escapeHtml(p.standard)}</td><th>Contract / Chainage</th><td>${escapeHtml(p.contract || '—')}</td></tr>
        </tbody>
      </table>
    </div>

    <div class="report-section">
      <h4>2. Summary of Applicable Engineering Design Outputs</h4>
      <table class="report-table">
        <thead>
          <tr><th>#</th><th>Design Step</th><th>Design Inputs</th><th>Final Design Value</th><th>Status</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    <div class="report-section">
      <h4>3. Technical Engineering Schematic Drawings</h4>
      ${drawingsHtml}
    </div>

    <div class="report-signoff">
      <div>
        <span>PREPARED BY</span>
        <b>${escapeHtml(p.engineerName || 'Highway Design Engineer')}</b>
        <small>Civil / Geometric Design</small>
      </div>
      <div>
        <span>CHECKED &amp; VERIFIED BY</span>
        <b>${escapeHtml(p.reviewerName || 'Senior Highway Engineer')}</b>
        <small>Quality &amp; IRC Compliance</small>
      </div>
      <div>
        <span>APPROVED BY</span>
        <b>Authorized Signatory</b>
        <small>${escapeHtml(p.client || 'Client / Authority')}</small>
      </div>
    </div>
  `;
}

// Startup initialization
try {
  projects = JSON.parse(localStorage.getItem(STORAGE_LIST_KEY) || '[]');
  const savedActiveId = localStorage.getItem(STORAGE_ACTIVE_KEY);
  activeProject = projects.find(p => p.id === savedActiveId) || projects[0] || null;
} catch (e) {
  projects = [];
  activeProject = null;
}

if (activeProject) {
  loadProject(activeProject.id);
} else {
  applyAutoProjectDefaults();
  renderSavedProjectsList();
  updateSidebarLocks();
}