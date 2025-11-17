require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');

const { sequelize, testConnection } = require('./config/database');
const { scheduleArchiving } = require('./scripts/archiveMessages');
const { socketAuth, handleConnection } = require('./sockets');
const setupRoutes = require('./routes');
const gracefulShutdown = require('./utils/shutdown');
const { protectRoute } = require('./middleware/routeProtection');

// Import models to ensure associations are loaded
require('./models/associations');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// Setup API routes
setupRoutes(app);

// Routes
app.get('/', (req, res) => {
    res.redirect('/signup.html');
});

app.get('/signup.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'signup.html'));
});

app.get('/login.html', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/chat.html', protectRoute, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'chat.html'));
});

// Socket.IO setup
io.use(socketAuth);
io.on('connection', handleConnection(io));

// Health check
app.get('/health', (req, res) => {
    res.json({
        status: 'OK',
        timestamp: new Date().toISOString(),
        database: sequelize.getDialect()
    });
});

// Start server
async function startServer() {
    try {
        const connected = await testConnection();
        if (!connected) {
            process.exit(1);
        }

        await sequelize.sync({ alter: true });

        scheduleArchiving();

        const PORT = process.env.PORT || 3000;
        server.listen(PORT, () => {
            console.log(`🚀 Server running on http://localhost:${PORT}`);
        });
    } catch (err) {
        console.error('❌ Server startup failed:', err.message);
        process.exit(1);
    }
}

// Graceful shutdown
gracefulShutdown(server, sequelize);

startServer();
