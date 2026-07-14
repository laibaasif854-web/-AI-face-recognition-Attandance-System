const knex = require('knex')({
  client: 'sqlite3',
  connection: { filename: './dev.sqlite3' },
  useNullAsDefault: true
});

async function run() {
  await knex.schema.dropTableIfExists('attendance');
  console.log('Dropped attendance table from dev.sqlite3');
  process.exit(0);
}
run();
