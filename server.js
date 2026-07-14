const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const knexLib = require('knex');

dotenv.config();

const path = require('path');

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: '2mb' }));

// Serve frontend files from this directory
app.use(express.static(path.join(__dirname, '.')));

const knex = knexLib({
  client: 'sqlite3',
  connection: {
    filename: path.join(__dirname, 'dev.sqlite3')
  },
  useNullAsDefault: true,
  pool: { min: 0, max: 10 }
});

function requireAuth(req, res, next) {
  // Simple placeholder (since original project uses client-side auth)
  // Replace later with JWT.
  const role = req.header('x-role');
  if (!role) return res.status(401).json({ error: 'Missing x-role header' });
  req.role = role;
  next();
}

// Ensure schema exists
async function ensureSchema() {
  const hasStudents = await knex.schema.hasTable('students');
  if (!hasStudents) {
    await knex.schema.createTable('students', (t) => {
      t.bigIncrements('id');
      t.string('roll').notNullable().unique();
      t.string('email').notNullable().unique();
      t.string('name').notNullable();
      t.string('dept').notNullable();
      t.string('sem').notNullable();
      t.string('password').notNullable();
      t.text('photos').notNullable().defaultTo('[]');
      t.text('face_descriptors').nullable().defaultTo('[]');
      t.string('admin_uid').nullable();
      t.string('admin_email').nullable();
      t.timestamp('registered_at').defaultTo(knex.fn.now());
    });
  } else {
    const hasAdminUid = await knex.schema.hasColumn('students', 'admin_uid');
    if (!hasAdminUid) {
      await knex.schema.alterTable('students', (t) => {
        t.string('admin_uid').nullable();
        t.string('admin_email').nullable();
      });
    }
    const hasDescriptors = await knex.schema.hasColumn('students', 'face_descriptors');
    if (!hasDescriptors) {
      await knex.schema.alterTable('students', (t) => {
        t.text('face_descriptors').nullable().defaultTo('[]');
      });
    }
  }

  const hasAttendance = await knex.schema.hasTable('attendance');
  if (!hasAttendance) {
    await knex.schema.createTable('attendance', (t) => {
      t.bigIncrements('id');
      t.bigInteger('student_id').notNullable();
      t.date('date').notNullable();
      t.string('time_in').notNullable();
      t.string('status').notNullable().defaultTo('Present');
      t.string('admin_uid').nullable();
      t.timestamp('created_at').defaultTo(knex.fn.now());

      t.foreign('student_id').references('students.id').onDelete('CASCADE');
      t.index(['student_id', 'date']);
    });
  } else {
    const hasAdminUid = await knex.schema.hasColumn('attendance', 'admin_uid');
    if (!hasAdminUid) {
      await knex.schema.alterTable('attendance', (t) => {
        t.string('admin_uid').nullable();
      });
    }
  }
}

const asyncHandler = fn => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

app.get('/health', asyncHandler(async (req, res) => {
  res.json({ ok: true });
}));

// Students
app.get('/api/students', asyncHandler(async (req, res) => {
  const search = (req.query.search || '').trim();
  const adminUid = (req.query.adminUid || '').trim();
  const q = knex('students').select('*').orderBy('id', 'desc');
  if (search) {
    q.whereRaw('(lower(name) like ? or lower(roll) like ?)', [`%${search.toLowerCase()}%`, `%${search.toLowerCase()}%`]);
  }
  if (adminUid) {
    q.where('admin_uid', adminUid);
  }
  const rows = await q;
  const processed = rows.map(r => {
    if (typeof r.photos === 'string') {
      try { r.photos = JSON.parse(r.photos); } catch (e) { r.photos = []; }
    }
    if (typeof r.face_descriptors === 'string') {
      try { r.face_descriptors = JSON.parse(r.face_descriptors); } catch (e) { r.face_descriptors = []; }
    }
    return r;
  });
  res.json(processed);
}));

app.post('/api/students', requireAuth, asyncHandler(async (req, res) => {
  // Admin-only for now
  if (req.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });

  const { name, roll, dept, sem, email, password, photos, adminUid, adminEmail } = req.body;
  if (!name || !roll || !dept || !sem || !email || !password) {
    return res.status(400).json({ error: 'Missing fields' });
  }

  const inserted = await knex('students')
    .insert({
      name,
      roll,
      dept,
      sem,
      email,
      password,
      photos: JSON.stringify(photos || []),
      admin_uid: adminUid || null,
      admin_email: adminEmail || null
    })
    .returning('*');

  let student = inserted[0];
  if (typeof student === 'number' || typeof student === 'string') {
    student = await knex('students').where({ id: student }).first();
  }
  if (student && typeof student.photos === 'string') {
    try {
      student.photos = JSON.parse(student.photos);
    } catch (e) {
      student.photos = [];
    }
  }

  res.status(201).json(student);
}));

