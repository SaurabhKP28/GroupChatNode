const path = require('path');
const fs = require('fs');
const { User, Group, GroupMember, Message } = require('../models/associations');
const { Op } = require('sequelize');

const sendMessage = async (req, res) => {
  try {
    const { groupId, message, messageType = 'user' } = req.body;
    const senderId = req.user.userId;

    if (!groupId || !message) {
      return res.status(400).json({ error: 'Group ID and message are required' });
    }

    // Check if user is member of the group
    const membership = await GroupMember.findOne({
      where: { 
        groupId, 
        userId: senderId,
        isActive: true
      }
    });

    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of this group' });
    }

    // Create message
    const newMessage = await Message.create({
      groupId,
      senderId,
      message,
      messageType
    });

    // Get sender info
    const sender = await User.findByPk(senderId, {
      attributes: ['id', 'name']
    });

    res.status(201).json({
      message: 'Message sent successfully',
      data: {
        id: newMessage.id,
        message: newMessage.message,
        messageType: newMessage.messageType,
        createdAt: newMessage.createdAt,
        sender: {
          id: sender.id,
          name: sender.name
        },
        lastMessage: {
          text: newMessage.message,
          senderName: sender.name,
          timestamp: newMessage.createdAt
        }
      }
    });
  } catch (error) {
    console.error('Send message error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const getGroupMessages = async (req, res) => {
  try {
    const { groupId } = req.params;
    const userId = req.user.userId;
    const { lastMessageId, limit = 50 } = req.query;

    // Check if user is member of the group
    const membership = await GroupMember.findOne({
      where: { 
        groupId, 
        userId,
        isActive: true
      }
    });

    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of this group' });
    }

    // Build query conditions
    const whereClause = { groupId };
    if (lastMessageId) {
      whereClause.id = { [Op.gt]: lastMessageId };
    }


    // Get messages
    const messages = await Message.findAll({
      where: whereClause,
      include: [{
        model: User,
        as: 'Sender',
        attributes: ['id', 'name'],
        required: false // Allow null for system messages
      }],
      order: [['createdAt', 'ASC']],
      limit: parseInt(limit)
    });



    const formattedMessages = messages.map(msg => ({
      id: msg.id,
      message: msg.message,
      messageType: msg.messageType,
      fileUrl: msg.fileUrl,
      fileName: msg.fileName,
      fileSize: msg.fileSize,
      isDeleted: msg.isDeleted,
      createdAt: msg.createdAt,
      sender: msg.Sender ? {
        id: msg.Sender.id,
        name: msg.Sender.name
      } : null
    }));

    res.json({ messages: formattedMessages });
  } catch (error) {
    console.error('Get group messages error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const uploadFile = async (req, res) => {
  try {
    const { groupId } = req.body;
    const senderId = req.user.userId;

    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    if (!groupId) {
      return res.status(400).json({ error: 'Group ID is required' });
    }

    // Check if user is member of the group
    const membership = await GroupMember.findOne({
      where: { 
        groupId, 
        userId: senderId,
        isActive: true
      }
    });

    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of this group' });
    }

    // Create file message
    const fileMessage = await Message.create({
      groupId,
      senderId,
      message: `Shared a file: ${req.file.originalname}`,
      messageType: 'file',
      fileUrl: `/uploads/${req.file.filename}`,
      fileName: req.file.originalname,
      fileSize: req.file.size
    });

    // Get sender info
    const sender = await User.findByPk(senderId, {
      attributes: ['id', 'name']
    });

    res.status(201).json({
      message: 'File uploaded successfully',
      data: {
        id: fileMessage.id,
        message: fileMessage.message,
        messageType: fileMessage.messageType,
        fileUrl: fileMessage.fileUrl,
        fileName: fileMessage.fileName,
        fileSize: fileMessage.fileSize,
        isDeleted: fileMessage.isDeleted,
        createdAt: fileMessage.createdAt,
        sender: {
          id: sender.id,
          name: sender.name
        },
        lastMessage: {
          text: `📎 ${req.file.originalname}`,
          senderName: sender.name,
          timestamp: fileMessage.createdAt
        }
      }
    });
  } catch (error) {
    console.error('Upload file error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const userId = req.user.userId;

    // Find the message
    const message = await Message.findByPk(messageId, {
      include: [{
        model: Group,
        as: 'Group'
      }]
    });

    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    // Check if message is already deleted
    if (message.isDeleted) {
      return res.status(400).json({ error: 'Message is already deleted' });
    }

    // Check if user is the sender or an admin of the group
    const membership = await GroupMember.findOne({
      where: {
        groupId: message.groupId,
        userId: userId,
        isActive: true
      }
    });

    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of this group' });
    }

    // Permission check: sender can delete own messages, admins can delete any message
    const canDelete = message.senderId === userId || membership.isAdmin;
    if (!canDelete) {
      return res.status(403).json({ error: 'You can only delete your own messages or be an admin to delete any message' });
    }

    // Get user info for system message
    const user = await User.findByPk(userId, {
      attributes: ['id', 'name']
    });

    // If it's a file message, delete the file from filesystem
    if (message.messageType === 'file' && message.fileUrl) {
      const filePath = path.join(__dirname, '..', 'public', message.fileUrl);
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
          console.log('File deleted from filesystem:', filePath);
        } catch (fileError) {
          console.error('Error deleting file from filesystem:', fileError);
          // Continue with message deletion even if file deletion fails
        }
      }
    }

    // Update message to show as deleted
    const originalMessage = message.message;
    const originalMessageType = message.messageType;
    
    await message.update({ 
      isDeleted: true,
      message: originalMessageType === 'file' ? 
        `This file was deleted by ${user.name}` : 
        `This message was deleted by ${user.name}`,
      messageType: 'system',
      fileUrl: null,
      fileName: null,
      fileSize: null
    });

    res.json({
      message: 'Message deleted successfully',
      messageId: message.id,
      groupId: message.groupId,
      deletedBy: user.name,
      newMessage: originalMessageType === 'file' ? 
        `This file was deleted by ${user.name}` : 
        `This message was deleted by ${user.name}`,
      originalMessageType: originalMessageType
    });
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  sendMessage,
  getGroupMessages,
  uploadFile,
  deleteMessage
};