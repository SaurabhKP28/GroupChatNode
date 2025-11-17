const User = require('./User');
const Group = require('./Group');
const GroupMember = require('./GroupMember');
const Message = require('./Message');
const ArchivedMessage = require('./ArchivedMessage');

// User associations
User.hasMany(Group, { foreignKey: 'adminId', as: 'AdminGroups' });
User.belongsToMany(Group, { through: GroupMember, foreignKey: 'userId', as: 'Groups' });
User.hasMany(Message, { foreignKey: 'senderId', as: 'Messages' });

// Group associations
Group.belongsTo(User, { foreignKey: 'adminId', as: 'Admin' });
Group.belongsToMany(User, { through: GroupMember, foreignKey: 'groupId', as: 'Members' });
Group.hasMany(Message, { foreignKey: 'groupId', as: 'Messages' });

// GroupMember associations
GroupMember.belongsTo(User, { foreignKey: 'userId' });
GroupMember.belongsTo(Group, { foreignKey: 'groupId' });

// Message associations
Message.belongsTo(User, { foreignKey: 'senderId', as: 'Sender' });
Message.belongsTo(Group, { foreignKey: 'groupId', as: 'Group' });

module.exports = {
  User,
  Group,
  GroupMember,
  Message,
  ArchivedMessage
};