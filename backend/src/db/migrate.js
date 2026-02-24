'use strict';

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('./index');

async function migrate() {
  const client = await pool.connect();
  try {
    const migrationFile = path.join(__dirname, 'migrations', '001_init.sql');
    const sql = fs.readFileSync(migrationFile, 'utf8');
    console.log('Running migration: 001_init.sql');
    await client.query(sql);
    console.log('Migration completed successfully.');
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
