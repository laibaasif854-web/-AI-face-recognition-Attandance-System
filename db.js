/**
 * db.js — Firestore CRUD Helpers
 * GCUF AI Attendance System v3.1
 *
 * FIXES:
 *  - dbMarkAttendance: student update wrapped in try/catch (auth optional)
 *  - dbGetAttendanceByDate / dbListenTodayAttendance: removed compound
 *    orderBy+where that requires a Composite Index; sort client-side instead
 *  - dbGetStudentAttendance / dbGetAttendanceRange: same fix
 */

/* ─────────────────────────────────────────────
   STUDENTS
───────────────────────────────────────────── */

async function dbAddStudent(data) {
  return db.collection('students').add({
    ...data,
    totalPresent: 0,
    lastAttendance: null,
    registeredAt: firebase.firestore.FieldValue.serverTimestamp()
  });
}

async function dbGetStudents(adminUid, search = '') {
  let snap;
  let query = db.collection('students');
  if (adminUid) {
    query = query.where('adminUid', '==', adminUid);
  }
  try {
    snap = await query.orderBy('name').get();
  } catch (e) {
    snap = await query.get();
  }
  let results = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  results.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  if (search) {
    const q = search.toLowerCase();
    results = results.filter(s =>
      (s.name || '').toLowerCase().includes(q) ||
      (s.roll || '').toLowerCase().includes(q) ||
      (s.dept || '').toLowerCase().includes(q)
    );
  }
  return results;
}

