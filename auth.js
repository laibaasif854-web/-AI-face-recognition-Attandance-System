/**
 * auth.js — Firebase Authentication + Role-Based Access Control
 * GCUF AI Attendance System v3.1
 *
 * Screens:
 *   screen-landing        → Landing page
 *   screen-admin-auth     → Admin Sign In / Sign Up
 *   screen-student-auth   → Student Sign In / Sign Up
 *   admin-layout          → Admin dashboard
 *   student-layout        → Student dashboard
 */

/* ═══════════════════════════════════════════
   STATE
═══════════════════════════════════════════ */
let _activeRole = null; // 'admin' | 'student'

/* ═══════════════════════════════════════════
   HELPERS
═══════════════════════════════════════════ */
function _showScreen(id) {
  const all = ['screen-landing','admin-layout','student-layout'];
  all.forEach(s => {
    const el = document.getElementById(s);
    if (el) el.style.display = 'none';
  });
  const target = document.getElementById(id);
  if (target) {
    target.style.display = (id === 'admin-layout' || id === 'student-layout') ? 'flex' : 'flex';
  }
}

function _setLoadingBtn(btnId, loading, originalText) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.disabled = loading;
  if (loading) {
    btn._origText = btn.innerHTML;
    btn.innerHTML = '<span class="btn-spinner"></span> Please wait...';
  } else {
    btn.innerHTML = btn._origText || originalText;
  }
}

function _hideLoadingScreen() {
  const el = document.getElementById('loading-screen');
  if (el) {
    el.classList.add('fade-out');
    setTimeout(() => { el.style.display = 'none'; }, 500);
  }
}

function _showTopbarUser(name, role) {
  if (role === 'admin') {
    const avatarEl = document.getElementById('topbar-admin-avatar');
    const nameEl   = document.getElementById('topbar-admin-name');
    if (avatarEl) avatarEl.textContent = (name || 'AD').split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
    if (nameEl)   nameEl.textContent   = name || 'Administrator';
  } else {
    const avatarEl = document.getElementById('topbar-student-avatar');
    const nameEl   = document.getElementById('topbar-student-name');
    if (avatarEl) avatarEl.textContent = (name || 'ST').split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
    if (nameEl)   nameEl.textContent   = name || 'Student';
  }
}

function _getVal(id) {
  return (document.getElementById(id)?.value || '').trim();
}

/* ═══════════════════════════════════════════
   FIREBASE AUTH STATE LISTENER
═══════════════════════════════════════════ */

// ✅ Safety net: agar Firebase 6 seconds mein response na de toh force loading hide karo
const _loadingSafetyTimer = setTimeout(() => {
  const loadEl = document.getElementById('loading-screen');
  if (loadEl && loadEl.style.display !== 'none' && !loadEl.classList.contains('fade-out')) {
    console.warn('[auth] Loading screen force-hidden after timeout (Firebase slow/offline).');
    _hideLoadingScreen();
    const savedStudent = _tryRestoreStudentSession();
    if (!savedStudent) _showScreen('screen-landing');
  }
}, 6000);

firebase.auth().onAuthStateChanged(async (user) => {
  clearTimeout(_loadingSafetyTimer); // Firebase responded — cancel safety timer
  if (user) {
    // Check if this user is an admin in Firestore
    try {
      const adminDoc = await dbGetAdmin(user.uid);
      if (adminDoc) {
        // Restore admin session
        window.currentUser = {
          uid: user.uid,
          name: adminDoc.name || user.displayName || 'Administrator',
          email: user.email,
          role: 'admin'
        };
        window.currentRole = 'admin';
        _activeRole = 'admin';
        _showTopbarUser(window.currentUser.name, 'admin');
        _hideLoadingScreen();
        _showScreen('admin-layout');
        if (window.initAdminPortal) initAdminPortal();
        if (window.initTheme) initTheme();
        return;
      }
    } catch (e) {
      console.warn('Admin check failed:', e);
    }
    // User is authenticated but not an admin — sign them out
    await firebase.auth().signOut();
  }

  // No Firebase session → show landing page (unless student session restored)
  const savedStudent = _tryRestoreStudentSession();
  if (savedStudent) return;

  _hideLoadingScreen();
  _showScreen('screen-landing');
});

