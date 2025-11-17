const express = require('express');
const authenticateToken = require('../middleware/auth');
const {
  createGroup,
  getUserGroups,
  getGroupMembers,
  searchUsers,
  inviteToGroup,
  removeFromGroup,
  makeAdmin
} = require('../controllers/groupController');

const router = express.Router();

router.post('/', authenticateToken, createGroup);
router.get('/user-groups', authenticateToken, getUserGroups);
router.get('/:groupId/members', authenticateToken, getGroupMembers);
router.get('/search-users', authenticateToken, searchUsers);
router.post('/invite', authenticateToken, inviteToGroup);
router.delete('/:groupId/members/:userId', authenticateToken, removeFromGroup);
router.put('/make-admin', authenticateToken, makeAdmin);

module.exports = router;