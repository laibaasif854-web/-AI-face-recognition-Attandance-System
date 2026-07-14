/**
 * app-student.js — Student Portal Logic
 * GCUF AI Attendance System
 * Depends on: firebase-config.js, db.js, notifications.js
 */

/* ═══════════════════════════════════════════
   GLOBALS
═══════════════════════════════════════════ */
let studentData         = null;
let studentAttendance   = [];
let studentListeners    = [];
let studentCalendarDate = new Date();
let studentCharts       = {};

/* ═══════════════════════════════════════════
   INIT
═══════════════════════════════════════════ */
async function initStudentPortal() {
  studentData = window.currentUser?.studentData;
  if (!studentData) return;

  showStudentSection('home');
  initStudentNotifications();
  await loadStudentData();
}

async function loadStudentData() {
  if (!studentData?.id) return;
  try {
    studentAttendance = await dbGetStudentAttendance(studentData.id);
    renderStudentProfile();
    renderStudentStats();
    renderCalendar();
    renderAttendanceHistory();
    renderMonthlyChart();
  } catch (e) {
    showToast('Could not load attendance data', 'error');
  }
}

function initStudentNotifications() {
  // Listen for notifications targeting this student
  studentListeners.push(
    dbListenNotifications(notifs => {
      const mine = notifs.filter(n =>
        n.targetRole === 'student' || n.targetRole === 'all' ||
        n.studentId === studentData?.id
      );
      renderStudentNotifications(mine);
    })
  );
}

function stopStudentListeners() {
  studentListeners.forEach(u => u());
  studentListeners = [];
  Object.values(studentCharts).forEach(c => { if (c) c.destroy(); });
  studentCharts = {};
}

/* ═══════════════════════════════════════════
   NAVIGATION
═══════════════════════════════════════════ */
function showStudentSection(sectionId) {
  const sections = ['home', 'history', 'calendar', 'notifications', 'profile'];
  sections.forEach(s => {
    const el = document.getElementById('sec-student-' + s);
    if (el) el.style.display = s === sectionId ? 'block' : 'none';
  });
  document.querySelectorAll('.nav-item-student[data-section]').forEach(nav => {
    nav.classList.toggle('active', nav.dataset.section === sectionId);
  });
  if (sectionId === 'history')  renderAttendanceHistory();
  if (sectionId === 'calendar') renderCalendar();
}
window.showStudentSection = showStudentSection;

