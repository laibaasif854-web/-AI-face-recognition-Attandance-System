/**
 * Firebase Configuration — GCUF AI Attendance System
 * Uses Firebase Compat SDK (loaded via CDN in index.html)
 */

// Safe fallback if Firebase SDK fails to load (offline / CDN blocked)
if (typeof firebase === 'undefined') {
  console.warn('[Firebase] SDK failed to load. Using local mock/fallback services.');

  class MockQuery {
    constructor(collectionName, filters = [], limitVal = null) {
      this.collectionName = collectionName;
      this.filters = filters;
      this.limitVal = limitVal;
    }
    where(field, op, val) {
      return new MockQuery(this.collectionName, [...this.filters, { field, op, val }], this.limitVal);
    }
    limit(n) {
      return new MockQuery(this.collectionName, this.filters, n);
    }
    orderBy() {
      return this;
    }
    async get() {
      let results = [];
      if (this.collectionName === 'students') {
        const res = await fetch('/api/students');
        const students = await res.json();
        results = students.map(s => ({
          id: s.id.toString(),
          name: s.name,
          roll: s.roll,
          dept: s.dept,
          sem: s.sem,
          email: s.email,
          password: s.password,
          photoURLs: s.photos || [],
          faceDescriptors: s.face_descriptors || [],
          adminUid: s.admin_uid || null,
          adminEmail: s.admin_email || null,
          registeredAt: { toDate: () => new Date(s.registered_at) }
        }));
      } else if (this.collectionName === 'attendance') {
        const dateFilter = this.filters.find(f => f.field === 'date');
        const studentFilter = this.filters.find(f => f.field === 'studentId');
        const adminFilter = this.filters.find(f => f.field === 'adminUid');
        
        let url = '/api/attendance';
        if (dateFilter) {
          url += `?date=${encodeURIComponent(dateFilter.val)}`;
        } else {
          url += `?date=${new Date().toISOString().slice(0, 10)}`;
        }
        if (adminFilter) {
          url += `${url.includes('?') ? '&' : '?'}adminUid=${encodeURIComponent(adminFilter.val)}`;
        }

        let attendance = [];
        if (studentFilter) {
          const res = await fetch(`/api/attendance/student/${studentFilter.val}`);
          attendance = await res.json();
        } else {
          const res = await fetch(url);
          attendance = await res.json();
        }

        results = attendance.map(a => ({
          id: a.id.toString(),
          studentId: a.student_id.toString(),
          studentName: a.name || '',
          roll: a.roll || '',
          dept: a.dept || 'IT',
          date: a.date,
          timeIn: a.time_in,
          status: a.status,
          adminUid: a.admin_uid || null,
          createdAt: a.created_at
        }));
      } else if (this.collectionName === 'admins') {
        const admins = JSON.parse(localStorage.getItem('gcuf-mock-admins') || '[]');
        const defaultAdmin = {
          id: 'mock-admin-uid',
          name: 'GCUF Administrator',
          email: 'admin@gcuf.edu.pk',
          role: 'admin'
        };
        results = [defaultAdmin, ...admins.map(a => ({
          id: a.uid,
          name: a.name,
          email: a.email,
          role: 'admin'
        }))];
      }

      // Apply filters client-side in fallback mode
      this.filters.forEach(f => {
        results = results.filter(item => {
          const itemVal = item[f.field];
          if (f.op === '==' || f.op === '===') {
            return itemVal === f.val;
          }
          return true;
        });
      });

      if (this.limitVal) {
        results = results.slice(0, this.limitVal);
      }

      return {
        docs: results.map(r => ({
          id: r.id,
          exists: true,
          data: () => r
        })),
        empty: results.length === 0,
        forEach: (cb) => results.forEach(r => cb({ key: r.id, val: () => r, id: r.id, data: () => r }))
      };
    }

    onSnapshot(cb) {
      const run = async () => {
        try {
          const snap = await this.get();
          cb(snap);
        } catch (e) {
          console.error(`Mock onSnapshot error for ${this.collectionName}:`, e);
        }
      };
      run();
      const interval = setInterval(run, 4000);
      return () => clearInterval(interval);
    }
  }

  window.firebase = {
    initializeApp: () => {},
    firestore: Object.assign(() => ({
      collection: (colName) => ({
        doc: (docId) => ({
          get: async () => {
            if (colName === 'admins') {
              if (docId === 'mock-admin-uid') {
                return {
                  exists: true,
                  data: () => ({
                    name: 'GCUF Administrator',
                    email: 'admin@gcuf.edu.pk',
                    role: 'admin'
                  })
                };
              }
              const admins = JSON.parse(localStorage.getItem('gcuf-mock-admins') || '[]');
              const admin = admins.find(a => a.uid === docId);
              if (admin) {
                return {
                  exists: true,
                  data: () => ({
                    name: admin.name,
                    email: admin.email,
                    role: 'admin'
                  })
                };
              }
            }
            if (colName === 'students') {
              const res = await fetch('/api/students');
              const students = await res.json();
              const s = students.find(item => item.id.toString() === docId);
              if (s) {
                return {
                  exists: true,
                  data: () => ({
                    name: s.name,
                    roll: s.roll,
                    dept: s.dept,
                    sem: s.sem,
                    email: s.email,
                    photoURLs: s.photos || [],
                    faceDescriptors: s.face_descriptors || [],
                    adminUid: s.admin_uid || null,
                    adminEmail: s.admin_email || null,
                    registeredAt: { toDate: () => new Date(s.registered_at) }
                  })
                };
              }
            }
            return { exists: false };
          },
          update: async (data) => {
            if (colName === 'students') {
              const res = await fetch('/api/students');
              const students = await res.json();
              const s = students.find(item => item.id.toString() === docId);
              if (s) {
                const merged = { 
                  ...s, 
                  ...data, 
                  photos: data.photoURLs || s.photos,
                  faceDescriptors: data.faceDescriptors || s.face_descriptors
                };
                await fetch(`/api/students/${docId}`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'x-role': 'admin' },
                  body: JSON.stringify(merged)
                });
              }
            }
            return Promise.resolve();
          },
          set: async (data) => {
            if (colName === 'admins') {
              const admins = JSON.parse(localStorage.getItem('gcuf-mock-admins') || '[]');
              const temp = window._tempSignupCreds || {};
              const newAdmin = {
                uid: docId,
                name: data.name || temp.name || 'Admin',
                email: data.email || temp.email,
                password: temp.password || 'admin123',
                role: 'admin'
              };
              const filtered = admins.filter(a => a.uid !== docId && a.email !== newAdmin.email);
              filtered.push(newAdmin);
              localStorage.setItem('gcuf-mock-admins', JSON.stringify(filtered));
              window._tempSignupCreds = null;
            }
            return Promise.resolve();
          },
          delete: async () => {
            if (colName === 'students') {
              await fetch(`/api/students/${docId}`, {
                method: 'DELETE',
                headers: { 'x-role': 'admin' }
              });
            }
          }
        }),
        get: async () => new MockQuery(colName).get(),
        add: async (data) => {
          if (colName === 'students') {
            const res = await fetch('/api/students', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-role': 'admin' },
              body: JSON.stringify({
                name: data.name,
                roll: data.roll,
                dept: data.dept,
                sem: data.sem,
                email: data.email,
                password: data.password || 'gcuf1234',
                photos: data.photoURLs || [],
                adminUid: data.adminUid || null,
                adminEmail: data.adminEmail || null
              })
            });
            const result = await res.json();
            if (!res.ok) {
              throw new Error(result.error || 'Server error during registration');
            }
            if (!result || !result.id) {
              throw new Error('Server returned invalid student object');
            }
            return { id: result.id.toString() };
          }
          return { id: 'mock-id' };
        },
        where: (field, op, val) => new MockQuery(colName).where(field, op, val),
        orderBy: () => new MockQuery(colName),
        limit: (n) => new MockQuery(colName).limit(n),
        onSnapshot: (cb) => new MockQuery(colName).onSnapshot(cb)
      }),
      batch: () => {
        const _ops = [];
        return {
          delete: (docRef) => {
            if (docRef && docRef._colName && docRef._docId) {
              _ops.push({ type: 'delete', col: docRef._colName, id: docRef._docId });
            }
          },
          commit: async () => {
            for (const op of _ops) {
              if (op.type === 'delete') {
                if (op.col === 'students') {
                  await fetch(`/api/students/${op.id}`, {
                    method: 'DELETE',
                    headers: { 'x-role': 'admin' }
                  });
                } else if (op.col === 'attendance') {
                  // Attendance deleted via cascade when student is deleted
                }
              }
            }
          }
        };
      },
      enablePersistence: () => Promise.resolve()
    }), {
      FieldValue: {
        serverTimestamp: () => new Date(),
        increment: (x) => x
      }
    }),
    auth: () => {
      const authObj = {
        onAuthStateChanged: (cb) => {
          setTimeout(() => cb(null), 100);
          return () => {};
        },
        signOut: () => Promise.resolve(),
        setPersistence: () => Promise.resolve(),
        signInWithEmailAndPassword: (email, password) => {
          if (email === 'admin@gcuf.edu.pk' && password === 'admin123') {
            return Promise.resolve({
              user: {
                uid: 'mock-admin-uid',
                email: 'admin@gcuf.edu.pk',
                displayName: 'GCUF Administrator'
              }
            });
          }
          const admins = JSON.parse(localStorage.getItem('gcuf-mock-admins') || '[]');
          const admin = admins.find(a => a.email === email && a.password === password);
          if (admin) {
            return Promise.resolve({
              user: {
                uid: admin.uid,
                email: admin.email,
                displayName: admin.name
              }
            });
          }
          return Promise.reject(new Error('Invalid email or password (use admin@gcuf.edu.pk / admin123)'));
        },
        createUserWithEmailAndPassword: (email, password) => {
          const uid = 'mock-uid-' + Math.random().toString(36).substr(2, 9);
          window._tempSignupCreds = { uid, email, password };
          return Promise.resolve({
            user: {
              uid: uid,
              email: email,
              displayName: 'Admin',
              updateProfile: (profile) => {
                if (window._tempSignupCreds) window._tempSignupCreds.name = profile.displayName;
                return Promise.resolve();
              }
            }
          });
        },
        sendPasswordResetEmail: () => Promise.reject(new Error('Firebase offline mode'))
      };
      authObj.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session' } };
      return authObj;
    },
    database: () => ({
      ref: (pathStr) => ({
        push: async (rtdbRecord) => {
          await fetch('/api/attendance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              studentId: rtdbRecord.studentId,
              date: rtdbRecord.date,
              timeIn: rtdbRecord.timeIn,
              status: rtdbRecord.status,
              adminUid: rtdbRecord.adminUid || null
            })
          });
        },
        orderByChild: (childField) => ({
          equalTo: (equalToVal) => ({
            once: async (event) => {
              if (childField === 'studentId') {
                const res = await fetch(`/api/attendance/student/${equalToVal}`);
                const attendance = await res.json();
                return {
                  exists: () => attendance.length > 0,
                  forEach: (iterator) => {
                    attendance.forEach(a => {
                      iterator({
                        key: a.id.toString(),
                        val: () => ({
                          studentId: a.student_id.toString(),
                          studentName: a.name || '',
                          roll: a.roll || '',
                          dept: a.dept || 'IT',
                          date: a.date,
                          timeIn: a.time_in,
                          status: a.status,
                          adminUid: a.admin_uid || null
                        })
                      });
                    });
                  }
                };
              }
              if (childField === 'date') {
                const res = await fetch(`/api/attendance?date=${equalToVal}`);
                const attendance = await res.json();
                return {
                  exists: () => attendance.length > 0,
                  forEach: (iterator) => {
                    attendance.forEach(a => {
                      iterator({
                        key: a.id.toString(),
                        val: () => ({
                          studentId: a.student_id.toString(),
                          studentName: a.name || '',
                          roll: a.roll || '',
                          dept: a.dept || 'IT',
                          date: a.date,
                          timeIn: a.time_in,
                          status: a.status,
                          adminUid: a.admin_uid || null
                        })
                      });
                    });
                  }
                };
              }
              return { exists: () => false, forEach: () => {} };
            },
            on: (event, cb) => {
              const fetchAndCallback = async () => {
                try {
                  const res = await fetch(`/api/attendance?date=${equalToVal}`);
                  const attendance = await res.json();
                  const snap = {
                    exists: () => attendance.length > 0,
                    forEach: (iterator) => {
                      attendance.forEach(a => {
                        iterator({
                          key: a.id.toString(),
                          val: () => ({
                            studentId: a.student_id.toString(),
                            studentName: a.name || '',
                            roll: a.roll || '',
                            dept: a.dept || 'IT',
                            date: a.date,
                            timeIn: a.time_in,
                            status: a.status,
                            adminUid: a.admin_uid || null
                          })
                        });
                      });
                    }
                  };
                  cb(snap);
                } catch (e) {
                  console.error('RTDB on mock error', e);
                }
              };
              fetchAndCallback();
              const interval = setInterval(fetchAndCallback, 4000);
              return () => clearInterval(interval);
            },
            off: () => {}
          }),
          startAt: (startVal) => ({
            endAt: (endVal) => ({
              once: async (event) => {
                const start = new Date(startVal);
                const end = new Date(endVal);
                const promises = [];
                for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
                  const dateStr = d.toISOString().slice(0, 10);
                  promises.push(fetch(`/api/attendance?date=${dateStr}`).then(r => r.json()).catch(() => []));
                }
                const results = await Promise.all(promises);
                const flat = results.flat();
                return {
                  exists: () => flat.length > 0,
                  forEach: (iterator) => {
                    flat.forEach(a => {
                      iterator({
                        key: a.id.toString(),
                        val: () => ({
                          studentId: a.student_id.toString(),
                          studentName: a.name || '',
                          roll: a.roll || '',
                          dept: a.dept || 'IT',
                          date: a.date,
                          timeIn: a.time_in,
                          status: a.status,
                          adminUid: a.admin_uid || null
                        })
                      });
                    });
                  }
                };
              }
            })
          })
        })
      })
    }),
    storage: () => ({
      ref: () => ({
        put: () => Promise.resolve({ ref: { getDownloadURL: () => Promise.resolve('mock-photo-url') } }),
        delete: () => Promise.resolve()
      })
    }),
    analytics: () => ({
      logEvent: () => {}
    })
  };
  window.firebase.auth.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session' } };
}

