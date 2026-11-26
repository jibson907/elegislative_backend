const express = require('express');
const { STAGES, nextId, Bill, BillHistory, BillVote, Comment } = require('../models');
const { currentUser, requireRole, asyncHandler } = require('../middleware');
const { statusLabel, nextStageOptions, withId, userNames } = require('../helpers');

const router = express.Router();

function parseId(v) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : 0;
}

// ------------------------------------------------------------------ list
// GET /api/bills?status=voting&order=created|updated&limit=5
router.get('/', asyncHandler(async (req, res) => {
    const filter = {};
    if (req.query.status && STAGES.includes(req.query.status)) filter.status = req.query.status;

    const sortField = req.query.order === 'created' ? 'created_at' : 'updated_at';
    let query = Bill.find(filter).sort({ [sortField]: -1, _id: -1 });
    const limit = parseInt(req.query.limit, 10);
    if (limit > 0) query = query.limit(limit);
    const bills = await query.lean();

    const ids = bills.map((b) => b._id);
    const [names, commentCounts, voteCounts] = await Promise.all([
        userNames(bills.map((b) => b.sponsor_id)),
        Comment.aggregate([{ $match: { bill_id: { $in: ids } } }, { $group: { _id: '$bill_id', c: { $sum: 1 } } }]),
        BillVote.aggregate([{ $match: { bill_id: { $in: ids } } }, { $group: { _id: '$bill_id', c: { $sum: 1 } } }]),
    ]);
    const cc = Object.fromEntries(commentCounts.map((r) => [r._id, r.c]));
    const vc = Object.fromEntries(voteCounts.map((r) => [r._id, r.c]));

    res.json(bills.map((b) => ({
        ...withId(b),
        sponsor_name: names[b.sponsor_id] || null,
        comment_count: cc[b._id] || 0,
        vote_count: vc[b._id] || 0,
    })));
}));

// ------------------------------------------------------------------ detail
router.get('/:id', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const bill = await Bill.findById(id).lean();
    if (!bill) return res.status(404).json({ error: 'Bill not found.' });

    const user = currentUser(req);
    const [history, comments, votes] = await Promise.all([
        BillHistory.find({ bill_id: id }).sort({ changed_at: 1, _id: 1 }).lean(),
        Comment.find({ bill_id: id }).sort({ created_at: -1, _id: -1 }).lean(),
        BillVote.find({ bill_id: id }).lean(),
    ]);
    const names = await userNames([bill.sponsor_id, ...history.map((h) => h.changed_by)]);

    const tally = { support: 0, oppose: 0 };
    votes.forEach((v) => { tally[v.vote] = (tally[v.vote] || 0) + 1; });

    let my_vote = null;
    if (user && user.role === 'member') {
        const mine = votes.find((v) => v.member_id === user.user_id);
        my_vote = mine ? mine.vote : null;
    }

    const isAdmin = user && user.role === 'admin';

    res.json({
        bill: { ...withId(bill), sponsor_name: names[bill.sponsor_id] || null },
        history: history.map((h) => ({ ...withId(h), actor: names[h.changed_by] || null })),
        comments: comments.map((c) => {
            const out = withId(c);
            if (!isAdmin) delete out.commenter_email;
            return out;
        }),
        tally,
        my_vote,
        next_options: nextStageOptions(bill.status),
    });
}));

// ------------------------------------------------------------------ create (member)
router.post('/', requireRole('member'), asyncHandler(async (req, res) => {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim();

    const errors = [];
    if (title === '') errors.push('Bill title is required.');
    if (description === '') errors.push('Bill description is required.');
    if (errors.length) return res.status(400).json({ errors });

    const sponsorId = req.session.user.user_id;
    const id = await nextId('bills');
    const billNumber = `HB/${new Date().getFullYear()}/${String(id).padStart(3, '0')}`;

    await Bill.create({ _id: id, bill_number: billNumber, title, description, sponsor_id: sponsorId, status: 'first_reading' });
    await BillHistory.create({
        _id: await nextId('bill_history'),
        bill_id: id,
        stage: 'first_reading',
        remarks: 'Motion introduced by member and read for the first time.',
        changed_by: sponsorId,
    });

    res.status(201).json({
        id,
        bill_number: billNumber,
        message: `Motion submitted successfully as bill ${billNumber} and recorded for First Reading.`,
    });
}));