/* ═══════════════════════════════════════════
   PROFILE
═══════════════════════════════════════════ */
function renderStudentProfile() {
  const s = studentData;
  if (!s) return;

  setText('student-profile-name', s.name || '—');
  setText('student-profile-roll', s.roll || '—');
  setText('student-profile-dept', s.dept || '—');
  setText('student-profile-sem',  s.sem  || '—');
  setText('student-profile-class', s.class || '—');
  setText('student-profile-email', s.email || '—');

  const avatarEl = document.getElementById('student-profile-avatar');
  if (avatarEl) avatarEl.textContent = initials(s.name);

  // Topbar
  setText('topbar-student-name', s.name || 'Student');
  const topAvatar = document.getElementById('topbar-student-avatar');
  if (topAvatar) topAvatar.textContent = initials(s.name);

  // Photo in profile
  const photoEl = document.getElementById('student-profile-photo');
  if (photoEl && s.photoURLs?.length > 0) {
    photoEl.innerHTML = `<img src="${s.photoURLs[0]}" alt="Profile Photo" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
  }
}

function renderStudentStats() {
  const total   = Math.max(studentAttendance.length, 30);
  const present = studentAttendance.length;
  const absent  = Math.max(0, total - present);
  const pct     = Math.round(present / total * 100);
  const eligible = pct >= 75;

  setText('student-pct',     pct + '%');
  setText('student-present', present);
  setText('student-absent',  absent);
  setText('student-total',   total);

  // Large percentage display
  const pctLarge = document.getElementById('student-pct-large');
  if (pctLarge) {
    pctLarge.textContent = pct + '%';
    pctLarge.style.color = eligible ? 'var(--success)' : 'var(--error)';
  }

  // Badge
  const badge = document.getElementById('student-badge');
  if (badge) {
    badge.textContent = eligible ? 'ELIGIBLE' : 'SHORT ATTENDANCE';
    badge.className   = `badge ${eligible ? 'badge-green' : 'badge-red'}`;
  }

  // Last attendance
  const lastRec = studentAttendance[0];
  const lastEl  = document.getElementById('student-last-att');
  if (lastEl) {
    lastEl.textContent = lastRec
      ? `${lastRec.date} at ${lastRec.timeIn}`
      : 'No attendance recorded';
  }

  // Progress bar
  const bar = document.getElementById('student-att-bar');
  if (bar) {
    bar.style.width = pct + '%';
    bar.className   = `progress-bar ${pct < 75 ? 'low' : ''}`;
  }
}

/* ═══════════════════════════════════════════
   ATTENDANCE HISTORY TABLE
═══════════════════════════════════════════ */
let historyPage = 1;
const HISTORY_PER_PAGE = 15;

function renderAttendanceHistory() {
  const tbody = document.getElementById('student-history-tbody');
  const empty = document.getElementById('student-history-empty');
  if (!tbody) return;

  const searchVal = (document.getElementById('history-search')?.value || '').toLowerCase();
  let records = studentAttendance;
  if (searchVal) {
    records = records.filter(r =>
      r.date?.includes(searchVal) ||
      r.timeIn?.toLowerCase().includes(searchVal) ||
      r.status?.toLowerCase().includes(searchVal)
    );
  }

  if (records.length === 0) {
    tbody.innerHTML = '';
    if (empty) empty.style.display = 'flex';
    return;
  }
  if (empty) empty.style.display = 'none';

  const start = (historyPage - 1) * HISTORY_PER_PAGE;
  const page  = records.slice(start, start + HISTORY_PER_PAGE);
  const total = records.length;
  const totalPages = Math.ceil(total / HISTORY_PER_PAGE);

  tbody.innerHTML = '';
  page.forEach((r, i) => {
    const dateObj = new Date(r.date + 'T00:00:00');
    const dateStr = dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    const conf = r.confidence ? `${r.confidence}%` : '—';
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="text-muted fs-12">${start + i + 1}</td>
      <td>${dateStr}</td>
      <td>${r.timeIn || '—'}</td>
      <td><span class="badge badge-blue">${conf}</span></td>
      <td><span class="badge badge-green">Present</span></td>`;
    tbody.appendChild(tr);
  });

  // Pagination
  const paginationEl = document.getElementById('history-pagination');
  if (paginationEl) {
    paginationEl.innerHTML = `
      <button class="btn-icon" onclick="historyPageChange(-1)" ${historyPage <= 1 ? 'disabled' : ''}><i class="ti ti-chevron-left"></i></button>
      <span style="font-size:0.82rem;color:var(--text-2)">Page ${historyPage} of ${totalPages} (${total} records)</span>
      <button class="btn-icon" onclick="historyPageChange(1)" ${historyPage >= totalPages ? 'disabled' : ''}><i class="ti ti-chevron-right"></i></button>`;
  }
}

function historyPageChange(dir) {
  historyPage = Math.max(1, historyPage + dir);
  renderAttendanceHistory();
}

/* ═══════════════════════════════════════════
   ATTENDANCE CALENDAR
═══════════════════════════════════════════ */
function renderCalendar() {
  const container = document.getElementById('student-calendar');
  if (!container) return;

  // Build set of present dates
  const presentDates = new Set(studentAttendance.map(r => r.date));

  const year  = studentCalendarDate.getFullYear();
  const month = studentCalendarDate.getMonth();
  const today = todayStr();

  // Calendar header
  const monthName = studentCalendarDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  // Days in month
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  let calHTML = `
    <div class="cal-header">
      <button class="btn-icon" onclick="calPrevMonth()"><i class="ti ti-chevron-left"></i></button>
      <span class="cal-month-title">${monthName}</span>
      <button class="btn-icon" onclick="calNextMonth()"><i class="ti ti-chevron-right"></i></button>
    </div>
    <div class="cal-grid">
      ${['Su','Mo','Tu','We','Th','Fr','Sa'].map(d => `<div class="cal-day-label">${d}</div>`).join('')}
      ${Array(firstDay).fill('<div></div>').join('')}`;

  for (let day = 1; day <= daysInMonth; day++) {
    const mm  = String(month + 1).padStart(2, '0');
    const dd  = String(day).padStart(2, '0');
    const dateStr = `${year}-${mm}-${dd}`;
    const isToday   = dateStr === today;
    const isPresent = presentDates.has(dateStr);
    const isPast    = new Date(dateStr) < new Date(today);
    const isAbsent  = isPast && !isPresent && dateStr !== today;

    let cls = 'cal-day';
    if (isToday)   cls += ' cal-today';
    if (isPresent) cls += ' cal-present';
    else if (isAbsent) cls += ' cal-absent';

    calHTML += `<div class="${cls}" title="${dateStr}">${day}</div>`;
  }

  calHTML += `</div>`;

  // Legend
  calHTML += `
    <div class="cal-legend">
      <span><span class="cal-dot cal-present"></span> Present</span>
      <span><span class="cal-dot cal-absent"></span> Absent</span>
      <span><span class="cal-dot cal-today"></span> Today</span>
    </div>`;

  container.innerHTML = calHTML;

  // Monthly stats below calendar
  const monthPresent = [...presentDates].filter(d => d.startsWith(`${year}-${String(month+1).padStart(2,'0')}`)).length;
  setText('cal-month-present', monthPresent);
  setText('cal-month-name', studentCalendarDate.toLocaleDateString('en-US', { month: 'long' }));
}

