// =============================================
// CONVOC — Database Seed Script
// database/seed.js
// Run: node database/seed.js
// =============================================

require('dotenv').config();
const { initializeDatabase, seedDefaultData } = require('./db');

console.log('🌱 Starting database seed...');
initializeDatabase();
seedDefaultData();
console.log('✅ Seeding complete!');
process.exit(0);
