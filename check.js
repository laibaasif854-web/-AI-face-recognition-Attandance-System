const knexLib = require('knex');
const path = require('path');
const knex = knexLib({
  client: 'sqlite3',
  connection: { filename: path.join(__dirname, 'dev.sqlite3') },
  useNullAsDefault: true
});

async function run() {
  await knex('attendance').insert({
    student_id: 6,
    date: '2026-06-15',
    time_in: '01:30 PM',
    status: 'Present',
    admin_uid: 'mock-admin-uid'
  });
  console.log("Inserted for Ali");
  process.exit(0);
}
run();
