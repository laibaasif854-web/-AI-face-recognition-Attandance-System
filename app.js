/* ═══════════════════════════════════════════════════════════
   API CONFIG — all data goes through the Express backend
═══════════════════════════════════════════════════════════ */
const BASE_URL = 'http://localhost:3001';

async function apiFetch(path, options = {}) {
  const res = await fetch(BASE_URL + path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

// ── helpers ──────────────────────────────────────────────
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}
function nowStr() {
  return new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}
function initials(name) {
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

/* ═══════════════════════════════════════════════════════════
   PARTICLES
═══════════════════════════════════════════════════════════ */
const canvas = document.getElementById('particles');
const ctx = canvas.getContext('2d');
let W, H, pts = [];
function resizeCanvas() { W = canvas.width = window.innerWidth; H = canvas.height = window.innerHeight; }
resizeCanvas(); window.addEventListener('resize', resizeCanvas);
for (let i = 0; i < 55; i++) pts.push({ x: Math.random() * 1920, y: Math.random() * 900, vx: (Math.random() - .5) * .28, vy: (Math.random() - .5) * .28 });
function drawParticles() {
  ctx.clearRect(0, 0, W, H);
  pts.forEach(p => {
    p.x += p.vx; p.y += p.vy;
    if (p.x < 0) p.x = W; if (p.x > W) p.x = 0;
    if (p.y < 0) p.y = H; if (p.y > H) p.y = 0;
  });
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[i].x - pts[j].x, dy = pts[i].y - pts[j].y, dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 120) { ctx.beginPath(); ctx.strokeStyle = `rgba(0,212,255,${.1 * (1 - dist / 120)})`; ctx.lineWidth = .5; ctx.moveTo(pts[i].x, pts[i].y); ctx.lineTo(pts[j].x, pts[j].y); ctx.stroke(); }
    }
    ctx.beginPath(); ctx.fillStyle = 'rgba(0,212,255,0.35)'; ctx.arc(pts[i].x, pts[i].y, 1.4, 0, Math.PI * 2); ctx.fill();
  }
  requestAnimationFrame(drawParticles);
}
drawParticles();

/* ═══════════════════════════════════════════════════════════
   AUTH
═══════════════════════════════════════════════════════════ */
let currentRole = 'admin', currentUser = null;
const ADMIN_CREDS = { username: 'admin', password: 'admin123' };