function calPrevMonth() {
  studentCalendarDate.setMonth(studentCalendarDate.getMonth() - 1);
  renderCalendar();
}
function calNextMonth() {
  studentCalendarDate.setMonth(studentCalendarDate.getMonth() + 1);
  renderCalendar();
}

/* ═══════════════════════════════════════════
   MONTHLY CHART
═══════════════════════════════════════════ */
function renderMonthlyChart() {
  const ctx = document.getElementById('chart-student-monthly');
  if (!ctx) return;

  // Group attendance by month (last 6 months)
  const labels = [];
  const data   = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    const mm    = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy  = d.getFullYear();
    const prefix = `${yyyy}-${mm}`;
    labels.push(d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }));
    data.push(studentAttendance.filter(r => r.date?.startsWith(prefix)).length);
  }

  if (studentCharts.monthly) studentCharts.monthly.destroy();
  const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
  const tickColor = isDark ? 'rgba(148,163,184,0.8)' : '#64748b';
  const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

  studentCharts.monthly = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Days Present',
        data,
        backgroundColor: 'rgba(220,38,38,0.75)',
        borderRadius: 6
      }]
    },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: tickColor, font: { size: 11 } }, grid: { display: false } },
        y: { ticks: { color: tickColor, font: { size: 11 } }, grid: { color: gridColor }, beginAtZero: true }
      },
      animation: { duration: 600 }
    }
  });
}

/* ═══════════════════════════════════════════
   NOTIFICATIONS
═══════════════════════════════════════════ */
function renderStudentNotifications(notifs) {
  const list = document.getElementById('student-notif-list');
  const badge = document.getElementById('student-notif-badge');
  if (badge) {
    badge.textContent = notifs.length;
    badge.style.display = notifs.length > 0 ? 'flex' : 'none';
  }
  if (!list) return;
  if (notifs.length === 0) {
    list.innerHTML = `
      <div class="empty-state">
        <i class="ti ti-bell-off"></i>
        <p>No new notifications</p>
      </div>`;
    return;
  }
  list.innerHTML = notifs.map(n => `
    <div class="notif-item notif-${n.type || 'info'}" onclick="markNotifRead('${n.id}')">
      <div class="notif-icon">${n.type === 'attendance' ? '<i class="ti ti-user-check"></i>' : '<i class="ti ti-info-circle"></i>'}</div>
      <div class="notif-body">
        <div class="notif-title">${escHtml(n.title || 'Notification')}</div>
        <div class="notif-msg">${escHtml(n.message || '')}</div>
        <div class="notif-time">${_timeAgo(n.createdAt?.toDate?.() || new Date())}</div>
      </div>
    </div>`).join('');
}

function _timeAgo(date) {
  const seconds = Math.floor((new Date() - date) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

/* ═══════════════════════════════════════════
   UTILITIES
═══════════════════════════════════════════ */
function todayStr() { return new Date().toISOString().slice(0, 10); }
function initials(name) {
  if (!name) return '?';
  return name.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
}
function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}
function escHtml(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ═══════════════════════════════════════════
   WINDOW EXPORTS
═══════════════════════════════════════════ */
window.initStudentPortal    = initStudentPortal;
window.stopStudentListeners = stopStudentListeners;
window.showStudentSection   = showStudentSection;
window.renderAttendanceHistory = renderAttendanceHistory;
window.historyPageChange    = historyPageChange;
window.renderCalendar       = renderCalendar;
window.calPrevMonth         = calPrevMonth;
window.calNextMonth         = calNextMonth;
