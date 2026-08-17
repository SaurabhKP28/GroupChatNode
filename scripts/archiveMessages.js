const cron = require('node-cron');
const { Message, ArchivedMessage } = require('../models/associations');
const { Op } = require('sequelize');

// Archive messages older than 1 day
const archiveOldMessages = async () => {
  try {
    //console.log('🗄️  Starting message archiving process...');
    
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    
    // Find messages older than 1 day
    const oldMessages = await Message.findAll({
      where: {
        createdAt: {
          [Op.lt]: oneDayAgo
        }
      }
    });

    if (oldMessages.length === 0) {
      console.log('✅ No messages to archive');
      return;
    }

    // Prepare data for archiving
    const archiveData = oldMessages.map(msg => ({
      originalId: msg.id,
      groupId: msg.groupId,
      senderId: msg.senderId,
      message: msg.message,
      messageType: msg.messageType,
      fileUrl: msg.fileUrl,
      fileName: msg.fileName,
      fileSize: msg.fileSize,
      originalCreatedAt: msg.createdAt
    }));

    // Insert into archived_messages
    await ArchivedMessage.bulkCreate(archiveData);

    // Delete from messages table
    const deletedCount = await Message.destroy({
      where: {
        id: oldMessages.map(msg => msg.id)
      }
    });

    console.log(`✅ Archived and deleted ${deletedCount} old messages`);
  } catch (error) {
    console.error('❌ Error archiving messages:', error);
  }
};

// Run every night at 2 AM
const scheduleArchiving = () => {
  cron.schedule('0 2 * * *', () => {
    console.log('🕐 Running scheduled message archiving...');
    archiveOldMessages();
  }, {
    scheduled: true,
    timezone: "UTC"
  });
  
  //console.log('📅 Message archiving cron job scheduled for 2 AM daily');
};

module.exports = {
  archiveOldMessages,
  scheduleArchiving
};