app.delete('/api/students/:id', requireAuth, asyncHandler(async (req, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });

  const { id } = req.params;
  await knex('students').where({ id }).del();
  res.json({ ok: true });
}));

app.post('/api/students/:id', requireAuth, asyncHandler(async (req, res) => {
  if (req.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });

  const { id } = req.params;
  const updateData = { ...req.body };
  delete updateData.id;
  
  if (updateData.photos && typeof updateData.photos !== 'string') {
    updateData.photos = JSON.stringify(updateData.photos);
  }
  if (updateData.photoURLs) {
    if (typeof updateData.photoURLs !== 'string') {
      updateData.photos = JSON.stringify(updateData.photoURLs);
    } else {
      updateData.photos = updateData.photoURLs;
    }
    delete updateData.photoURLs;
  }
  
  if (updateData.faceDescriptors && typeof updateData.faceDescriptors !== 'string') {
    updateData.face_descriptors = JSON.stringify(updateData.faceDescriptors);
    delete updateData.faceDescriptors;
  }
  
  // Also translate camelCase properties from frontend to snake_case DB columns if needed
  if ('adminUid' in updateData) { updateData.admin_uid = updateData.adminUid; delete updateData.adminUid; }
  if ('adminEmail' in updateData) { updateData.admin_email = updateData.adminEmail; delete updateData.adminEmail; }

  // Remove any remaining invalid properties that are not in the SQLite table
  const validColumns = ['name', 'roll', 'dept', 'sem', 'email', 'password', 'photos', 'face_descriptors', 'admin_uid', 'admin_email', 'registered_at'];
  for (const key of Object.keys(updateData)) {
    if (!validColumns.includes(key)) {
      delete updateData[key];
    }
  }

  await knex('students').where({ id }).update(updateData);
  res.json({ ok: true });
}));

// Attendance
app.post('/api/attendance', asyncHandler(async (req, res) => {
  // In real project, protect with admin session/JWT
  const { studentId, date, timeIn, status, adminUid } = req.body;
  if (!studentId || !date || !timeIn) return res.status(400).json({ error: 'Missing fields' });

  let resolvedAdminUid = adminUid;
  if (!resolvedAdminUid) {
    const student = await knex('students').where({ id: studentId }).first();
    if (student) {
      resolvedAdminUid = student.admin_uid;
    }
  }

  const inserted = await knex('attendance')
    .insert({
      student_id: studentId,
      date,
      time_in: timeIn,
      status: status || 'Present',
      admin_uid: resolvedAdminUid || null
    })
    .returning('*');

  let record = inserted[0];
  if (typeof record === 'number' || typeof record === 'string') {
    record = await knex('attendance').where({ id: record }).first();
  }

  res.status(201).json(record);
}));

app.get('/api/attendance', asyncHandler(async (req, res) => {
  const date = req.query.date;
  const adminUid = req.query.adminUid;
  if (!date) return res.status(400).json({ error: 'Missing date query param' });

  const q = knex('attendance')
    .select(
      'attendance.*',
      'students.name',
      'students.roll'
    )
    .join('students', 'attendance.student_id', 'students.id')
    .where('attendance.date', date)
    .orderBy('attendance.id', 'desc');

  if (adminUid) {
    q.where('attendance.admin_uid', adminUid);
  }

  const rows = await q;
  res.json(rows);
}));

app.get('/api/attendance/student/:studentId', asyncHandler(async (req, res) => {
  const { studentId } = req.params;
  const rows = await knex('attendance')
    .select('attendance.*', 'students.name', 'students.roll', 'students.dept')
    .join('students', 'attendance.student_id', 'students.id')
    .where({ 'attendance.student_id': studentId })
    .orderBy('attendance.id', 'desc');
  res.json(rows);
}));

// Clear all data
app.delete('/api/clear-all', asyncHandler(async (req, res) => {
  await knex('attendance').del();
  await knex('students').del();
  console.log('[server] All attendance and student data cleared.');
  res.json({ ok: true, message: 'All data cleared successfully' });
}));

// Global error handler — always returns JSON
app.use((err, req, res, next) => {
  console.error(err);
  if (err.message && err.message.includes('UNIQUE constraint failed')) {
    let msg = 'Database constraint error: Unique value required.';
    if (err.message.includes('students.email')) {
      msg = 'This email address is already registered.';
    } else if (err.message.includes('students.roll')) {
      msg = 'This roll number is already registered.';
    }
    return res.status(409).json({ error: msg });
  }
  res.status(500).json({ error: err.message || 'Internal server error' });
});

const PORT = process.env.PORT || 3001;
ensureSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server listening on http://localhost:${PORT}`);
      console.log(`Open your browser at: http://localhost:${PORT}`);
    });
  })
  .catch((e) => {
    console.error('Schema/init failed:', e);
    process.exit(1);
  });