// ------------------------------------------------------------------ advance stage (admin or Speaker)
router.post('/:id/advance', asyncHandler(async (req, res) => {
    const user = currentUser(req);
    if (!user) return res.status(401).json({ error: 'Please log in to continue.' });
    if (user.role === 'member' && !user.is_speaker) {
        return res.status(403).json({ error: 'Only the Speaker of the House can advance a bill to its next stage.' });
    }
    if (user.role !== 'member' && user.role !== 'admin') {
        return res.status(403).json({ error: 'You are not allowed to perform this action.' });
    }

    const id = parseId(req.params.id);
    const nextStage = String(req.body.next_stage || '');
    const remarks = String(req.body.remarks || '').trim();

    const bill = await Bill.findById(id);
    if (!bill) return res.status(404).json({ error: 'Bill not found.' });

    const allowedNext = Object.keys(nextStageOptions(bill.status));
    if (!STAGES.includes(nextStage) || !allowedNext.includes(nextStage)) {
        return res.status(400).json({ error: 'Invalid stage transition requested.' });
    }
    if (remarks === '') {
        return res.status(400).json({ error: 'Please provide remarks for this stage change.' });
    }

    bill.status = nextStage;
    await bill.save();
    await BillHistory.create({
        _id: await nextId('bill_history'),
        bill_id: id,
        stage: nextStage,
        remarks,
        changed_by: user.user_id,
    });

    res.json({ message: `Bill successfully moved to ${statusLabel(nextStage)}.` });
}));

// ------------------------------------------------------------------ vote (member)
router.post('/:id/vote', requireRole('member'), asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const vote = String(req.body.vote || '');
    const memberId = req.session.user.user_id;

    if (!['support', 'oppose'].includes(vote)) {
        return res.status(400).json({ error: 'Invalid vote submitted.' });
    }

    const bill = await Bill.findById(id).lean();
    if (!bill) return res.status(404).json({ error: 'Bill not found.' });
    if (bill.status !== 'voting') {
        return res.status(400).json({ error: 'This bill is not currently open for voting.' });
    }

    const existing = await BillVote.findOne({ bill_id: id, member_id: memberId }).lean();
    if (existing) {
        return res.status(409).json({ error: 'You have already cast your vote on this bill.', type: 'info' });
    }

    try {
        await BillVote.create({ _id: await nextId('bill_votes'), bill_id: id, member_id: memberId, vote });
    } catch (e) {
        if (e.code === 11000) return res.status(409).json({ error: 'You have already cast your vote on this bill.', type: 'info' });
        return res.status(500).json({ error: 'Could not record your vote. Please try again.' });
    }
    res.json({ message: 'Your vote has been recorded.' });
}));

// ------------------------------------------------------------------ delete (admin)
router.delete('/:id', requireRole('admin'), asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const bill = await Bill.findById(id).lean();
    if (!bill) return res.status(404).json({ error: 'Bill not found.' });

    // Equivalent of the MySQL ON DELETE CASCADE constraints
    await Promise.all([
        BillHistory.deleteMany({ bill_id: id }),
        BillVote.deleteMany({ bill_id: id }),
        Comment.deleteMany({ bill_id: id }),
    ]);
    await Bill.deleteOne({ _id: id });

    res.json({ message: 'Bill deleted successfully.' });
}));

// ------------------------------------------------------------------ public comment
router.post('/:id/comments', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const name = String(req.body.commenter_name || '').trim();
    const email = String(req.body.commenter_email || '').trim();
    const text = String(req.body.comment_text || '').trim();

    const bill = await Bill.findById(id).lean();
    if (!bill) return res.status(404).json({ error: 'Invalid bill reference.' });

    if (name === '' || text === '') {
        return res.status(400).json({ error: 'Please provide your name and a comment before submitting.' });
    }

    await Comment.create({
        _id: await nextId('comments'),
        bill_id: id,
        commenter_name: name.slice(0, 150),
        commenter_email: email === '' ? null : email.slice(0, 150),
        comment_text: text,
    });

    res.status(201).json({ message: 'Thank you! Your comment has been recorded.' });
}));

module.exports = router;
