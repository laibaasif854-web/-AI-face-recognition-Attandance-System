/**
 * face-engine.js — Live Scanner & Simulated Face Recognition
 * GCUF AI Attendance System
 *
 * Camera is real (getUserMedia). Recognition is simulated by cycling through
 * the student list stored in Firestore via dbGetStudents().
 *
 * Functions exported to window:
 *   startScanCamera()   — open webcam, show scanner UI
 *   stopScanCamera()    — close webcam, reset scanner UI
 *   simulateScan()      — pick next student, check duplicate, mark attendance
 *   clearScanLog()      — empty the scan log list
 *
 * Globals expected (from CDN / firebase-config.js / db.js / notifications.js):
 *   window.firebase, window.db
 *   dbGetStudents(), dbCheckAttendanceToday(), dbMarkAttendance()
 *   pushNotification()
 *   window.refreshDashboardStats (optional, called after scan)
 */

'use strict';

/* ─────────────────────────────────────────────
   STATE
───────────────────────────────────────────── */

let _faceModelsLoaded = false;
async function loadFaceModels() {
  if (_faceModelsLoaded) return;
  if (typeof faceapi === 'undefined') {
    console.error('[face-api] face-api.js is not loaded');
    return;
  }
  try {
    const modelsUrl = '/models';
    await faceapi.nets.ssdMobilenetv1.loadFromUri(modelsUrl);
    await faceapi.nets.faceLandmark68Net.loadFromUri(modelsUrl);
    await faceapi.nets.faceRecognitionNet.loadFromUri(modelsUrl);
    _faceModelsLoaded = true;
    console.log('%c[face-api] Models loaded ✓', 'color:#22c55e;font-weight:bold;');
  } catch (err) {
    console.error('[face-api] Error loading models:', err);
  }
}
window.loadFaceModels = loadFaceModels;

async function extractFaceDescriptors(photosBase64) {
  await loadFaceModels();
  if (!_faceModelsLoaded) return [];
  
  const descriptors = [];
  for (const b64 of photosBase64) {
    if (b64 === 'simulated' || !b64) continue;
    try {
      const img = new Image();
      img.src = b64;
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
      
      const detection = await faceapi.detectSingleFace(img).withFaceLandmarks().withFaceDescriptor();
      if (detection && detection.descriptor) {
        descriptors.push(Array.from(detection.descriptor));
      } else {
        console.warn('[face-api] No face detected in one of the registration photos');
      }
    } catch (e) {
      console.warn('[face-api] Extraction failed:', e);
    }
  }
  return descriptors;
}
window.extractFaceDescriptors = extractFaceDescriptors;

let _faceMatcher = null;
async function buildFaceMatcher(students) {
  await loadFaceModels();
  if (!_faceModelsLoaded) return;
  
  if (typeof showToast === 'function') showToast('⏳ Building AI Face Matcher...', 'info');
  
  const labeledDescriptors = [];
  for (const s of students) {
    if (s.faceDescriptors && s.faceDescriptors.length > 0) {
      try {
        const descriptors = s.faceDescriptors.map(d => new Float32Array(d));
        labeledDescriptors.push(new faceapi.LabeledFaceDescriptors(s.id.toString(), descriptors));
      } catch(e) {
        console.warn(`[face-api] Invalid descriptor for student ${s.name}`);
      }
    }
  }
  
  if (labeledDescriptors.length > 0) {
    _faceMatcher = new faceapi.FaceMatcher(labeledDescriptors, 0.6); // Distance threshold
    console.log(`[face-api] FaceMatcher built for ${labeledDescriptors.length} students`);
    if (typeof showToast === 'function') showToast('✅ AI Engine Ready!', 'success');
  } else {
    _faceMatcher = null;
    console.log('[face-api] No valid face descriptors found.');
  }
}

/** Active MediaStream from getUserMedia, or null when camera is off. */
let scanStream = null;

/** Index into the students array used to cycle through students during simulation. */
let scanSimIdx = 0;