const firebaseConfig = {
  apiKey: "AIzaSyDWgHuR0yrY5mazSzoWgfJKuabilE_REFs",
  authDomain: "attendance-d503f.firebaseapp.com",
  projectId: "attendance-d503f",
  storageBucket: "attendance-d503f.firebasestorage.app",
  messagingSenderId: "192272045506",
  appId: "1:192272045506:web:7d9d5495adf488ce56b25b",
  measurementId: "G-5CF7Z9BM34",
  databaseURL: "https://attendance-d503f-default-rtdb.asia-southeast1.firebasedatabase.app"
};

// Initialize Firebase
if (typeof firebase !== 'undefined' && typeof firebase.initializeApp === 'function') {
  firebase.initializeApp(firebaseConfig);
}

// Initialize services
const db       = (typeof firebase !== 'undefined' && typeof firebase.firestore === 'function') ? firebase.firestore() : window.firebase.firestore();
const auth     = (typeof firebase !== 'undefined' && typeof firebase.auth === 'function') ? firebase.auth() : window.firebase.auth();
const rtdb     = (typeof firebase !== 'undefined' && typeof firebase.database === 'function') ? firebase.database() : window.firebase.database();
const storage  = (typeof firebase !== 'undefined' && typeof firebase.storage === 'function') ? firebase.storage() : window.firebase.storage();
let analytics;
try {
  if (typeof firebase !== 'undefined' && typeof firebase.analytics === 'function') {
    analytics = firebase.analytics();
  }
} catch (e) {
  console.warn('[Firebase] Analytics not supported in this environment:', e.message);
}

// Enable offline persistence
if (db && typeof db.enablePersistence === 'function') {
  db.enablePersistence({ synchronizeTabs: true }).catch(err => {
    if (err.code === 'failed-precondition') {
      console.warn('Firestore persistence disabled (multiple tabs open).');
    } else if (err.code === 'unimplemented') {
      console.warn('Firestore persistence not supported in this browser.');
    }
  });
}

/**
 * Helper to wrap any promise in a timeout
 */
function promiseWithTimeout(promise, ms, timeoutErrorMsg = 'Operation timed out') {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(timeoutErrorMsg));
    }, ms);
    
    promise.then(
      res => {
        clearTimeout(timer);
        resolve(res);
      },
      err => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
window.promiseWithTimeout = promiseWithTimeout;

console.log('%c[GCUF] Firebase initialized ✓', 'color:#22c55e;font-weight:bold;');
