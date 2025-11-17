const express = require('express');
const authenticateToken = require('../middleware/auth');
const upload = require('../middleware/upload');
const { sendMessage, getGroupMessages, uploadFile, deleteMessage } = require('../controllers/messageController');

const router = express.Router();

router.post('/', authenticateToken, sendMessage);
router.get('/:groupId', authenticateToken, getGroupMessages);
router.post('/upload', authenticateToken, upload.single('file'), uploadFile);
router.delete('/:messageId', authenticateToken, deleteMessage);

module.exports = router;