/** Whether the camera is actively scanning. */
let scanActive = false;

/** Cached student list (refreshed every time startScanCamera is called). */
let _scanStudents = [];

/** Set of student IDs already marked present today — skip these during scanning. */
let _markedToday = new Set();

/** Timer handle for auto-hiding the recognition popup. */
let _popupTimer = null;

/* ─────────────────────────────────────────────
   HELPERS — DATE / TIME
───────────────────────────────────────────── */

/**
 * Returns today's date as YYYY-MM-DD (local time).
 * @returns {string}
 */
function todayStr() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm   = String(d.getMonth() + 1).padStart(2, '0');
  const dd   = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns the current time as HH:MM AM/PM (local time).
 * @returns {string}
 */
function nowStr() {
  const d    = new Date();
  let hours  = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours      = hours % 12 || 12;
  return `${hours}:${mins} ${ampm}`;
}

/**
 * Extract up-to-2-letter initials from a full name.
 * @param {string} name
 * @returns {string}
 */
function initials(name) {
  if (!name || !name.trim()) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

/**
 * Generate a random confidence value between min and max (inclusive).
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function _randomConfidence(min = 85, max = 98) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/* ─────────────────────────────────────────────
   HELPERS — DOM
───────────────────────────────────────────── */

/**
 * Safely get a DOM element by ID.
 * @param {string} id
 * @returns {HTMLElement|null}
 */
function _g(id) {
  return document.getElementById(id);
}

/**
 * Set text content of an element.
 * @param {string} id
 * @param {string} text
 */
function _st(id, text) {
  const el = _g(id);
  if (el) el.textContent = text;
}

/**
 * Show / hide elements.
 * @param {string} id
 * @param {boolean} [visible=true]
 */
function _vis(id, visible = true) {
  const el = _g(id);
  if (!el) return;
  if (visible) {
    el.classList.remove('hidden');
    el.style.display = '';
  } else {
    el.classList.add('hidden');
    el.style.display = 'none';
  }
}

/* ─────────────────────────────────────────────
   SCANNER STATUS TEXT
───────────────────────────────────────────── */

/**
 * Update the scanner status label (#scanner-status).
 * @param {string} text
 * @param {'scanning'|'recognized'|'denied'|'offline'} [state='scanning']
 */
function _setScannerStatus(text, state = 'scanning') {
  const el = _g('scanner-status');
  if (!el) return;
  el.textContent  = text;
  el.dataset.state = state;

  // Optional: reflect state in className for CSS hooks
  el.className = el.className.replace(/\bstatus-\w+/g, '').trim();
  el.classList.add(`status-${state}`);
}

/**
 * Update the confidence display (#scanner-confidence).
 * @param {number|null} pct  Pass null to clear.
 */
function _setScannerConfidence(pct) {
  const el = _g('scanner-confidence');
  if (!el) return;
  el.textContent = pct !== null ? `${pct}%` : '—';
}

/* ─────────────────────────────────────────────
   RECOGNITION POPUP
───────────────────────────────────────────── */

/**
 * Show the recognition popup for a student.
 * @param {{ name:string, roll:string }} student
 * @param {number}  confidence
 * @param {'Present'|'Denied'|'Duplicate'} status
 */
function _showRecPopup(student, confidence, status) {
  _st('rec-popup-name',       student.name || '—');
  _st('rec-popup-roll',       (student.roll || '—') + ' · ' + (student.dept || ''));
  _st('rec-popup-confidence', `${confidence}% Match`);

  const statusEl = _g('rec-popup-status');
  if (statusEl) {
    const isPresent = status === 'Present';
    statusEl.textContent = isPresent ? '✓ MARKED PRESENT' : (status === 'Duplicate' ? '⚠ ALREADY MARKED' : '✗ DENIED');
    statusEl.style.color = isPresent ? '#4ade80' : (status === 'Duplicate' ? '#fcd34d' : '#f87171');
  }

  const popup = _g('rec-popup');
  if (!popup) return;

  popup.classList.remove('popup-present', 'popup-denied', 'popup-duplicate', 'show');
  popup.classList.add(status === 'Present' ? 'popup-present' : 'popup-denied', 'show');
  popup.style.display = 'block';

  clearTimeout(_popupTimer);
  _popupTimer = setTimeout(() => {
    popup.classList.remove('show');
    popup.style.display = 'none';
  }, 3000);
}

/** Immediately hide the recognition popup. */
function _hideRecPopup() {
  clearTimeout(_popupTimer);
  const popup = _g('rec-popup');
  if (popup) { popup.classList.add('hidden'); popup.style.display = 'none'; }
}

/* ─────────────────────────────────────────────
   CAMERA WRAP FLASH
───────────────────────────────────────────── */

/**
 * Flash the camera wrapper with a success or error colour.
 * @param {'flash-success'|'flash-error'} cls
 */
function _flashCamera(cls) {
  const wrap = _g('scanner-camera-wrap');
  if (!wrap) return;
  wrap.classList.remove('flash-success', 'flash-error');
  // Force reflow so the animation restarts if the same class is added again
  void wrap.offsetWidth;
  wrap.classList.add(cls);
  setTimeout(() => wrap.classList.remove(cls), 700);
}

/* ─────────────────────────────────────────────
   SCAN LOG
───────────────────────────────────────────── */

/**
 * Prepend a new entry to #scanner-log-entries.
 * @param {{ name:string, roll:string }} student
 * @param {string}  time
 * @param {'Present'|'Denied'|'Duplicate'} status
 */
function _addLogEntry(student, time, status) {
  const container = _g('scanner-log-entries');
  if (!container) return;

  const isPresent = status === 'Present';
  const badgeClass = isPresent ? 'badge badge-green' : 'badge badge-red';
  const badgeLabel = isPresent ? 'Present' : status;

  const entry = document.createElement('div');
  entry.className = 'scan-log-entry';
  entry.innerHTML = `
    <div class="scan-log-avatar">${initials(student.name || '?')}</div>
    <div class="scan-log-info">
      <div class="scan-log-name">${_escHtml(student.name || '—')}</div>
      <div class="scan-log-roll">${_escHtml(student.roll || '—')}</div>
    </div>
    <div class="scan-log-time">${_escHtml(time)}</div>
    <span class="badge ${badgeClass}">${badgeLabel}</span>
  `;

  // Prepend so newest is at top
  container.insertBefore(entry, container.firstChild);
}

/**
 * Minimal HTML escape to prevent XSS in dynamically inserted names.
 * @param {string} str
 * @returns {string}
 */
function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ─────────────────────────────────────────────
   PUBLIC — startScanCamera()
───────────────────────────────────────────── */

/** Auto-scan interval reference */
let scanIntervalId = null;

/**
 * Starts the automatic scanning interval loop.
 */
function startAutoScanLoop() {
  stopAutoScanLoop();
  scanIntervalId = setInterval(() => {
    if (scanActive) {
      recognizeFace();
    }
  }, 1000); // ⚡ 1s interval for real AI
  console.log('[face-engine] Auto-scan loop started.');
}

/**
 * Stops the automatic scanning interval loop.
 */
function stopAutoScanLoop() {
  if (scanIntervalId) {
    clearInterval(scanIntervalId);
    scanIntervalId = null;
    console.log('[face-engine] Auto-scan loop stopped.');
  }
}

/* ─────────────────────────────────────────────
   PUBLIC — recognizeFace() (Replaces simulateScan)
───────────────────────────────────────────── */

/**
 * Capture frame from the video, detect face, and match against loaded descriptors.
 */
async function recognizeFace() {
  if (!scanActive || !_faceModelsLoaded) return;
  const video = _g('scanner-video');
  if (!video || video.paused || video.ended) return;

  // Prevent overlapping detections
  if (window._isDetectingFace) return;
  window._isDetectingFace = true;

  try {
    const detection = await faceapi.detectSingleFace(video).withFaceLandmarks().withFaceDescriptor();
    
    if (detection && _faceMatcher) {
      const match = _faceMatcher.findBestMatch(detection.descriptor);
      
      // If we find a known face with a good match (distance < 0.6)
      if (match.label !== 'unknown' && match.distance < 0.6) {
        const studentId = match.label;
        const student = _scanStudents.find(s => s.id.toString() === studentId);
        
        if (student) {
          const now = Date.now();
          // Check if the student was scanned in the last 10 seconds to prevent rapid double-scanning
          if (!window._lastScanTime) window._lastScanTime = {};
          if (!window._lastScanTime[student.id] || (now - window._lastScanTime[student.id]) > 10000) {
            window._lastScanTime[student.id] = now;
            
            const confidence = Math.round((1 - match.distance) * 100);
            const date = todayStr();
            const time = nowStr();
            
            _setScannerStatus('ANALYZING…', 'scanning');
            
            try {
              await dbMarkAttendance({
                studentId:   student.id,
                studentName: student.name  || '',
                roll:        student.roll  || '',
                dept:        student.dept  || '',
                date:        date,
                timeIn:      time,
                status:      'Present',
                confidence:  confidence,
                adminUid:    student.adminUid || null
              });
              
              _setScannerStatus(`RECOGNIZED: ${(student.name || '').toUpperCase()}`, 'recognized');
              _flashCamera('flash-success');
              _showRecPopup(student, confidence, 'Present');
              _addLogEntry(student, time, 'Present');
              
              // Push notification (best-effort)
              try {
                await pushNotification(
                  'Attendance Marked',
                  `${student.name} (${student.roll}) marked Present at ${time}.`,
                  'attendance', 'admin', student.id
                );
              } catch (e) { console.warn('[face-engine] pushNotification error:', e); }

              // Refresh dashboard
              clearTimeout(window._dashRefreshTimer);
              window._dashRefreshTimer = setTimeout(() => {
                if (typeof window.refreshDashboardStats === 'function') window.refreshDashboardStats();
              }, 1500);
              
            } catch (e) {
              if (e.message && e.message.startsWith('DUPLICATE:')) {
                console.warn('[face-engine] Duplicate attendance:', student.name);
                _setScannerStatus(`DUPLICATE: ${(student.name || '').toUpperCase()}`, 'error');
                if (typeof showToast === 'function') showToast(`Duplicate: ${student.name} ki attendance aaj already lag chuki hai`, 'warning');
                
                // Temporarily disable scanner status update for 3 seconds
                window._isDetectingFace = true;
                setTimeout(() => {
                  if (scanActive) _setScannerStatus('CAMERA ACTIVE', 'active');
                  window._isDetectingFace = false;
                }, 3000);
              } else {
                console.error('[face-engine] dbMarkAttendance error:', e);
              }
            }
          }
        }
      }
    }
  } catch(e) {
    console.error('[face-engine] Face detection error:', e);
  } finally {
    window._isDetectingFace = false;
  }
}
window.simulateScan = recognizeFace; // Hook the UI button to the real function
window.recognizeFace = recognizeFace;

/**
 * Open the device camera, pipe it to #scanner-video, and refresh the
 * student list from Firestore for use by simulateScan().
 */
async function startScanCamera() {
  if (scanActive) return; // Already running
  if (typeof showToast === 'function') showToast('Starting camera...', 'info');

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera API is blocked by the browser. (Requires localhost or HTTPS)');
    }

    // Request camera access
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });

    scanStream = stream;
    scanActive = true;

    // Pipe stream to video element
    const video = _g('scanner-video');
    if (video) {
      video.srcObject = stream;
      video.classList.remove('hidden');
      video.style.display = '';
      await video.play().catch(() => {});
    }

    // Show overlay, hide placeholder
    _vis('scanner-placeholder', false);
    _vis('scanner-overlay',     true);

    // Toggle buttons
    const btnStart = _g('btn-start-camera');
    const btnStop  = _g('btn-stop-camera');
    const btnScan  = _g('btn-simulate-scan');
    if (btnStart) { btnStart.disabled = true; btnStart.style.opacity = '0.5'; }
    if (btnStop)  { btnStop.disabled  = false; btnStop.style.opacity  = '1';  }
    if (btnScan)  { btnScan.disabled  = false; btnScan.style.opacity  = '1';  }

    _setScannerStatus('SCANNING…', 'scanning');
    _setScannerConfidence(null);

    // Pre-load students for simulation
    try {
      const adminUid = window.currentUser ? window.currentUser.uid : null;
      _scanStudents = await dbGetStudents(adminUid);
      console.log(`[face-engine] Loaded ${_scanStudents.length} students for simulation.`);
    } catch (e) {
      console.warn('[face-engine] Could not load students:', e);
      _scanStudents = [];
    }

    // Pre-populate _markedToday so we skip already-marked students
    _markedToday = new Set();
    const _today = todayStr();
    for (const s of _scanStudents) {
      try {
        if (await dbCheckAttendanceToday(s.id, _today)) {
          _markedToday.add(s.id);
        }
      } catch (e) { /* ignore */ }
    }
    console.log(`[face-engine] ${_markedToday.size} students already marked today, will skip them.`);

    await buildFaceMatcher(_scanStudents);

    console.log('%c[face-engine] Camera started ✓', 'color:#22c55e;font-weight:bold;');
    
    // Start automatic face scanning loop
    startAutoScanLoop();

  } catch (err) {
    console.error('[face-engine] getUserMedia error:', err);
    
    // Fallback to Simulation Mode!
    scanActive = true;

    // Show overlay, keep placeholder visible for simulated backdrop
    const ph = _g('scanner-placeholder');
    if (ph) {
      const phSpan = ph.querySelector('span');
      if (phSpan) phSpan.textContent = 'Simulated Camera Active (No Hardware Device)';
      ph.style.display = 'flex';
      ph.classList.remove('hidden');
    }
    _vis('scanner-video', false);
    _vis('scanner-overlay', true);

    // Toggle buttons
    const btnStart = _g('btn-start-camera');
    const btnStop  = _g('btn-stop-camera');
    const btnScan  = _g('btn-simulate-scan');
    if (btnStart) { btnStart.disabled = true; btnStart.style.opacity = '0.5'; }
    if (btnStop)  { btnStop.disabled  = false; btnStop.style.opacity  = '1';  }
    if (btnScan)  { btnScan.disabled  = false; btnScan.style.opacity  = '1';  }

    _setScannerStatus('SCANNING (SIMULATION MODE)…', 'scanning');
    _setScannerConfidence(null);

    // Pre-load students for simulation
    try {
      const adminUid = window.currentUser ? window.currentUser.uid : null;
      _scanStudents = await dbGetStudents(adminUid);
      console.log(`[face-engine] Loaded ${_scanStudents.length} students for simulation.`);
    } catch (e) {
      _scanStudents = [];
    }

    // Pre-populate _markedToday so we skip already-marked students
    _markedToday = new Set();
    const _todaySim = todayStr();
    for (const s of _scanStudents) {
      try {
        if (await dbCheckAttendanceToday(s.id, _todaySim)) {
          _markedToday.add(s.id);
        }
      } catch (e) { /* ignore */ }
    }
    console.log(`[face-engine] ${_markedToday.size} students already marked today (sim), will skip them.`);

    let message = 'Camera access denied or unavailable. Simulation Mode activated.';
    if (err.name === 'NotAllowedError')  message = 'Camera permission denied. Simulation Mode activated.';
    if (err.name === 'NotFoundError')    message = 'No camera found. Simulation Mode activated.';
    if (err.name === 'NotReadableError') message = 'Camera is in use. Simulation Mode activated.';

    if (typeof showToast === 'function') showToast(message, 'warning');

    // Start automatic face scanning loop
    startAutoScanLoop();
  }
}

