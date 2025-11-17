const { Sequelize } = require('sequelize');

// Database configuration - MySQL only
const sequelize = new Sequelize(
  process.env.DB_NAME || 'groupchat_db',
  process.env.DB_USER || 'root',
  process.env.DB_PASSWORD || '',
  {
    host: process.env.DB_HOST || 'localhost',
    dialect: 'mysql',
    port: process.env.DB_PORT || 3306,
    logging:false,
    pool: {
      max: 5,
      min: 0,
      acquire: 30000,
      idle: 10000
    },
    define: {
      timestamps: true,
      underscored: false,
      freezeTableName: false
    }
  }
);

// Test database connection
const testConnection = async () => {
  try {
    await sequelize.authenticate();
    console.log('✅ MySQL database connection established successfully.');
    return true;
  } catch (error) {
    console.error('❌ Unable to connect to MySQL database:', error.message);
    console.log('💡 Make sure MySQL is running and database credentials are correct.');
    return false;
  }
};

module.exports = { sequelize, testConnection, Sequelize };