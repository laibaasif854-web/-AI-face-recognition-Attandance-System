/**
 * notifications.js — Toast & Notification Center
 * GCUF AI Attendance System
 */

/* ─── TOAST SYSTEM ─── */
let _toastTimer = null;
let _toastQueue = [];
let _toastActive = false;

/**
 * Show a toast notification
 * @param {string} message
 * @param {'success'|'error'|'warning'|'info'} type
 * @param {number} duration ms
 */
function showToast(message, type = 'success', duration = 3500) {
  _toastQueue.push({ message, type, duration });
  if (!_toastActive) _processToastQueue();
}

function _processToastQueue() {
  if (_toastQueue.length === 0) { _toastActive = false; return; }
  _toastActive = true;
  const { message, type, duration } = _toastQueue.shift();
  const toast = document.getElementById('toast');
  if (!toast) return;

  const icons = {
    success: '<i class="ti ti-circle-check"></i>',
    error:   '<i class="ti ti-circle-x"></i>',
    warning: '<i class="ti ti-alert-triangle"></i>',
    info:    '<i class="ti ti-info-circle"></i>'
  };

  toast.innerHTML = `${icons[type] || icons.info}<span>${message}</span>`;
  toast.className = `toast-show toast-${type}`;

  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => {
    toast.className = 'toast-hide';
    setTimeout(() => {
      toast.className = '';
      _processToastQueue();
    }, 350);
  }, duration);
}

/* ─── NOTIFICATION CENTER ─── */
let _notifUnsubscribe = null;
let _notifCount = 0;

/**
 * Initialize real-time notification listener
 */
function initNotifications() {
  if (_notifUnsubscribe) _notifUnsubscribe();
  _notifUnsubscribe = dbListenNotifications(notifs => {
    _notifCount = notifs.length;
    _renderNotifBadge();
    _renderNotifList(notifs);
  });
}

function _renderNotifBadge() {
  const badge = document.getElementById('notif-count-badge');
  if (!badge) return;
  badge.textContent = _notifCount > 99 ? '99+' : _notifCount;
  badge.style.display = _notifCount > 0 ? 'flex' : 'none';
}

function _renderNotifList(notifs) {
  const list = document.getElementById('notif-list');
  if (!list) return;
  if (notifs.length === 0) {
    list.innerHTML = `
      <div class="notif-empty">
        <i class="ti ti-bell-off"></i>
        <p>No new notifications</p>
      </div>`;
    return;
  }
  list.innerHTML = notifs.map(n => `
    <div class="notif-item notif-${n.type || 'info'}" onclick="markNotifRead('${n.id}')">
      <div class="notif-icon">${_notifIcon(n.type)}</div>
      <div class="notif-body">
        <div class="notif-title">${n.title || 'Notification'}</div>
        <div class="notif-msg">${n.message || ''}</div>
        <div class="notif-time">${_timeAgo(n.createdAt?.toDate?.() || new Date())}</div>
      </div>
    </div>
  `).join('');
}

function _notifIcon(type) {
  const icons = {
    success: '<i class="ti ti-circle-check"></i>',
    error:   '<i class="ti ti-alert-circle"></i>',
    warning: '<i class="ti ti-alert-triangle"></i>',
    info:    '<i class="ti ti-info-circle"></i>',
    attendance: '<i class="ti ti-user-check"></i>',
    register: '<i class="ti ti-user-plus"></i>',
    login:   '<i class="ti ti-login"></i>'
  };
  return icons[type] || icons.info;
}

function _timeAgo(date) {
  const seconds = Math.floor((new Date() - date) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

/**
 * Mark a notification as read
 * @param {string} id
 */
async function markNotifRead(id) {
  await dbMarkNotifRead(id);
}

/**
 * Push a notification to Firestore (for all listeners)
 * @param {string} title
 * @param {string} message
 * @param {'success'|'error'|'warning'|'info'|'attendance'|'register'|'login'} type
 * @param {'admin'|'student'|'all'} targetRole
 * @param {string} [studentId]
 */
async function pushNotification(title, message, type = 'info', targetRole = 'admin', studentId = null) {
  try {
    await dbAddNotification({ title, message, type, targetRole, studentId });
  } catch (e) {
    console.warn('Could not push notification:', e);
  }
}

/* ─── NOTIFICATION PANEL TOGGLE ─── */
function toggleNotifPanel() {
  const panel = document.getElementById('notif-panel');
  if (!panel) return;
  panel.classList.toggle('open');
}

// Close panel on outside click
document.addEventListener('click', (e) => {
  const panel = document.getElementById('notif-panel');
  const bell = document.getElementById('notif-bell-btn');
  if (panel && bell && !panel.contains(e.target) && !bell.contains(e.target)) {
    panel.classList.remove('open');
  }
});