/* ─────────────────────────────────────────────
   PUBLIC — stopScanCamera()
───────────────────────────────────────────── */

/**
 * Stop all camera tracks, hide the video element, and reset the scanner UI.
 */
function stopScanCamera() {
  // Stop auto scan loop
  stopAutoScanLoop();

  // Stop all tracks
  if (scanStream) {
    scanStream.getTracks().forEach(track => track.stop());
    scanStream = null;
  }

  scanActive = false;
  _hideRecPopup();

  // Clear video element
  const video = _g('scanner-video');
  if (video) {
    video.srcObject = null;
    video.classList.add('hidden');
    video.style.display = 'none';
  }

  // Reset placeholder text
  const ph = _g('scanner-placeholder');
  if (ph) {
    const phSpan = ph.querySelector('span');
    if (phSpan) phSpan.textContent = 'Click to activate camera';
    ph.style.display = 'flex';
    ph.classList.remove('hidden');
  }

  // Hide overlay
  _vis('scanner-overlay',     false);

  // Toggle buttons
  const btnStart = _g('btn-start-camera');
  const btnStop  = _g('btn-stop-camera');
  const btnScan  = _g('btn-simulate-scan');
  if (btnStart) { btnStart.disabled = false; btnStart.style.opacity = '1';  }
  if (btnStop)  { btnStop.disabled  = true;  btnStop.style.opacity  = '0.5'; }
  if (btnScan)  { btnScan.disabled  = true;  btnScan.style.opacity  = '0.5'; }

  _setScannerStatus('CAMERA OFFLINE', 'offline');
  _setScannerConfidence(null);

  console.log('%c[face-engine] Camera stopped.', 'color:#f59e0b;font-weight:bold;');
}