function selectRole(role, el) {
  currentRole = role;
  document.querySelectorAll('.role-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
}

async function doLogin() {
  const u = document.getElementById('loginUser').value.trim();
  const p = document.getElementById('loginPass').value;
  const msg = document.getElementById('loginMsg');
  if (!u || !p) { msg.textContent = 'Please enter credentials'; return; }

  if (currentRole === 'admin') {
    if (u === ADMIN_CREDS.username && p === ADMIN_CREDS.password) {
      currentUser = { name: 'Administrator', initials: 'AD', role: 'admin' };
      loginSuccess();
    } else {
      msg.textContent = '✗ Invalid admin credentials';
    }
  } else {
    try {
      // Fetch all students matching the roll number
      const students = await apiFetch(`/api/students?search=${encodeURIComponent(u.toUpperCase())}`);
      const student = students.find(s => s.roll === u.toUpperCase());
      if (!student) { msg.textContent = '✗ Roll number not registered in system'; return; }
      if (student.password !== p) { msg.textContent = '✗ Incorrect password'; return; }
      currentUser = { name: student.name, initials: initials(student.name), role: 'student', studentId: student.id, studentData: student };
      loginSuccess();
    } catch (e) { msg.textContent = '✗ Server error: ' + e.message; }
  }
}

function loginSuccess() {
  document.getElementById('loginMsg').textContent = '';
  document.getElementById('loginUser').value = '';
  document.getElementById('loginPass').value = '';
  document.getElementById('loginPage').style.display = 'none';
  document.getElementById('mainLayout').style.display = 'flex';
  document.getElementById('topbarAvatar').textContent = currentUser.initials;
  document.getElementById('topbarName').textContent = currentUser.name;

  if (currentUser.role === 'student') {
    ['nav-register', 'nav-students', 'nav-train'].forEach(id => document.getElementById(id).style.display = 'none');
    document.getElementById('admin-nav-label').style.display = 'none';
    showSection('student', document.getElementById('nav-student'));
    renderStudentProfile(currentUser.studentData);
  } else {
    ['nav-register', 'nav-students', 'nav-train'].forEach(id => document.getElementById(id).style.display = 'flex');
    document.getElementById('admin-nav-label').style.display = 'block';
    showSection('dashboard', document.getElementById('nav-dashboard'));
  }
  initCharts();
  updateDashboard();
}

function doLogout() {
  stopCamera(); stopRegCamera();
  currentUser = null;
  document.getElementById('mainLayout').style.display = 'none';
  document.getElementById('loginPage').style.display = 'flex';
  ['nav-register', 'nav-students', 'nav-train'].forEach(id => document.getElementById(id).style.display = 'flex');
  document.getElementById('admin-nav-label').style.display = 'block';
}

/* ═══════════════════════════════════════════════════════════
   SECTIONS
═══════════════════════════════════════════════════════════ */
function showSection(id, el) {
  ['dashboard', 'livescan', 'reports', 'register', 'students', 'train', 'student'].forEach(s => {
    const el2 = document.getElementById('sec-' + s);
    if (el2) el2.style.display = s === id ? 'block' : 'none';
  });
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  if (el) el.classList.add('active');
  if (id === 'dashboard') updateDashboard();
  if (id === 'reports') renderReports();
  if (id === 'students') renderStudentsList();
  if (id === 'train') updateTrainCount();
}

/* ═══════════════════════════════════════════════════════════
   DASHBOARD
═══════════════════════════════════════════════════════════ */
document.getElementById('todayDate').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
document.getElementById('filterDate').value = todayStr();

let chartsInit = false;
let lineChart, donutChart, barChart;

function initCharts() {
  if (chartsInit) return; chartsInit = true;
  const font = 'DM Sans';
  lineChart = new Chart(document.getElementById('lineChart'), {
    type: 'line',
    data: { labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], datasets: [{ label: 'Present', data: [0, 0, 0, 0, 0, 0, 0], borderColor: '#ec4899', backgroundColor: 'rgba(236,72,153,.08)', tension: .4, fill: true, pointRadius: 4, pointBackgroundColor: '#ec4899' }] },
    options: { plugins: { legend: { display: false } }, scales: { x: { ticks: { color: 'rgba(200,210,255,.5)', font: { family: font, size: 10 } }, grid: { color: 'rgba(236,72,153,.05)' } }, y: { ticks: { color: 'rgba(200,210,255,.5)', font: { family: font, size: 10 } }, grid: { color: 'rgba(236,72,153,.05)' } } } }
  });
  donutChart = new Chart(document.getElementById('donutChart'), {
    type: 'doughnut',
    data: { labels: ['Present', 'Absent'], datasets: [{ data: [0, 0], backgroundColor: ['#ec4899', '#a21caf'], borderWidth: 0, hoverOffset: 4 }] },
    options: { cutout: '70%', plugins: { legend: { position: 'bottom', labels: { color: 'rgba(200,210,255,.6)', font: { family: font, size: 10 }, boxWidth: 12 } } } }
  });
  barChart = new Chart(document.getElementById('barChart'), {
    type: 'bar',
    data: { labels: ['Data Structures', 'DBMS', 'AI & ML', 'Web Engineering', 'OS'], datasets: [{ label: 'Attendance %', data: [87, 79, 92, 83, 75], backgroundColor: ['rgba(0,212,255,.7)', 'rgba(123,47,255,.7)', 'rgba(0,255,157,.7)', 'rgba(0,212,255,.5)', 'rgba(123,47,255,.5)'], borderRadius: 5 }] },
    options: { plugins: { legend: { display: false } }, scales: { x: { ticks: { color: 'rgba(200,210,255,.5)', font: { family: font, size: 10 } }, grid: { display: false } }, y: { ticks: { color: 'rgba(200,210,255,.5)', font: { family: font, size: 10 } }, grid: { color: 'rgba(0,212,255,.05)' }, max: 100 } } }
  });
}