/* ─── Restore Student Session (localStorage) ─── */
function _tryRestoreStudentSession() {
  try {
    const saved = localStorage.getItem('gcuf-student-session');
    if (!saved) return false;
    const sessionData = JSON.parse(saved);
    if (!sessionData?.roll || !sessionData?.id) return false;
    // Re-verify from Firestore
    dbGetStudentByRoll(sessionData.roll).then(student => {
      if (student && student.id === sessionData.id) {
        window.currentUser = { ...sessionData, role: 'student', studentData: student };
        window.currentRole = 'student';
        _activeRole = 'student';
        _showTopbarUser(student.name, 'student');
        _hideLoadingScreen();
        _showScreen('student-layout');
        if (window.initStudentPortal) initStudentPortal();
      } else {
        localStorage.removeItem('gcuf-student-session');
        _hideLoadingScreen();
        _showScreen('screen-landing');
      }
    }).catch(() => {
      localStorage.removeItem('gcuf-student-session');
      _hideLoadingScreen();
      _showScreen('screen-landing');
    });
    return true;
  } catch (e) {
    return false;
  }
}

/* ═══════════════════════════════════════════
   ADMIN SIGN IN
═══════════════════════════════════════════ */
async function adminSignIn() {
  hideAuthAlert('admin-signin-error');
  const email    = _getVal('admin-email');
  const password = _getVal('admin-password');
  const remember = document.getElementById('admin-remember')?.checked;

  if (!email || !password) {
    showAuthAlert('admin-signin-error', 'Please enter email and password');
    return;
  }

  _setLoadingBtn('btn-admin-signin', true, 'Sign In <i class="ti ti-arrow-right"></i>');

  try {
    // Set persistence
    const persistence = remember
      ? firebase.auth.Auth.Persistence.LOCAL
      : firebase.auth.Auth.Persistence.SESSION;
    await firebase.auth().setPersistence(persistence);

    const cred = await firebase.auth().signInWithEmailAndPassword(email, password);
    const user = cred.user;

    // Check admin record
    const adminDoc = await dbGetAdmin(user.uid);
    if (!adminDoc) {
      await firebase.auth().signOut();
      showAuthAlert('admin-signin-error', 'Access denied. This account is not registered as an admin.');
      _setLoadingBtn('btn-admin-signin', false, 'Sign In <i class="ti ti-arrow-right"></i>');
      return;
    }

    // Success
    window.currentUser = {
      uid: user.uid,
      name: adminDoc.name || user.displayName || 'Administrator',
      email: user.email,
      role: 'admin'
    };
    window.currentRole = 'admin';
    _activeRole = 'admin';

    await dbLogLogin({ userId: user.uid, role: 'admin', provider: 'email', device: navigator.userAgent.slice(0, 100) });
    await pushNotification('Admin Login', `${window.currentUser.name} signed in.`, 'login', 'admin');

    showToast(`Welcome back, ${window.currentUser.name}!`, 'success');
    _showTopbarUser(window.currentUser.name, 'admin');
    _showScreen('admin-layout');
    if (window.initAdminPortal) initAdminPortal();

  } catch (e) {
    const msg = e.code === 'auth/user-not-found'   ? 'No account found with this email.' :
                e.code === 'auth/wrong-password'    ? 'Incorrect password.' :
                e.code === 'auth/invalid-email'     ? 'Invalid email address.' :
                e.code === 'auth/too-many-requests' ? 'Too many failed attempts. Please try again later.' :
                'Sign in failed: ' + e.message;
    showAuthAlert('admin-signin-error', msg);
  } finally {
    _setLoadingBtn('btn-admin-signin', false, 'Sign In <i class="ti ti-arrow-right"></i>');
  }
}
window.adminSignIn = adminSignIn;