async function dbGetStudent(id) {
  const doc = await db.collection('students').doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function dbGetStudentByRoll(roll) {
  const snap = await db.collection('students')
    .where('roll', '==', roll.toUpperCase())
    .limit(1)
    .get();
  if (snap.empty) return null;
  return { id: snap.docs[0].id, ...snap.docs[0].data() };
}

async function dbUpdateStudent(id, data) {
  return db.collection('students').doc(id).update({
    ...data,
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  });
}

async function dbDeleteStudent(id) {
  // 1. Try server API first (works in mock/offline mode with SQLite)
  try {
    const res = await fetch(`/api/students/${id}`, {
      method: 'DELETE',
      headers: { 'x-role': 'admin' }
    });
    if (res.ok) {
      console.log('[db] Student deleted via server API:', id);
    } else {
      const err = await res.json().catch(() => ({}));
      console.warn('[db] Server delete returned:', res.status, err);
    }
  } catch (e) {
    console.warn('[db] Server API delete failed (trying Firestore):', e.message);
  }

  // 2. Also try Firestore delete (for Firebase-connected mode)
  try {
    const batch = db.batch();
    const attSnap = await db.collection('attendance').where('studentId', '==', id).get();
    attSnap.docs.forEach(d => {
      if (d.ref) batch.delete(d.ref);
    });
    const studentRef = db.collection('students').doc(id);
    if (studentRef) batch.delete(studentRef);
    await batch.commit();
    console.log('[db] Firestore delete completed:', id);
  } catch (e) {
    console.warn('[db] Firestore batch delete error (non-fatal):', e.message || e);
  }

  // 3. Also clean RTDB attendance records
  try {
    const snap = await rtdb.ref('attendance')
      .orderByChild('studentId')
      .equalTo(id)
      .once('value');
    if (snap.exists()) {
      const updates = {};
      snap.forEach(child => {
        updates[child.key] = null;
      });
      await rtdb.ref('attendance').update(updates);
      console.log('[db] RTDB attendance deleted for student:', id);
    }
  } catch (e) {
    console.warn('[db] RTDB cleanup failed (non-fatal):', e.message);
  }
}

function dbListenStudents(adminUid, callback) {
  let query = db.collection('students');
  if (adminUid) {
    query = query.where('adminUid', '==', adminUid);
  }
  return query.onSnapshot(snap => {
    const students = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    students.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    callback(students);
  }, err => {
    console.error('[db] dbListenStudents error:', err);
    callback([]);
  });
}

/* ─────────────────────────────────────────────
   ATTENDANCE
───────────────────────────────────────────── */

/**
 * Mark attendance for a student.
 * NOTE: student totalPresent update is best-effort (may fail if not authed).
 */
async function dbMarkAttendance(data) {
  // ── DUPLICATE GUARD ─────────────────────────────────────
  // Check RTDB first (primary source of truth for attendance)
  const alreadyExists = await dbCheckAttendanceToday(data.studentId, data.date);
  if (alreadyExists) {
    throw new Error(`DUPLICATE: ${data.studentName || data.studentId} already marked for ${data.date}`);
  }
  // Also check Firestore as a fallback
  try {
    const fsSnap = await db.collection('attendance')
      .where('studentId', '==', data.studentId)
      .where('date', '==', data.date)
      .limit(1)
      .get();
    if (!fsSnap.empty) {
      throw new Error(`DUPLICATE: ${data.studentName || data.studentId} already marked for ${data.date}`);
    }
  } catch (e) {
    if (e.message.startsWith('DUPLICATE:')) throw e;
    console.warn('[db] Firestore duplicate check failed (non-fatal):', e.message);
  }

  // Try to get student photos to include in face recognition data
  let photos = [];
  try {
    const studentDoc = await db.collection('students').doc(data.studentId).get();
    if (studentDoc.exists) {
      photos = studentDoc.data().photos || studentDoc.data().photoURLs || [];
      if (typeof photos === 'string') {
        try { photos = JSON.parse(photos); } catch (e) { photos = []; }
      }
    }
  } catch (e) {
    console.warn('[db] Could not fetch student photos for attendance record:', e);
  }

  const record = {
    studentId: data.studentId || '',
    studentName: data.studentName || '',
    roll: data.roll || '',
    dept: data.dept || '',
    date: data.date || '',
    timeIn: data.timeIn || '',
    status: data.status || 'Present',
    confidence: data.confidence || 100,
    markedBy: data.markedBy || 'scanner',
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  };

  // 1. Write attendance record to Firestore (for dashboard charts / reports fallback)
  const firestoreRef = await db.collection('attendance').add(record);

  // 2. Write attendance record to Firebase Realtime Database in real time
  const rtdbRecord = {
    studentId: data.studentId || '',
    studentName: data.studentName || '',
    roll: data.roll || '',
    dept: data.dept || '',
    date: data.date || '',
    timeIn: data.timeIn || '',
    status: data.status || 'Present',
    confidence: data.confidence || 100,
    markedBy: data.markedBy || 'scanner',
    faceRecognitionData: {
      confidence: data.confidence || 100,
      markedBy: data.markedBy || 'scanner',
      photos: photos
    },
    createdAt: new Date().toISOString()
  };

  try {
    await rtdb.ref('attendance').push(rtdbRecord);
    console.log('[db] Attendance successfully saved to Firebase Realtime Database');
  } catch (rtdbErr) {
    console.error('[db] Realtime Database write failed:', rtdbErr);
  }

  // 3. Update student stats (best-effort — Firestore rules may block if no auth)
  try {
    await db.collection('students').doc(data.studentId).update({
      lastAttendance: data.date,
      totalPresent: firebase.firestore.FieldValue.increment(1)
    });
  } catch (e) {
    console.warn('[db] Could not update student totalPresent:', e.message);
  }

  return firestoreRef;
}

/**
 * Check if student is already marked present today.
 */
async function dbCheckAttendanceToday(studentId, date) {
  try {
    const snap = await rtdb.ref('attendance')
      .orderByChild('studentId')
      .equalTo(studentId)
      .once('value');
    if (!snap.exists()) return false;
    let found = false;
    snap.forEach(child => {
      const rec = child.val();
      if (rec && rec.date === date) {
        found = true;
      }
    });
    return found;
  } catch (e) {
    console.warn('[db] dbCheckAttendanceToday RTDB error:', e.message);
    return false;
  }
}

/**
 * Get all attendance records for a specific date.
 */
async function dbGetAttendanceByDate(adminUid, date) {
  try {
    const snap = await rtdb.ref('attendance')
      .orderByChild('date')
      .equalTo(date)
      .once('value');
    const records = [];
    if (snap.exists()) {
      snap.forEach(child => {
        const val = child.val();
        if (!adminUid || val.adminUid === adminUid) {
          records.push({ id: child.key, ...val });
        }
      });
    }
    records.sort((a, b) => (b.timeIn || '').localeCompare(a.timeIn || ''));
    return records;
  } catch (e) {
    console.error('[db] dbGetAttendanceByDate RTDB error:', e.message);
    return [];
  }
}

/**
 * Get all attendance records for a student, newest first.
 */
async function dbGetStudentAttendance(studentId) {
  try {
    const snap = await rtdb.ref('attendance')
      .orderByChild('studentId')
      .equalTo(studentId)
      .once('value');
    const records = [];
    if (snap.exists()) {
      snap.forEach(child => {
        records.push({ id: child.key, ...child.val() });
      });
    }
    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return records;
  } catch (e) {
    console.error('[db] dbGetStudentAttendance RTDB error:', e.message);
    return [];
  }
}

/**
 * Get attendance records in a date range.
 */
async function dbGetAttendanceRange(adminUid, from, to) {
  try {
    const snap = await rtdb.ref('attendance')
      .orderByChild('date')
      .startAt(from)
      .endAt(to)
      .once('value');
    const records = [];
    if (snap.exists()) {
      snap.forEach(child => {
        const val = child.val();
        if (!adminUid || val.adminUid === adminUid) {
          records.push({ id: child.key, ...val });
        }
      });
    }
    records.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    return records;
  } catch (e) {
    console.error('[db] dbGetAttendanceRange RTDB error:', e.message);
    return [];
  }
}

/**
 * Real-time listener for today's attendance.
 */
function dbListenTodayAttendance(adminUid, date, callback) {
  const ref = rtdb.ref('attendance').orderByChild('date').equalTo(date);
  const listener = ref.on('value', snap => {
    const records = [];
    if (snap.exists()) {
      snap.forEach(child => {
        const val = child.val();
        if (!adminUid || val.adminUid === adminUid) {
          records.push({ id: child.key, ...val });
        }
      });
    }
    records.sort((a, b) => (b.timeIn || '').localeCompare(a.timeIn || ''));
    callback(records);
  }, err => {
    console.error('[db] dbListenTodayAttendance RTDB error:', err.message);
    callback([]);
  });
  return () => ref.off('value', listener);
}

/* ─────────────────────────────────────────────
   ADMINS
───────────────────────────────────────────── */

async function dbGetAdmin(uid) {
  const doc = await db.collection('admins').doc(uid).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function dbSetAdmin(uid, data) {
  return db.collection('admins').doc(uid).set({
    ...data,
    role: 'admin',
    updatedAt: firebase.firestore.FieldValue.serverTimestamp()
  }, { merge: true });
}

/* ─────────────────────────────────────────────
   LOGIN ACTIVITY
───────────────────────────────────────────── */

async function dbLogLogin(data) {
  try {
    return await db.collection('loginActivity').add({
      ...data,
      loginAt: firebase.firestore.FieldValue.serverTimestamp(),
      logoutAt: null
    });
  } catch (e) {
    console.warn('[db] dbLogLogin error (non-fatal):', e.message);
  }
}

/* ─────────────────────────────────────────────
   NOTIFICATIONS
───────────────────────────────────────────── */

async function dbAddNotification(data) {
  return db.collection('notifications').add({
    ...data,
    read: false,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  });
}

async function dbGetNotifications(role, studentId = null) {
  try {
    const snap = await db.collection('notifications')
      .where('read', '==', false)
      .get();
    const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    all.sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() || 0;
      const tb = b.createdAt?.toMillis?.() || 0;
      return tb - ta;
    });
    return all
      .filter(n =>
        n.targetRole === role ||
        n.targetRole === 'all' ||
        (studentId && n.studentId === studentId)
      )
      .slice(0, 20);
  } catch (e) {
    console.error('[db] dbGetNotifications error:', e.message);
    return [];
  }
}

