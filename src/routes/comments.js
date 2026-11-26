const express = require('express');
const { Bill, Comment } = require('../models');
const { requireRole, asyncHandler } = require('../middleware');
const { withId } = require('../helpers');

const router = express.Router();

// GET /api/comments?limit=5  (admin) - all comments with their bill title
router.get('/', requireRole('admin'), asyncHandler(async (req, res) => {
    let query = Comment.find().sort({ created_at: -1, _id: -1 });
    const limit = parseInt(req.query.limit, 10);
    const comments = await query.lean();

    const bills = await Bill.find({ _id: { $in: [...new Set(comments.map((c) => c.bill_id))] } }, { title: 1 }).lean();
    const titles = Object.fromEntries(bills.map((b) => [b._id, b.title]));

    // Only comments whose bill still exists (equivalent of the SQL inner JOIN)
    let rows = comments
        .filter((c) => titles[c.bill_id] !== undefined)
        .map((c) => ({ ...withId(c), bill_title: titles[c.bill_id] }));
    if (limit > 0) rows = rows.slice(0, limit);

    res.json(rows);
}));

router.delete('/:id', requireRole('admin'), asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    await Comment.deleteOne({ _id: id });
    res.json({ message: 'Comment deleted.' });
}));

module.exports = router;
