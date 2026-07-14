const knex = require('knex')({
  client: 'sqlite3',
  connection: { filename: './database.sqlite' },
  useNullAsDefault: true
});

async function run() {
  const schema = await knex.raw("SELECT sql FROM sqlite_master WHERE name='attendance'");
  console.log('Schema:', schema);
  process.exit(0);
}
run();
