const authRoutes = require('./authRoutes');
const groupRoutes = require('./groupRoutes');
const messageRoutes = require('./messageRoutes');

const setupRoutes = (app) => {
    // API Routes
    app.use('/api/auth', authRoutes);
    app.use('/api/groups', groupRoutes);
    app.use('/api/messages', messageRoutes);
    
    console.log('📡 API routes configured');
};

module.exports = setupRoutes;