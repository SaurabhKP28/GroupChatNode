const { User, Group, GroupMember, Message } = require('../models/associations');
const { Op } = require('sequelize');

const createGroup = async (req, res) => {
  try {
    const { name, description } = req.body;
    const adminId = req.user.userId;

    console.log('Create group request:', { name, description, adminId });

    if (!name) {
      return res.status(400).json({ error: 'Group name is required' });
    }

    if (!adminId) {
      return res.status(401).json({ error: 'User authentication required' });
    }

    // Create group
    const group = await Group.create({
      name,
      description,
      adminId
    });

    console.log('Group created:', group.id);

    // Add creator as admin member
    await GroupMember.create({
      groupId: group.id,
      userId: adminId,
      isAdmin: true
    });

    console.log('Creator added as admin member');

    // Create system message
    await Message.create({
      groupId: group.id,
      senderId: null,
      message: `Group "${name}" was created`,
      messageType: 'system'
    });

    console.log('System message created');

    res.status(201).json({
      message: 'Group created successfully',
      group: {
        id: group.id,
        name: group.name,
        description: group.description,
        isAdmin: true,
        isSuperAdmin: true,
        memberCount: 1
      }
    });
  } catch (error) {
    console.error('Create group error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const getUserGroups = async (req, res) => {
  try {
    const userId = req.user.userId;

    const userGroups = await GroupMember.findAll({
      where: {
        userId: userId,
        isActive: true
      },
      include: [{
        model: Group,
        where: { isActive: true },
        include: [{
          model: User,
          as: 'Admin',
          attributes: ['id', 'name']
        }]
      }],
      order: [['createdAt', 'DESC']]
    });

    const groupsData = await Promise.all(userGroups.map(async (member) => {
      const group = member.Group;
      
      // Get member count
      const memberCount = await GroupMember.count({
        where: {
          groupId: group.id,
          isActive: true
        }
      });

      // Get last message
      const lastMessage = await Message.findOne({
        where: { groupId: group.id },
        include: [{
          model: User,
          as: 'Sender',
          attributes: ['name'],
          required: false
        }],
        order: [['createdAt', 'DESC']]
      });

      return {
        id: group.id,
        name: group.name,
        description: group.description,
        isAdmin: member.isAdmin,
        isSuperAdmin: group.adminId === userId, // Check if user is the original creator
        memberCount: memberCount,
        adminName: group.Admin.name,
        joinedAt: member.joinedAt,
        lastMessage: lastMessage ? {
          text: lastMessage.message,
          senderName: lastMessage.Sender ? lastMessage.Sender.name : 'System',
          timestamp: lastMessage.createdAt
        } : null
      };
    }));

    res.json({ groups: groupsData });
  } catch (error) {
    console.error('Get user groups error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const getGroupMembers = async (req, res) => {
  try {
    const { groupId } = req.params;
    const userId = req.user.userId;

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

    // Get group info to identify super admin
    const group = await Group.findByPk(groupId);
    if (!group) {
      return res.status(404).json({ error: 'Group not found' });
    }

    // Get all group members
    const members = await GroupMember.findAll({
      where: {
        groupId,
        isActive: true
      },
      include: [{
        model: User,
        attributes: ['id', 'name', 'email', 'mobile']
      }],
      order: [['isAdmin', 'DESC'], ['joinedAt', 'ASC']]
    });

    const membersData = members.map(member => ({
      id: member.User.id,
      name: member.User.name,
      email: member.User.email,
      mobile: member.User.mobile,
      isAdmin: member.isAdmin,
      isSuperAdmin: member.User.id === group.adminId, // Original creator
      joinedAt: member.joinedAt
    }));

    res.json({ 
      members: membersData,
      superAdminId: group.adminId,
      currentUserId: userId
    });
  } catch (error) {
    console.error('Get group members error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const searchUsers = async (req, res) => {
  try {
    const { query, groupId } = req.query;

    if (!query || query.length < 2) {
      return res.json({ users: [] });
    }

    // Get existing group members
    const existingMembers = await GroupMember.findAll({
      where: {
        groupId,
        isActive: true
      },
      attributes: ['userId']
    });

    const existingUserIds = existingMembers.map(member => member.userId);

    // Search users not in the group
    const users = await User.findAll({
      where: {
        id: { [Op.notIn]: existingUserIds },
        [Op.or]: [
          { name: { [Op.like]: `%${query}%` } },
          { email: { [Op.like]: `%${query}%` } },
          { mobile: { [Op.like]: `%${query}%` } }
        ]
      },
      attributes: ['id', 'name', 'email', 'mobile'],
      limit: 10
    });

    res.json({ users });
  } catch (error) {
    console.error('Search users error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const inviteToGroup = async (req, res) => {
  try {
    const { groupId, userId } = req.body;
    const adminId = req.user.userId;

    if (!groupId || !userId) {
      return res.status(400).json({ error: 'Group ID and User ID are required' });
    }

    // Check if requester is admin of the group
    const adminMembership = await GroupMember.findOne({
      where: {
        groupId,
        userId: adminId,
        isAdmin: true,
        isActive: true
      }
    });

    if (!adminMembership) {
      return res.status(403).json({ error: 'Only group admins can invite users' });
    }

    // Check if group exists
    const group = await Group.findByPk(groupId);
    if (!group) {
      return res.status(404).json({ error: 'Group not found' });
    }

    // Check if user exists
    const user = await User.findByPk(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Check if user is already an active member
    const existingMembership = await GroupMember.findOne({
      where: {
        groupId,
        userId
      }
    });

    if (existingMembership && existingMembership.isActive) {
      return res.status(400).json({ error: 'User is already a member of this group' });
    }

    // If user was previously removed, reactivate membership
    if (existingMembership && !existingMembership.isActive) {
      await existingMembership.update({
        isActive: true,
        isAdmin: false,
        joinedAt: new Date()
      });
    } else {
      // Add user to group as new member
      await GroupMember.create({
        groupId,
        userId,
        isAdmin: false
      });
    }

    // Create system message
    const admin = await User.findByPk(adminId);
    const systemMessage = await Message.create({
      groupId,
      senderId: null,
      message: `${user.name} was added to the group by ${admin.name}`,
      messageType: 'system'
    });

    // Get updated member count
    const memberCount = await GroupMember.count({
      where: {
        groupId,
        isActive: true
      }
    });

    // Get updated members list
    const updatedMembers = await GroupMember.findAll({
      where: {
        groupId,
        isActive: true
      },
      include: [{
        model: User,
        attributes: ['id', 'name', 'email', 'mobile']
      }],
      order: [['isAdmin', 'DESC'], ['joinedAt', 'ASC']]
    });

    const membersData = updatedMembers.map(member => ({
      id: member.User.id,
      name: member.User.name,
      email: member.User.email,
      mobile: member.User.mobile,
      isAdmin: member.isAdmin,
      isSuperAdmin: member.User.id === group.adminId,
      joinedAt: member.joinedAt
    }));

    res.json({
      message: 'User invited successfully',
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        isAdmin: false,
        isSuperAdmin: false
      },
      memberCount,
      members: membersData,
      systemMessage: {
        id: systemMessage.id,
        message: systemMessage.message,
        messageType: systemMessage.messageType,
        createdAt: systemMessage.createdAt
      }
    });
  } catch (error) {
    console.error('Invite to group error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const removeFromGroup = async (req, res) => {
  try {
    const { groupId, userId } = req.params;
    const adminId = req.user.userId;

    // Fetch group info first
    const group = await Group.findByPk(groupId);
    if (!group) {
      return res.status(404).json({ error: 'Group not found' });
    }

    // 🚨 Prevent removing the original group creator (Super Admin)
    if (parseInt(userId) === parseInt(group.adminId)) {
      return res.status(403).json({ error: 'The group creator (Super Admin) cannot be removed' });
    }

    // Check if requester has permission to remove
    const adminMembership = await GroupMember.findOne({
      where: {
        groupId,
        userId: adminId,
        isActive: true
      }
    });

    if (!adminMembership) {
      return res.status(403).json({ error: 'You are not a member of this group' });
    }

    // Get target user membership
    const targetMembership = await GroupMember.findOne({
      where: {
        groupId,
        userId,
        isActive: true
      }
    });

    if (!targetMembership) {
      return res.status(404).json({ error: 'User is not a member of this group' });
    }

    // Permission rules:
    // 1. Super Admin (creator) can remove anyone
    // 2. Regular admin can only remove non-admin members
    // 3. Non-admin cannot remove anyone
    const isSuperAdmin = parseInt(adminId) === parseInt(group.adminId);
    const isRegularAdmin = adminMembership.isAdmin && !isSuperAdmin;
    const targetIsAdmin = targetMembership.isAdmin;

    if (!isSuperAdmin && !isRegularAdmin) {
      return res.status(403).json({ error: 'Only admins can remove members' });
    }

    if (isRegularAdmin && targetIsAdmin) {
      return res.status(403).json({ error: 'Regular admins cannot remove other admins' });
    }

    // 🚨 Cannot remove yourself if you're the only admin (except super admin)
    if (parseInt(userId) === parseInt(adminId) && !isSuperAdmin) {
      const adminCount = await GroupMember.count({
        where: {
          groupId,
          isAdmin: true,
          isActive: true
        }
      });

      if (adminCount === 1) {
        return res.status(400).json({ error: 'Cannot remove yourself as the only admin' });
      }
    }

    // Remove user from group (soft delete)
    await targetMembership.update({ isActive: false });

    // Create system message
    const user = await User.findByPk(userId);
    const admin = await User.findByPk(adminId);
    const systemMessage = await Message.create({
      groupId,
      senderId: null,
      message: `${user.name} was removed from the group by ${admin.name}`,
      messageType: 'system'
    });

    // Get updated member count
    const memberCount = await GroupMember.count({
      where: {
        groupId,
        isActive: true
      }
    });

    // Get updated members list
    const updatedMembers = await GroupMember.findAll({
      where: {
        groupId,
        isActive: true
      },
      include: [{
        model: User,
        attributes: ['id', 'name', 'email', 'mobile']
      }],
      order: [['isAdmin', 'DESC'], ['joinedAt', 'ASC']]
    });

    const membersData = updatedMembers.map(member => ({
      id: member.User.id,
      name: member.User.name,
      email: member.User.email,
      mobile: member.User.mobile,
      isAdmin: member.isAdmin,
      isSuperAdmin: member.User.id === group.adminId,
      joinedAt: member.joinedAt
    }));

    res.json({
      message: 'User removed successfully',
      userId: parseInt(userId),
      memberCount,
      members: membersData,
      systemMessage: {
        id: systemMessage.id,
        message: systemMessage.message,
        messageType: systemMessage.messageType,
        createdAt: systemMessage.createdAt
      }
    });

  } catch (error) {
    console.error('Remove from group error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const makeAdmin = async (req, res) => {
  try {
    const { groupId, userId } = req.body;
    const currentAdminId = req.user.userId;

    if (!groupId || !userId) {
      return res.status(400).json({ error: 'Group ID and User ID are required' });
    }

    // Get group info
    const group = await Group.findByPk(groupId);
    if (!group) {
      return res.status(404).json({ error: 'Group not found' });
    }

    // Only Super Admin (original creator) can promote/demote admins
    const isSuperAdmin = parseInt(currentAdminId) === parseInt(group.adminId);
    if (!isSuperAdmin) {
      return res.status(403).json({ error: 'Only the group creator (Super Admin) can promote or demote admins' });
    }

    // Check if user is a member
    const membership = await GroupMember.findOne({
      where: {
        groupId,
        userId,
        isActive: true
      }
    });

    if (!membership) {
      return res.status(404).json({ error: 'User is not a member of this group' });
    }

    // Cannot change Super Admin status
    if (parseInt(userId) === parseInt(group.adminId)) {
      return res.status(400).json({ error: 'Cannot change Super Admin status' });
    }

    const wasAdmin = membership.isAdmin;
    const newAdminStatus = !wasAdmin;

    // Update admin status
    await membership.update({ isAdmin: newAdminStatus });

    // Create system message
    const user = await User.findByPk(userId);
    const admin = await User.findByPk(currentAdminId);
    const action = newAdminStatus ? 'promoted to admin' : 'demoted to member';
    const systemMessage = await Message.create({
      groupId,
      senderId: null,
      message: `${user.name} was ${action} by ${admin.name}`,
      messageType: 'system'
    });

    // Get updated members list
    const updatedMembers = await GroupMember.findAll({
      where: {
        groupId,
        isActive: true
      },
      include: [{
        model: User,
        attributes: ['id', 'name', 'email', 'mobile']
      }],
      order: [['isAdmin', 'DESC'], ['joinedAt', 'ASC']]
    });

    const membersData = updatedMembers.map(member => ({
      id: member.User.id,
      name: member.User.name,
      email: member.User.email,
      mobile: member.User.mobile,
      isAdmin: member.isAdmin,
      isSuperAdmin: member.User.id === group.adminId,
      joinedAt: member.joinedAt
    }));

    res.json({
      message: `User ${action} successfully`,
      userId: parseInt(userId),
      userName: user.name,
      newAdminStatus,
      members: membersData,
      systemMessage: {
        id: systemMessage.id,
        message: systemMessage.message,
        messageType: systemMessage.messageType,
        createdAt: systemMessage.createdAt
      }
    });
  } catch (error) {
    console.error('Make admin error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  createGroup,
  getUserGroups,
  getGroupMembers,
  searchUsers,
  inviteToGroup,
  removeFromGroup,
  makeAdmin
};