async function dbMarkNotifRead(id) {
  return db.collection('notifications').doc(id).update({ read: true });
}

function dbListenNotifications(callback) {
  return db.collection('notifications')
    .where('read', '==', false)
    .onSnapshot(snap => {
      const notifs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      notifs.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() || 0;
        const tb = b.createdAt?.toMillis?.() || 0;
        return tb - ta;
      });
      callback(notifs);
    }, err => {
      console.error('[db] dbListenNotifications error:', err.message);
      callback([]);
    });
}

/* ─────────────────────────────────────────────
   WINDOW EXPORTS
───────────────────────────────────────────── */
window.dbAddStudent = dbAddStudent;
window.dbGetStudents = dbGetStudents;
window.dbGetStudent = dbGetStudent;
window.dbGetStudentByRoll = dbGetStudentByRoll;
window.dbUpdateStudent = dbUpdateStudent;
window.dbDeleteStudent = dbDeleteStudent;
window.dbListenStudents = dbListenStudents;

window.dbMarkAttendance = dbMarkAttendance;
window.dbCheckAttendanceToday = dbCheckAttendanceToday;
window.dbGetAttendanceByDate = dbGetAttendanceByDate;
window.dbGetStudentAttendance = dbGetStudentAttendance;
window.dbGetAttendanceRange = dbGetAttendanceRange;
window.dbListenTodayAttendance = dbListenTodayAttendance;

window.dbGetAdmin = dbGetAdmin;
window.dbSetAdmin = dbSetAdmin;
window.dbLogLogin = dbLogLogin;

window.dbAddNotification = dbAddNotification;
window.dbGetNotifications = dbGetNotifications;
window.dbMarkNotifRead = dbMarkNotifRead;
window.dbListenNotifications = dbListenNotifications;

console.log('%c[GCUF] db.js loaded ✓', 'color:#06b6d4;font-weight:bold;');
