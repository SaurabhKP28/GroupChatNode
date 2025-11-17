const { sequelize, testConnection } = require('../config/database');
require('../models/associations'); // Load models

async function setupDatabase() {
  try {
    console.log('🔄 Setting up database...');
    
    // Test connection
    const connected = await testConnection();
    if (!connected) {
      console.error('❌ Database connection failed');
      process.exit(1);
    }

    // Sync database (create tables)
    await sequelize.sync({ force: false });
    console.log('✅ Database tables created/synchronized');

    console.log('🎉 Database setup completed successfully!');
    process.exit(0);
  } catch (error) {
    console.error('❌ Database setup failed:', error);
    process.exit(1);
  }
}

setupDatabase();