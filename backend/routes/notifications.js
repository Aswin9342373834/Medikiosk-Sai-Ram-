const express = require('express');
const router = express.Router();
const Notification = require('../models/Notification');
const { authenticateUser } = require('../middleware/auth');

// Get notifications for current user/role
router.get('/', authenticateUser, async (req, res) => {
  try {
    const query = req.user.role === 'PATIENT'
      ? { userId: req.user.id }
      : {
          $or: [
            { userId: req.user.id },
            { recipientRole: req.user.role, userId: { $exists: false } },
            { recipientRole: req.user.role, userId: null },
            { recipientRole: 'ALL' }
          ]
        };
    const notifications = await Notification.find(query).sort({ createdAt: -1 }).limit(50);
    res.json({ success: true, data: notifications });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Mark notification as read (ownership enforced)
router.patch('/:id/read', authenticateUser, async (req, res) => {
  try {
    const notif = await Notification.findById(req.params.id);
    if (!notif) return res.status(404).json({ success: false, message: 'Notification not found' });

    if (notif.userId && String(notif.userId) !== String(req.user.id) && req.user.role !== 'ADMIN') {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot modify another user notification' });
    }

    notif.isRead = true;
    await notif.save();
    res.json({ success: true, data: notif });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
