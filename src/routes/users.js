const express = require('express');
const bcrypt = require('bcryptjs');
const { nextId, User, Bill, BillHistory, BillVote } = require('../models');
const { requireRole, asyncHandler } = require('../middleware');
const { withId } = require('../helpers');

const router = express.Router();
router.use(requireRole('admin'));

/** Never send password hashes to the browser */
function publicUser(u) {
    const out = withId(u);
    delete out.password;
    return out;
}

const str = (v) => String(v ?? '').trim();

// GET /api/users -> { members, admins }
router.get('/', asyncHandler(async (req, res) => {
    const [members, admins] = await Promise.all([
        User.find({ role: 'member' }).sort({ is_speaker: -1, full_name: 1 }).lean(),
        User.find({ role: 'admin' }).sort({ full_name: 1 }).lean(),
    ]);
    res.json({ members: members.map(publicUser), admins: admins.map(publicUser) });
}));

router.get('/:id', asyncHandler(async (req, res) => {
    const member = await User.findOne({ _id: parseInt(req.params.id, 10) || 0, role: 'member' }).lean();
    if (!member) return res.status(404).json({ error: 'Member not found.' });
    res.json(publicUser(member));
}));

// Add a member
router.post('/', asyncHandler(async (req, res) => {
    const full_name = str(req.body.full_name);
    const email = str(req.body.email);
    const password = String(req.body.password || '');
    const constituency = str(req.body.constituency);
    const phone = str(req.body.phone);
    const is_speaker = req.body.is_speaker ? 1 : 0;

    const errors = [];
    if (full_name === '') errors.push('Full name is required.');
    if (email === '') errors.push('Email is required.');
    if (password.length < 6) errors.push('Password must be at least 6 characters.');

    if (errors.length === 0 && await User.exists({ email })) {
        errors.push('A user with this email already exists.');
    }
    if (errors.length) return res.status(400).json({ errors });

    // Only one Speaker at a time
    if (is_speaker) await User.updateMany({ role: 'member' }, { $set: { is_speaker: 0 } });

    await User.create({
        _id: await nextId('users'),
        full_name, email,
        password: bcrypt.hashSync(password, 10),
        role: 'member', is_speaker, constituency, phone, status: 'active',
    });
    res.status(201).json({ message: 'Member added successfully.' });
}));

// Edit a member
router.put('/:id', asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const member = await User.findOne({ _id: id, role: 'member' });
    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const full_name = str(req.body.full_name);
    const email = str(req.body.email);
    const password = String(req.body.password || '');
    const constituency = str(req.body.constituency);
    const phone = str(req.body.phone);
    const status = req.body.status === 'inactive' ? 'inactive' : 'active';
    const is_speaker = req.body.is_speaker ? 1 : 0;

    const errors = [];
    if (full_name === '') errors.push('Full name is required.');
    if (email === '') errors.push('Email is required.');
    if (errors.length === 0 && await User.exists({ email, _id: { $ne: id } })) {
        errors.push('Another user already uses this email.');
    }
    if (errors.length) return res.status(400).json({ errors });

    if (is_speaker) await User.updateMany({ role: 'member', _id: { $ne: id } }, { $set: { is_speaker: 0 } });

    Object.assign(member, { full_name, email, constituency, phone, status, is_speaker });
    if (password.length >= 6) member.password = bcrypt.hashSync(password, 10);
    await member.save();

    res.json({ message: 'Member updated successfully.' });
}));

// Delete a member
router.delete('/:id', asyncHandler(async (req, res) => {
    const id = parseInt(req.params.id, 10) || 0;
    const member = await User.findOne({ _id: id, role: 'member' }).lean();
    if (!member) return res.status(404).json({ error: 'Member not found.' });

    // Equivalent of the MySQL foreign-key rules (SET NULL / CASCADE)
    await Promise.all([
        Bill.updateMany({ sponsor_id: id }, { $set: { sponsor_id: null } }, { timestamps: false }),
        BillHistory.updateMany({ changed_by: id }, { $set: { changed_by: null } }),
        BillVote.deleteMany({ member_id: id }),
    ]);
    await User.deleteOne({ _id: id });

    res.json({ message: 'Member deleted successfully.' });
}));

module.exports = router;