/**
 * Handle a denied / duplicate scan result.
 * @param {{ name:string, roll:string }} student
 * @param {number}  confidence
 * @param {string}  time
 * @param {'Denied'|'Duplicate'} reason
 */
function _handleDenied(student, confidence, time, reason) {
  const label = reason === 'Duplicate'
    ? `DUPLICATE: ${(student.name || '').toUpperCase()}`
    : 'SCAN DENIED';

  _setScannerStatus(label, 'denied');
  _flashCamera('flash-error');
  _showRecPopup(student, confidence, reason === 'Duplicate' ? 'Duplicate' : 'Denied');
  _addLogEntry(student, time, reason === 'Duplicate' ? 'Duplicate' : 'Denied');

  const toastMsg = reason === 'Duplicate'
    ? `${student.name} already marked present today.`
    : `Scan denied — face not recognized with sufficient confidence.`;

  if (typeof showToast === 'function') showToast(toastMsg, 'warning');

  console.log(`[face-engine] ✗ ${reason} — ${student.name} (${student.roll})`);
}

/* ─────────────────────────────────────────────
   PUBLIC — clearScanLog()
───────────────────────────────────────────── */

/**
 * Clear all entries from the scan log (#scanner-log-entries).
 */
function clearScanLog() {
  const container = _g('scanner-log-entries');
  if (!container) return;
  container.innerHTML = '';
  console.log('[face-engine] Scan log cleared.');
}

/* ─────────────────────────────────────────────
   UTILITY
───────────────────────────────────────────── */

/**
 * Promise-based sleep.
 * @param {number} ms
 * @returns {Promise<void>}
 */
function _sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/* ─────────────────────────────────────────────
   EXPORT TO WINDOW
───────────────────────────────────────────── */

window.startScanCamera  = startScanCamera;
window.stopScanCamera   = stopScanCamera;
window.simulateScan     = simulateScan;
window.clearScanLog     = clearScanLog;
window.startAutoScanLoop = startAutoScanLoop;
window.stopAutoScanLoop  = stopAutoScanLoop;

// Also expose helpers in case other modules need them
window.todayStr         = todayStr;
window.nowStr           = nowStr;
window.initials         = initials;

console.log('%c[GCUF] face-engine.js loaded ✓', 'color:#818cf8;font-weight:bold;');