/* ═══════════════════════════════════════════
   ADMIN SIGN UP (REGISTER)
═══════════════════════════════════════════ */
async function adminSignUp() {
  hideAuthAlert('admin-signup-error');
  hideAuthAlert('admin-signup-success');

  const name     = _getVal('admin-reg-name');
  const email    = _getVal('admin-reg-email');
  const password = _getVal('admin-reg-password');
  const confirm  = _getVal('admin-reg-confirm');

  if (!name || !email || !password || !confirm) {
    showAuthAlert('admin-signup-error', 'Please fill all required fields');
    return;
  }
  if (password !== confirm) {
    showAuthAlert('admin-signup-error', 'Passwords do not match');
    return;
  }
  if (password.length < 6) {
    showAuthAlert('admin-signup-error', 'Password must be at least 6 characters');
    return;
  }

  _setLoadingBtn('btn-admin-signup', true, 'Create Admin Account');

  try {
    const cred = await firebase.auth().createUserWithEmailAndPassword(email, password);
    const user = cred.user;

    // Update Firebase Auth profile
    await user.updateProfile({ displayName: name });

    // Create admin record in Firestore
    await dbSetAdmin(user.uid, { name, email, role: 'admin' });

    // Show success & switch to signin tab
    document.getElementById('admin-signup-success').className = 'auth-alert success show';
    setTimeout(() => {
      switchAuthTab('admin', 'signin');
      document.getElementById('admin-email').value = email;
    }, 2000);

    showToast('Admin account created! Please sign in.', 'success');

    // Sign out immediately (force re-login)
    await firebase.auth().signOut();

  } catch (e) {
    const msg = e.code === 'auth/email-already-in-use' ? 'This email is already registered.' :
                e.code === 'auth/invalid-email'         ? 'Invalid email address format.' :
                e.code === 'auth/weak-password'         ? 'Password is too weak. Use 8+ characters.' :
                'Registration failed: ' + e.message;
    showAuthAlert('admin-signup-error', msg);
  } finally {
    _setLoadingBtn('btn-admin-signup', false, 'Create Admin Account');
  }
}
window.adminSignUp = adminSignUp;

/* ═══════════════════════════════════════════
   STUDENT SIGN IN
═══════════════════════════════════════════ */
async function studentSignIn() {
  hideAuthAlert('student-signin-error');
  const roll     = _getVal('student-roll').toUpperCase();
  const password = _getVal('student-password');
  const remember = document.getElementById('student-remember')?.checked;

  if (!roll || !password) {
    showAuthAlert('student-signin-error', 'Please enter your roll number and password');
    return;
  }

  _setLoadingBtn('btn-student-signin', true, 'Sign In <i class="ti ti-arrow-right"></i>');

  try {
    const student = await dbGetStudentByRoll(roll);

    if (!student) {
      showAuthAlert('student-signin-error', 'Roll number not found. Please check your roll number or register first.');
      return;
    }
    if (student.password !== password) {
      showAuthAlert('student-signin-error', 'Incorrect password. Please try again.');
      return;
    }

    // Success
    window.currentUser = {
      uid: student.id,
      name: student.name,
      email: student.email,
      role: 'student',
      studentId: student.id,
      studentData: student
    };
    window.currentRole = 'student';
    _activeRole = 'student';

    // Persist student session if "remember me"
    if (remember) {
      localStorage.setItem('gcuf-student-session', JSON.stringify({
        id: student.id, roll: student.roll, name: student.name, email: student.email
      }));
    }

    await dbLogLogin({ userId: student.roll, role: 'student', provider: 'roll', device: navigator.userAgent.slice(0, 100) });

    showToast(`Welcome, ${student.name}!`, 'success');
    _showTopbarUser(student.name, 'student');
    _showScreen('student-layout');
    if (window.initStudentPortal) initStudentPortal();

  } catch (e) {
    showAuthAlert('student-signin-error', 'Sign in failed: ' + e.message);
  } finally {
    _setLoadingBtn('btn-student-signin', false, 'Sign In <i class="ti ti-arrow-right"></i>');
  }
}
window.studentSignIn = studentSignIn;