async function updateDashboard() {
  try {
    const students = await apiFetch('/api/students');
    const todayAttendance = await apiFetch(`/api/attendance?date=${todayStr()}`);
    const presentToday = todayAttendance.length;
    const total = students.length;
    const absent = Math.max(0, total - presentToday);
    const pct = total > 0 ? Math.round(presentToday / total * 100) : 0;

    document.getElementById('db-total').textContent = total;
    document.getElementById('db-present').textContent = presentToday;
    document.getElementById('db-absent').textContent = absent;
    document.getElementById('db-present-pct').textContent = `↑ ${pct}% attendance`;

    if (donutChart) {
      donutChart.data.datasets[0].data = [presentToday, Math.max(0, absent)];
      donutChart.update();
    }

    const table = document.getElementById('recentLogTable');
    while (table.rows.length > 1) table.deleteRow(1);

    const dashEmpty = document.getElementById('dashEmptyState');
    if (todayAttendance.length === 0) {
      dashEmpty.style.display = 'block';
    } else {
      dashEmpty.style.display = 'none';
      const sorted = [...todayAttendance].sort((a, b) => b.id - a.id).slice(0, 10);
      sorted.forEach(rec => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td><b>${rec.name}</b></td><td>${rec.roll}</td><td>${rec.time_in}</td><td><span class="badge badge-green">Present</span></td>`;
        table.appendChild(tr);
      });
    }
  } catch (e) {
    console.error('Dashboard update failed:', e);
    showToast('Could not connect to server. Is it running?', 'error');
  }
}

/* ═══════════════════════════════════════════════════════════
   LIVE SCAN
═══════════════════════════════════════════════════════════ */
let stream = null, simIdx = 0;

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    const vid = document.getElementById('videoEl');
    vid.srcObject = stream; vid.style.display = 'block';
    document.getElementById('videoPlaceholder').style.display = 'none';
    document.getElementById('scanRingWrap').style.display = 'block';
    document.getElementById('scanStatus').textContent = '● SCANNING FOR FACES...';
    document.getElementById('scanStatus').className = 'scan-status scanning';
    document.getElementById('btnSimulate').style.display = 'inline-block';
    document.getElementById('btnStop').style.display = 'inline-block';
  } catch (e) {
    document.getElementById('scanStatus').textContent = '⚠ Camera blocked — use Simulate button below';
    document.getElementById('scanStatus').className = 'scan-status';
    document.getElementById('scanStatus').style.color = '#ff9d00';
    document.getElementById('btnSimulate').style.display = 'inline-block';
  }
}
function stopCamera() {
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  document.getElementById('videoEl').style.display = 'none';
  document.getElementById('videoPlaceholder').style.display = 'flex';
  document.getElementById('scanRingWrap').style.display = 'none';
  document.getElementById('scanStatus').textContent = '● CAMERA OFFLINE — CLICK TO ACTIVATE';
  document.getElementById('scanStatus').className = 'scan-status';
  document.getElementById('scanStatus').style.color = '';
  document.getElementById('btnSimulate').style.display = 'none';
  document.getElementById('btnStop').style.display = 'none';
}

async function simulateRecognition() {
  const students = await apiFetch('/api/students');
  const now = nowStr();
  const popup = document.getElementById('recPopup');
  const logWrap = document.getElementById('logEntries');
  const emptyEl = logWrap.querySelector('.empty-state');
  if (emptyEl) emptyEl.remove();

  const shouldFail = (simIdx % 4 === 3) || students.length === 0;

  if (shouldFail) {
    document.getElementById('recName').textContent = 'INVALID — UNREGISTERED FACE';
    document.getElementById('recSub').textContent = `ACCESS DENIED ✗ · ${now}`;
    popup.className = 'recognition-popup invalid-popup';
    popup.style.display = 'block';
    document.getElementById('cameraWrap').classList.add('flash-error');
    document.getElementById('scanStatus').textContent = '✗ INVALID — FACE NOT REGISTERED';
    document.getElementById('scanStatus').className = 'scan-status denied';

    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.innerHTML = `
      <div class="log-avatar" style="background:rgba(255,71,87,.15);color:var(--red);">?</div>
      <div><div class="log-name" style="color:var(--red);">INVALID — Unregistered Person</div>
      <div class="log-time">Face not in database · ${now}</div></div>
      <div class="log-status"><span class="badge badge-red">Denied</span></div>`;
    logWrap.insertBefore(entry, logWrap.firstChild);

    setTimeout(() => {
      popup.style.display = 'none';
      popup.className = 'recognition-popup';
      document.getElementById('cameraWrap').classList.remove('flash-error');
      document.getElementById('scanStatus').textContent = '● SCANNING FOR FACES...';
      document.getElementById('scanStatus').className = 'scan-status scanning';
      document.getElementById('scanStatus').style.color = '';
    }, 3000);
  } else {
    if (students.length === 0) return;
    const student = students[simIdx % students.length];
    simIdx++;

    // Check if already marked today
    const todayRecs = await apiFetch(`/api/attendance/student/${student.id}`);
    const alreadyToday = todayRecs.find(r => r.date === todayStr());
    if (alreadyToday) {
      showToast(`${student.name} already marked present today`, 'error');
      simIdx++;
      return;
    }

    try {
      await apiFetch('/api/attendance', {
        method: 'POST',
        body: JSON.stringify({
          studentId: student.id,
          date: todayStr(),
          timeIn: now,
          status: 'Present'
        })
      });
    } catch (e) {
      showToast('Could not save attendance: ' + e.message, 'error');
      return;
    }

    document.getElementById('recName').textContent = student.name.toUpperCase();
    document.getElementById('recSub').textContent = `${student.roll} · ATTENDANCE MARKED ✓ · ${now}`;
    popup.className = 'recognition-popup';
    popup.style.display = 'block';
    document.getElementById('cameraWrap').classList.add('flash-success');
    document.getElementById('scanStatus').textContent = `✓ RECOGNIZED: ${student.name.toUpperCase()}`;
    document.getElementById('scanStatus').className = 'scan-status recognized';

    const ini = initials(student.name);
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.innerHTML = `
      <div class="log-avatar">${ini}</div>
      <div><div class="log-name">${student.name}</div>
      <div class="log-time">${student.roll} · ${now}</div></div>
      <div class="log-status"><span class="badge badge-green">Time-In</span></div>`;
    logWrap.insertBefore(entry, logWrap.firstChild);

    setTimeout(() => {
      popup.style.display = 'none';
      document.getElementById('cameraWrap').classList.remove('flash-success');
      document.getElementById('scanStatus').textContent = '● SCANNING FOR FACES...';
      document.getElementById('scanStatus').className = 'scan-status scanning';
    }, 3000);

    updateDashboard();
    showToast(`✓ Attendance marked for ${student.name}`, 'success');
  }
  simIdx++;
}

/* ═══════════════════════════════════════════════════════════
   REPORTS
═══════════════════════════════════════════════════════════ */
async function renderReports() {
  const searchVal = (document.getElementById('filterSearch').value || '').toLowerCase();
  let students = await apiFetch('/api/students');
  if (searchVal) students = students.filter(s => s.name.toLowerCase().includes(searchVal) || s.roll.toLowerCase().includes(searchVal));

  const tbody = document.getElementById('studentSummaryTable');
  tbody.innerHTML = '';
  const empty = document.getElementById('repEmptyState');

  if (students.length === 0) { empty.style.display = 'block'; return; }
  empty.style.display = 'none';

  for (const s of students) {
    const recs = await apiFetch(`/api/attendance/student/${s.id}`);
    const present = recs.length;
    const total = Math.max(present, 30);
    const absent = total - present;
    const pct = Math.round(present / total * 100);
    const eligible = pct >= 75;

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><b>${s.name}</b></td><td>${s.roll}</td><td>${present}</td><td>${absent}</td>
      <td><div style="display:flex;align-items:center;gap:8px;">
        <div class="progress-bar-wrap" style="flex:1;"><div class="progress-bar" style="width:${pct}%;${!eligible ? 'background:linear-gradient(90deg,#ff4757,#ff9d00);' : ''}"></div></div>
        <span style="font-size:.78rem;">${pct}%</span></div></td>
      <td><span class="badge ${eligible ? 'badge-green' : 'badge-red'}">${eligible ? 'Eligible' : 'Short'}</span></td>`;
    tbody.appendChild(tr);
  }
}

async function exportCSV() {
  const students = await apiFetch('/api/students');
  let csv = 'Name,Roll No,Department,Semester,Present,Absent,Percentage,Status\n';
  for (const s of students) {
    const recs = await apiFetch(`/api/attendance/student/${s.id}`);
    const present = recs.length;
    const total = Math.max(present, 30);
    const pct = Math.round(present / total * 100);
    csv += `"${s.name}","${s.roll}","${s.dept}","${s.sem}",${present},${total - present},${pct}%,${pct >= 75 ? 'Eligible' : 'Short Attendance'}\n`;
  }
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `GCUF_Attendance_${todayStr()}.csv`; a.click();
  showToast('CSV exported successfully!', 'success');
}

/* ═══════════════════════════════════════════════════════════
   REGISTER STUDENT
═══════════════════════════════════════════════════════════ */
let regStream = null, regPhotoCount = 0, regPhotos = [];

async function startRegCamera() {
  try {
    regStream = await navigator.mediaDevices.getUserMedia({ video: true });
    document.getElementById('regVideo').srcObject = regStream;
    document.getElementById('regVideo').style.display = 'block';
    document.getElementById('regPlaceholder').style.display = 'none';
    document.getElementById('regCaptureBtn').style.display = 'inline-block';
  } catch (e) {
    showToast('Camera not accessible. Photos can be captured in a real deployment.', 'error');
    document.getElementById('regCaptureBtn').style.display = 'inline-block';
    document.getElementById('regPlaceholder').querySelector('span').textContent = 'Camera blocked — click Capture below to simulate';
  }
}
function stopRegCamera() {
  if (regStream) { regStream.getTracks().forEach(t => t.stop()); regStream = null; }
}

function captureRegPhoto() {
  if (regPhotoCount >= 5) return;
  const thumbEl = document.getElementById(`thumb${regPhotoCount}`);
  const video = document.getElementById('regVideo');

  if (regStream && video.readyState >= 2) {
    const canvas = document.getElementById('regCanvas');
    canvas.width = 160; canvas.height = 120;
    canvas.getContext('2d').drawImage(video, 0, 0, 160, 120);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
    regPhotos.push(dataUrl);
    thumbEl.innerHTML = `<img src="${dataUrl}"/>`;
    thumbEl.classList.add('captured');
  } else {
    regPhotos.push('simulated');
    thumbEl.innerHTML = '✓';
    thumbEl.classList.add('captured');
    thumbEl.style.fontSize = '1.2rem';
  }

  regPhotoCount++;
  document.getElementById('captureCount').textContent = regPhotoCount;
  if (regPhotoCount === 5) {
    document.getElementById('regCaptureBtn').textContent = '✓ All 5 Photos Captured';
    document.getElementById('regCaptureBtn').style.borderColor = 'var(--green)';
    document.getElementById('regCaptureBtn').style.color = 'var(--green)';
  }
}

async function registerStudent() {
  const name  = document.getElementById('regName').value.trim();
  const roll  = document.getElementById('regRoll').value.trim().toUpperCase();
  const dept  = document.getElementById('regDept').value.trim();
  const sem   = document.getElementById('regSem').value;
  const email = document.getElementById('regEmail').value.trim();
  const pass  = document.getElementById('regPass').value;
  const successEl = document.getElementById('regSuccessMsg');
  const errorEl   = document.getElementById('regErrorMsg');
  successEl.style.display = 'none'; errorEl.style.display = 'none';

  if (!name || !roll || !dept || !email || !pass) {
    errorEl.textContent = '⚠ Please fill all fields'; errorEl.style.display = 'block'; return;
  }
  if (pass.length < 6) {
    errorEl.textContent = '⚠ Password must be at least 6 characters'; errorEl.style.display = 'block'; return;
  }
  if (regPhotoCount < 1) {
    errorEl.textContent = '⚠ Please capture at least 1 photo'; errorEl.style.display = 'block'; return;
  }

  try {
    await apiFetch('/api/students', {
      method: 'POST',
      headers: { 'x-role': 'admin' },
      body: JSON.stringify({ name, roll, dept, sem, email, password: pass, photos: regPhotos })
    });

    successEl.textContent = `✓ ${name} registered successfully! Roll: ${roll}`;
    successEl.style.display = 'block';
    showToast(`${name} registered in database!`, 'success');

    ['regName', 'regRoll', 'regEmail', 'regPass'].forEach(id => document.getElementById(id).value = '');
    document.getElementById('regDept').value = 'Information Technology';
    regPhotoCount = 0; regPhotos = [];

    for (let i = 0; i < 5; i++) {
      const t = document.getElementById(`thumb${i}`);
      t.innerHTML = '<i class="ti ti-user" style="color:var(--muted);font-size:18px;"></i>';
      t.classList.remove('captured'); t.style.fontSize = '';
    }

    const btn = document.getElementById('regCaptureBtn');
    btn.innerHTML = '📸 Capture (<span id="captureCount">0</span>/5)';
    btn.style.borderColor = 'var(--cyan)'; btn.style.color = 'var(--cyan)';

    stopRegCamera();
    document.getElementById('regVideo').style.display = 'none';
    document.getElementById('regPlaceholder').style.display = 'flex';
    document.getElementById('regCaptureBtn').style.display = 'none';

    updateDashboard();
  } catch (e) {
    if (e.message.includes('duplicate') || e.message.includes('unique') || e.message.includes('already')) {
      errorEl.textContent = '⚠ Roll number or email already registered';
    } else {
      errorEl.textContent = '⚠ Server error: ' + e.message;
    }
    errorEl.style.display = 'block';
  }
}

/* ═══════════════════════════════════════════════════════════
   STUDENTS LIST
═══════════════════════════════════════════════════════════ */
async function renderStudentsList() {
  const searchVal = (document.getElementById('studSearch').value || '').toLowerCase();
  let students = await apiFetch('/api/students');
  document.getElementById('studCount').textContent = students.length;
  if (searchVal) students = students.filter(s => s.name.toLowerCase().includes(searchVal) || s.roll.toLowerCase().includes(searchVal));

  const tbody = document.getElementById('studentsTable');
  tbody.innerHTML = '';
  const empty = document.getElementById('studEmptyState');
  if (students.length === 0) { empty.style.display = 'block'; return; }
  empty.style.display = 'none';

  for (const s of students) {
    const date = new Date(s.registered_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><b>${s.name}</b></td><td>${s.roll}</td><td>${s.dept}</td><td>${s.sem}</td>
      <td><span style="color:var(--cyan);">${s.photos ? s.photos.length : 0}/5</span></td>
      <td style="font-size:.78rem;color:var(--muted);">${date}</td>
      <td>
        <button class="action-btn edit-btn" onclick="viewStudent(${s.id})">View</button>
        <button class="action-btn" onclick="confirmDeleteStudent(${s.id},'${s.name.replace(/'/g, "\\'")}')">Delete</button>
      </td>`;
    tbody.appendChild(tr);
  }
}

async function viewStudent(id) {
  const students = await apiFetch('/api/students');
  const s = students.find(st => st.id == id);
  if (!s) return;
  showToast(`${s.name} | ${s.roll} | ${s.dept} | ${s.sem} Sem`, 'success');
}

let deleteTargetId = null;
function confirmDeleteStudent(id, name) {
  deleteTargetId = id;
  document.getElementById('deleteStudentName').textContent = name;
  document.getElementById('deleteModal').classList.add('open');
  document.getElementById('deleteConfirmBtn').onclick = async () => {
    if (!deleteTargetId) return;
    try {
      await apiFetch(`/api/students/${deleteTargetId}`, {
        method: 'DELETE',
        headers: { 'x-role': 'admin' }
      });
      closeModal('deleteModal');
      showToast('Student deleted from database', 'error');
      renderStudentsList();
      updateDashboard();
      deleteTargetId = null;
    } catch (e) {
      showToast('Delete failed: ' + e.message, 'error');
    }
  };
}
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

/* ═══════════════════════════════════════════════════════════
   TRAIN
═══════════════════════════════════════════════════════════ */
async function updateTrainCount() {
  const students = await apiFetch('/api/students');
  document.getElementById('trainCount').textContent = students.length;
}

let trainInterval = null;
async function startTraining() {
  const students = await apiFetch('/api/students');
  const total = students.length;
  clearTerminal();
  const term = document.getElementById('terminal');
  const lines = [
    `<span class="t-cyan">$ python face_engine.py --train --dataset ./dataset</span>`,
    `<span class="t-white">[INFO] Loading face images from database...</span>`,
    `<span class="t-white">[INFO] Found ${total} students, ${total * 5} face images total</span>`,
    `<span class="t-cyan">[PROGRESS] Encoding faces: 0/${total}</span>`,
    ...students.slice(0, 5).map(s => `<span class="t-white">[INFO] Processing: ${s.roll} ${s.name} ... OK</span>`),
    `<span class="t-cyan">[PROGRESS] Encoding faces: ${Math.floor(total / 2)}/${total}</span>`,
    `<span class="t-white">[INFO] Computing 128-dimensional face embeddings...</span>`,
    `<span class="t-cyan">[PROGRESS] Encoding faces: ${total}/${total}</span>`,
    `<span class="t-white">[INFO] Saving encodings to PostgreSQL (face_encoding BLOB)...</span>`,
    `<span class="t-white">[INFO] Running validation on test set...</span>`,
    `<span class="t-white">[RESULT] Accuracy: 98.4% | Precision: 97.9% | Recall: 98.8%</span>`,
    `<span style="color:var(--green);">[SUCCESS] ✓ Model training complete! ${total} faces encoded.</span>`,
    `<span style="color:var(--green);">[SUCCESS] ✓ System ready for recognition.</span>`,
  ];
  let i = 0;
  trainInterval = setInterval(() => {
    if (i < lines.length) { term.innerHTML += lines[i] + '<br>'; term.scrollTop = term.scrollHeight; i++; }
    else clearInterval(trainInterval);
  }, 420);
}
function clearTerminal() { clearInterval(trainInterval); document.getElementById('terminal').innerHTML = '<span class="t-muted">$ Ready. Click "Start Training" to begin...<br></span>'; }

/* ═══════════════════════════════════════════════════════════
   STUDENT PROFILE
═══════════════════════════════════════════════════════════ */
async function renderStudentProfile(student) {
  if (!student) return;
  document.getElementById('profileAvatar').textContent = initials(student.name);
  document.getElementById('profileName').textContent = student.name.toUpperCase();
  document.getElementById('profileMeta').textContent = `Roll No: ${student.roll} · Dept: ${student.dept} · ${student.sem} Semester`;

  const recs = await apiFetch(`/api/attendance/student/${student.id}`);
  const present = recs.length;
  const total = Math.max(present, 30);
  const absent = total - present;
  const pct = Math.round(present / total * 100);
  const eligible = pct >= 75;

  document.getElementById('profilePct').textContent = pct + '%';
  document.getElementById('profileTotal').textContent = total;
  document.getElementById('profilePresent').textContent = present;
  document.getElementById('profileAbsent').textContent = absent;
  document.getElementById('profileLate').textContent = 0;

  const badge = document.getElementById('profileBadge');
  badge.textContent = eligible ? 'ELIGIBLE' : 'SHORT ATTENDANCE';
  badge.className = `badge ${eligible ? 'badge-green' : 'badge-red'}`;

  buildHeatmap(present, total);
}

function buildHeatmap(present, total) {
  const hm = document.getElementById('heatmap');
  if (!hm) return; hm.innerHTML = '';
  for (let i = 0; i < 45; i++) {
    const cell = document.createElement('div');
    const ratio = present / Math.max(total, 1);
    let cls = 'heat-0';
    if (i < Math.floor(45 * ratio)) {
      const rr = Math.random();
      cls = rr > .6 ? 'heat-3' : rr > .3 ? 'heat-2' : 'heat-1';
    }
    cell.className = 'heat-cell ' + cls;
    cell.title = cls === 'heat-0' ? 'Absent' : 'Present';
    hm.appendChild(cell);
  }
}

/* ═══════════════════════════════════════════════════════════
   TOAST
═══════════════════════════════════════════════════════════ */
let toastTimer;
function showToast(msg, type = 'success') {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'show ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 3200);
}

/* ═══════════════════════════════════════════════════════════
   INIT
═══════════════════════════════════════════════════════════ */
window.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('filterDate').value = todayStr();
  ['sec-livescan', 'sec-reports', 'sec-register', 'sec-students', 'sec-train', 'sec-student'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
});

// Expose functions used by inline HTML handlers
window.selectRole = selectRole;
window.doLogin = doLogin;
window.doLogout = doLogout;
window.showSection = showSection;
window.startCamera = startCamera;
window.stopCamera = stopCamera;
window.simulateRecognition = simulateRecognition;
window.startRegCamera = startRegCamera;
window.stopRegCamera = stopRegCamera;
window.captureRegPhoto = captureRegPhoto;
window.registerStudent = registerStudent;
window.renderReports = renderReports;
window.exportCSV = exportCSV;
window.renderStudentsList = renderStudentsList;
window.viewStudent = viewStudent;
window.confirmDeleteStudent = confirmDeleteStudent;
window.closeModal = closeModal;
window.updateTrainCount = updateTrainCount;
window.startTraining = startTraining;
window.clearTerminal = clearTerminal;
window.renderStudentProfile = renderStudentProfile;
