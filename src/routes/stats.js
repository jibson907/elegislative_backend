const express = require('express');
const { User, Bill } = require('../models');
const { currentUser, asyncHandler } = require('../middleware');
const { getDashboardStats } = require('../helpers');

const router = express.Router();

// GET /api/stats - public counters, plus role-specific extras when logged in
router.get('/', asyncHandler(async (req, res) => {
    const stats = await getDashboardStats();
    const user = currentUser(req);
    if (user && user.role === 'member') {
        stats.my_bills = await Bill.countDocuments({ sponsor_id: user.user_id });
    }
    if (user && user.role === 'admin') {
        stats.total_members = await User.countDocuments({ role: 'member' });
    }
    res.json(stats);
}));

module.exports = router;