/* ═══════════════════════════════════════════
   STUDENT SIGN UP (REGISTER)
═══════════════════════════════════════════ */
async function studentSignUp() {
  hideAuthAlert('student-signup-error');
  hideAuthAlert('student-signup-success');

  const name    = _getVal('student-reg-name');
  const roll    = _getVal('student-reg-roll').toUpperCase();
  const dept    = _getVal('student-reg-dept');
  const sem     = _getVal('student-reg-sem');
  const cls     = _getVal('student-reg-class');
  const email   = _getVal('student-reg-email');
  const password = _getVal('student-reg-password');
  const confirm  = _getVal('student-reg-confirm');

  const advisorSelect = document.getElementById('student-reg-advisor');
  const adminUid = advisorSelect ? advisorSelect.value : '';
  const adminEmail = advisorSelect && advisorSelect.selectedOptions[0] ? advisorSelect.selectedOptions[0].dataset.email : '';

  // Validation
  if (!name || !roll || !dept || !email || !password || !confirm || !adminUid) {
    showAuthAlert('student-signup-error', 'Please fill all required fields (*) including Advisor');
    return;
  }
  if (!email.includes('@')) {
    showAuthAlert('student-signup-error', 'Please enter a valid email address');
    return;
  }
  if (password !== confirm) {
    showAuthAlert('student-signup-error', 'Passwords do not match');
    return;
  }
  if (password.length < 6) {
    showAuthAlert('student-signup-error', 'Password must be at least 6 characters');
    return;
  }

  _setLoadingBtn('btn-student-signup', true, 'Create Student Account');

  try {
    // Check if roll number already exists
    const existing = await dbGetStudentByRoll(roll);
    if (existing) {
      showAuthAlert('student-signup-error', `Roll number "${roll}" is already registered. Please sign in.`);
      _setLoadingBtn('btn-student-signup', false, 'Create Student Account');
      return;
    }

    // Get profile photo if uploaded
    let photoDataUrl = null;
    const photoInput = document.getElementById('student-photo-input');
    if (photoInput?.files[0]) {
      photoDataUrl = await _fileToDataUrl(photoInput.files[0]);
    }

    // Create student record in Firestore + RTDB with timeout
    const docRef = await promiseWithTimeout(
      dbAddStudent({
        name, roll, dept, sem, class: cls, email, password,
        photoURLs: [],
        adminUid: adminUid,
        adminEmail: adminEmail
      }),
      8000,
      'Database registration timed out. Please check your internet or Firebase config.'
    );

    // Upload photo if provided
    if (photoDataUrl) {
      try {
        const uploadPromise = storageUploadAllPhotos(docRef.id, [photoDataUrl]);
        const urls = await promiseWithTimeout(uploadPromise, 5000, 'Photo upload timed out');
        
        await promiseWithTimeout(
          dbUpdateStudent(docRef.id, { photoURLs: urls }),
          4000,
          'Saving photo metadata timed out'
        );
      } catch (storageErr) {
        console.warn('Photo upload failed or timed out:', storageErr.message);
      }
    }

    // Push notification to admin
    await pushNotification(
      'New Student Registered',
      `${name} (${roll}) self-registered from the Student Portal.`,
      'register', 'admin', docRef.id
    ).catch(() => {});

    // Show success
    const successSpan = document.querySelector('#student-signup-success span');
    if (successSpan) {
      successSpan.textContent = 'Student Registered Successfully.';
    }
    document.getElementById('student-signup-success').className = 'auth-alert success show';
    setTimeout(() => {
      switchAuthTab('student', 'signin');
      document.getElementById('student-roll').value = roll;
    }, 2500);

    showToast("Student Registered Successfully.", 'success');

  } catch (e) {
    const msg = e.message?.includes('unique') || e.message?.includes('already')
      ? 'This roll number or email is already registered.'
      : 'Registration failed: ' + e.message;
    showAuthAlert('student-signup-error', msg);
  } finally {
    _setLoadingBtn('btn-student-signup', false, 'Create Student Account');
  }
}
window.studentSignUp = studentSignUp;

