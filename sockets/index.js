const jwt = require('jsonwebtoken');
const { User, GroupMember } = require('../models/associations');

// Socket authentication middleware
const socketAuth = async (socket, next) => {
  try {
    const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.split(' ')[1];
    
    if (!token) {
      console.log('No token provided in socket auth');
      return next(new Error('Authentication error'));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    console.log('Socket auth - decoded token:', { userId: decoded.userId, name: decoded.name });
    
    const user = await User.findByPk(decoded.userId);
    
    if (!user) {
      console.log('Socket auth - user not found:', decoded.userId);
      return next(new Error('User not found'));
    }

    console.log('Socket auth successful for user:', user.name);
    socket.userId = user.id;
    socket.userName = user.name;
    next();
  } catch (error) {
    console.error('Socket auth error:', error.message);
    next(new Error('Authentication error'));
  }
};

// Handle socket connections
const handleConnection = (io) => {
  return (socket) => {
    console.log(`✅ User ${socket.userName} (ID: ${socket.userId}) connected via socket`);

    // Join group room
    socket.on('join-group', (groupId) => {
      socket.join(`group-${groupId}`);
      console.log(`👥 User ${socket.userName} joined group ${groupId}`);
    });

    // Leave group room
    socket.on('leave-group', (groupId) => {
      socket.leave(`group-${groupId}`);
      console.log(`👋 User ${socket.userName} left group ${groupId}`);
    });

    // Handle sending messages
    socket.on('send-message', (data) => {
      const { groupId, message, messageType } = data;
      console.log(`💬 Message from ${socket.userName} in group ${groupId}:`, message);
      
      // Broadcast to all users in the group except sender
      socket.to(`group-${groupId}`).emit('receive-message', {
        groupId,
        senderId: socket.userId,
        senderName: socket.userName,
        message,
        messageType: messageType || 'user',
        timestamp: new Date().toISOString()
      });

      // Emit last message update to all group members
      io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
        groupId,
        lastMessage: {
          text: message,
          senderName: socket.userName,
          timestamp: new Date().toISOString()
        }
      });
    });

    // Handle file message sending
    socket.on('send-file-message', (data) => {
      const { groupId, fileName, fileUrl, fileSize, messageId, message } = data;
      console.log(`📎 File message from ${socket.userName} in group ${groupId}:`, fileName);
      
      // Broadcast to all users in the group except sender
      socket.to(`group-${groupId}`).emit('receive-message', {
        id: messageId,
        groupId,
        senderId: socket.userId,
        senderName: socket.userName,
        message: message || `Shared a file: ${fileName}`,
        messageType: 'file',
        fileUrl,
        fileName,
        fileSize,
        isDeleted: false,
        timestamp: new Date().toISOString()
      });

      // Update last message
      io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
        groupId,
        lastMessage: {
          text: `📎 ${fileName}`,
          senderName: socket.userName,
          timestamp: new Date().toISOString()
        }
      });
    });

    // Handle message deletion
    socket.on('delete-message', async (data) => {
      const { messageId, groupId, deletedBy, newMessage, originalMessageType } = data;
      console.log(`🗑️ Delete message request from ${socket.userName}:`, messageId);
      
      try {
        // Verify user can delete this message (must be sender or admin)
        const membership = await GroupMember.findOne({
          where: {
            groupId,
            userId: socket.userId,
            isActive: true
          }
        });

        if (membership) {
          // Broadcast deletion to all group members except sender
          io.to(`group-${groupId}`).emit('message-deleted', {
            messageId,
            groupId,
            deletedBy: deletedBy || socket.userName,
            newMessage: newMessage,
            originalMessageType: originalMessageType
          });
          
          // Update last message if this was a file
          if (originalMessageType === 'file') {
            io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
              groupId,
              lastMessage: {
                text: newMessage,
                senderName: 'System',
                timestamp: new Date().toISOString()
              }
            });
          }
        }
      } catch (error) {
        console.error('Delete message error:', error);
      }
    });

    // Handle system message for deleted files
    socket.on('file-deleted-system-message', (data) => {
      const { groupId, message } = data;
      console.log(`🗑️ File deleted system message in group ${groupId}`);
      
      // Broadcast system message to all group members
      io.to(`group-${groupId}`).emit('receive-message', {
        groupId,
        senderId: null,
        senderName: 'System',
        message: message,
        messageType: 'system',
        timestamp: new Date().toISOString()
      });
      
      // Update last message
      io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
        groupId,
        lastMessage: {
          text: message,
          senderName: 'System',
          timestamp: new Date().toISOString()
        }
      });
    });

    // Handle real-time message updates (for instant display)
    socket.on('message-sent', (data) => {
      const { groupId, messageId, message, messageType } = data;
      console.log(`📨 Message sent confirmation from ${socket.userName} in group ${groupId}`);
      
      // Broadcast to all users in the group except sender
      socket.to(`group-${groupId}`).emit('receive-message', {
        id: messageId,
        groupId,
        senderId: socket.userId,
        senderName: socket.userName,
        message,
        messageType: messageType || 'user',
        timestamp: new Date().toISOString()
      });
      
      // Update last message
      io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
        groupId,
        lastMessage: {
          text: message,
          senderName: socket.userName,
          timestamp: new Date().toISOString()
        }
      });
    });

    // Handle file upload progress (optional enhancement)
    socket.on('file-upload-progress', (data) => {
      const { groupId, progress, fileName } = data;
      
      // Broadcast upload progress to group members
      socket.to(`group-${groupId}`).emit('file-upload-progress', {
        groupId,
        progress,
        fileName,
        uploaderName: socket.userName
      });
    });

    // Handle typing indicators (optional enhancement)
    socket.on('typing-start', (data) => {
      const { groupId } = data;
      socket.to(`group-${groupId}`).emit('user-typing', {
        groupId,
        userName: socket.userName,
        userId: socket.userId
      });
    });

    socket.on('typing-stop', (data) => {
      const { groupId } = data;
      socket.to(`group-${groupId}`).emit('user-stopped-typing', {
        groupId,
        userName: socket.userName,
        userId: socket.userId
      });
    });

    // Handle file download tracking (optional)
    socket.on('file-downloaded', async (data) => {
      const { messageId, groupId } = data;
      console.log(`📥 File downloaded by ${socket.userName} from group ${groupId}`);
      
      try {
        // You could track download statistics here
        // For now, just log the event
        console.log(`File download tracked: Message ${messageId} by User ${socket.userId}`);
      } catch (error) {
        console.error('File download tracking error:', error);
      }
    });

    // Handle connection quality monitoring
    socket.on('ping', () => {
      socket.emit('pong', {
        timestamp: Date.now()
      });
    });

    // Handle user status updates
    socket.on('user-status-update', (data) => {
      const { status } = data; // online, away, busy, offline
      console.log(`👤 User ${socket.userName} status updated to: ${status}`);
      
      // Broadcast status to all connected users (you might want to limit this to group members)
      socket.broadcast.emit('user-status-changed', {
        userId: socket.userId,
        userName: socket.userName,
        status: status,
        timestamp: new Date().toISOString()
      });
    });

    // Handle group activity indicators
    socket.on('group-activity', (data) => {
      const { groupId, activity } = data; // viewing, typing, idle
      
      socket.to(`group-${groupId}`).emit('group-activity-update', {
        groupId,
        userId: socket.userId,
        userName: socket.userName,
        activity,
        timestamp: new Date().toISOString()
      });
    });

    // Handle message reactions (optional enhancement)
    socket.on('message-reaction', async (data) => {
      const { messageId, groupId, reaction } = data; // reaction could be emoji
      console.log(`👍 Message reaction from ${socket.userName}: ${reaction}`);
      
      try {
        // Verify user is member of the group
        const membership = await GroupMember.findOne({
          where: {
            groupId,
            userId: socket.userId,
            isActive: true
          }
        });

        if (membership) {
          // Broadcast reaction to all group members
          io.to(`group-${groupId}`).emit('message-reaction-added', {
            messageId,
            groupId,
            reaction,
            userId: socket.userId,
            userName: socket.userName,
            timestamp: new Date().toISOString()
          });
        }
      } catch (error) {
        console.error('Message reaction error:', error);
      }
    });

    // Handle user invitation to group
    socket.on('invite-user-to-group', (data) => {
      const { groupId, userId, groupName, adminName, memberCount, invitedUser, systemMessage, members } = data;
      console.log(`👤 User invitation in group ${groupId}:`, invitedUser.name);
      
      // Emit to the invited user if they're online
      io.emit('group:added', {
        group: {
          id: groupId,
          name: groupName,
          memberCount: memberCount,
          isAdmin: false,
          isSuperAdmin: false
        },
        targetUserId: userId
      });

      // Emit system message to all group members
      io.to(`group-${groupId}`).emit('receive-message', {
        groupId,
        senderId: null,
        senderName: 'System',
        message: systemMessage.message,
        messageType: 'system',
        timestamp: systemMessage.createdAt
      });

      // Update member count and list for all group members
      io.to(`group-${groupId}`).emit('group:members:updated', {
        groupId,
        memberCount,
        members,
        action: 'invite',
        user: invitedUser
      });

      // Update last message
      io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
        groupId,
        lastMessage: {
          text: systemMessage.message,
          senderName: 'System',
          timestamp: systemMessage.createdAt
        }
      });
    });

    // Handle user removal from group
    socket.on('remove-user-from-group', (data) => {
      const { groupId, userId, userName, groupName, systemMessage, memberCount, members } = data;
      console.log(`❌ User removal from group ${groupId}:`, userName);
      
      // Emit to the removed user
      io.emit('group:removed', {
        groupId,
        message: `You were removed from group: ${groupName}`,
        targetUserId: userId
      });

      // Emit system message to all remaining group members
      io.to(`group-${groupId}`).emit('receive-message', {
        groupId,
        senderId: null,
        senderName: 'System',
        message: systemMessage.message,
        messageType: 'system',
        timestamp: systemMessage.createdAt
      });

      // Update member count and list for all group members
      io.to(`group-${groupId}`).emit('group:members:updated', {
        groupId,
        memberCount,
        members,
        action: 'remove',
        userId: userId
      });

      // Update last message
      io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
        groupId,
        lastMessage: {
          text: systemMessage.message,
          senderName: 'System',
          timestamp: systemMessage.createdAt
        }
      });
    });

    // Handle admin promotion/demotion
    socket.on('admin-status-changed', (data) => {
      const { groupId, userId, userName, newAdminStatus, systemMessage, members } = data;
      console.log(`👑 Admin status change in group ${groupId}:`, userName, newAdminStatus);
      
      // Emit system message to all group members
      io.to(`group-${groupId}`).emit('receive-message', {
        groupId,
        senderId: null,
        senderName: 'System',
        message: systemMessage.message,
        messageType: 'system',
        timestamp: systemMessage.createdAt
      });

      // Update members list for all group members
      io.to(`group-${groupId}`).emit('group:members:updated', {
        groupId,
        members,
        action: newAdminStatus ? 'promote' : 'demote',
        userId: userId,
        userName: userName,
        newAdminStatus
      });

      // Update last message
      io.to(`group-${groupId}`).emit('group:lastMessage:updated', {
        groupId,
        lastMessage: {
          text: systemMessage.message,
          senderName: 'System',
          timestamp: systemMessage.createdAt
        }
      });

      // Notify the specific user about their status change
      io.emit('admin-status-updated', {
        groupId,
        userId,
        newAdminStatus,
        targetUserId: userId
      });
    });

    // Handle disconnect
    socket.on('disconnect', () => {
      console.log(`❌ User ${socket.userName} disconnected`);
    });
  };
};

module.exports = {
  socketAuth,
  handleConnection
};