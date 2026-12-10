// =============================================
// CONVOC — Database Reset Script
// database/reset.js
// Run: node database/reset.js
// WARNING: Deletes all data and recreates DB!
// =============================================

require('dotenv').config();
const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.DB_PATH || './database/convoc.db';
const fullPath = path.resolve(DB_PATH);

if (fs.existsSync(fullPath)) {
  fs.unlinkSync(fullPath);
  console.log('🗑️  Old database deleted.');
}

const { initializeDatabase, seedDefaultData } = require('./db');
initializeDatabase();
seedDefaultData();
console.log('✅ Database reset and re-seeded successfully!');
process.exit(0);