/* ═══════════════════════════════════════════
   FORGOT PASSWORD
═══════════════════════════════════════════ */
async function doForgotPassword() {
  const email = (document.getElementById('forgot-email')?.value || '').trim();
  const sucEl  = document.getElementById('forgot-success');
  const errEl  = document.getElementById('forgot-error');
  if (sucEl) sucEl.style.display = 'none';
  if (errEl) errEl.style.display = 'none';

  if (!email) {
    if (errEl) { errEl.textContent = 'Please enter your email address.'; errEl.style.display = 'block'; }
    return;
  }

  try {
    await firebase.auth().sendPasswordResetEmail(email);
    if (sucEl) { sucEl.textContent = `✓ Password reset email sent to ${email}. Check your inbox.`; sucEl.style.display = 'block'; }
  } catch (e) {
    const msg = e.code === 'auth/user-not-found' ? 'No admin account found with this email.' : 'Error: ' + e.message;
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
  }
}
window.doForgotPassword = doForgotPassword;

/* ═══════════════════════════════════════════
   LOGOUT
═══════════════════════════════════════════ */
async function doLogout() {
  const role = window.currentRole || _activeRole;

  if (role === 'admin') {
    try { await firebase.auth().signOut(); } catch (e) { /* ignore */ }
    if (window.stopAdminListeners) stopAdminListeners();
  } else if (role === 'student') {
    localStorage.removeItem('gcuf-student-session');
    if (window.stopStudentListeners) stopStudentListeners();
  }

  window.currentUser = null;
  window.currentRole = null;
  _activeRole = null;

  // Clear form inputs
  ['admin-email','admin-password','student-roll','student-password'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });

  showToast('You have been signed out.', 'info');
  _showScreen('screen-landing');
}
window.doLogout = doLogout;

/* ═══════════════════════════════════════════
   UTILITIES
═══════════════════════════════════════════ */

/** Check if any admin exists in Firestore */
async function _isFirstAdmin() {
  try {
    const snap = await db.collection('admins').limit(1).get();
    return snap.empty;
  } catch (e) {
    return true; // Assume first if check fails
  }
}

/** Convert File to base64 data URL */
function _fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = e => resolve(e.target.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Hide auth alert (used globally) */
function hideAuthAlert(id) {
  const el = document.getElementById(id);
  if (el) el.className = 'auth-alert';
}
window.hideAuthAlert = hideAuthAlert;

/** Show auth alert — was missing, causing silent JS crashes everywhere */
function showAuthAlert(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'auth-alert error show';
  const span = el.querySelector('span') || el;
  span.textContent = msg;
}
window.showAuthAlert = showAuthAlert;

/** showToast fallback — in case app-admin.js loads after auth.js */
if (typeof window.showToast !== 'function') {
  let _authToastTimer = null;
  window.showToast = function(msg, type = 'success') {
    let toast = document.getElementById('toast');
    if (!toast) { toast = document.createElement('div'); toast.id = 'toast'; document.body.appendChild(toast); }
    toast.textContent = msg;
    toast.className = 'show ' + type;
    clearTimeout(_authToastTimer);
    _authToastTimer = setTimeout(() => { toast.className = ''; }, 3500);
  };
}

/* ─── Populate Advisor / Teacher Dropdown ─── */
async function loadAdvisors() {
  const select = document.getElementById('student-reg-advisor');
  if (!select) return;
  
  try {
    const snap = await db.collection('admins').get();
    select.innerHTML = '<option value="">Select Advisor / Teacher *</option>';
    snap.docs.forEach(doc => {
      const admin = doc.data();
      const opt = document.createElement('option');
      opt.value = doc.id;
      opt.dataset.email = admin.email;
      opt.textContent = `${admin.name} (${admin.email})`;
      select.appendChild(opt);
    });
    if (snap.empty) {
      const opt = document.createElement('option');
      opt.value = 'mock-admin-uid';
      opt.dataset.email = 'admin@gcuf.edu.pk';
      opt.textContent = 'GCUF Administrator (admin@gcuf.edu.pk)';
      select.appendChild(opt);
    }
  } catch (e) {
    console.error('Failed to load advisors:', e);
    select.innerHTML = '<option value="">Failed to load advisors</option>';
  }
}
window.loadAdvisors = loadAdvisors;

document.addEventListener('DOMContentLoaded', () => {
  loadAdvisors();
});
