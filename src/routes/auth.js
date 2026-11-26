const express = require('express');
const bcrypt = require('bcryptjs');
const { User } = require('../models');
const { currentUser, asyncHandler } = require('../middleware');

const router = express.Router();

/** PHP's password_hash() produces "$2y$" bcrypt hashes; they are identical to "$2b$" */
function verifyPassword(plain, hash) {
    if (!hash) return false;
    return bcrypt.compareSync(plain, hash.replace(/^\$2y\$/, '$2b$'));
}

router.get('/me', (req, res) => {
    res.json({ user: currentUser(req) });
});

router.post('/login', asyncHandler(async (req, res) => {
    const email = String(req.body.email || '').trim();
    const password = String(req.body.password || '');

    if (email === '' || password === '') {
        return res.status(400).json({ error: 'Please enter both email and password.' });
    }

    const user = await User.findOne({ email }).lean();
    if (!user) return res.status(401).json({ error: 'Invalid email or password.' });

    if (user.status !== 'active') {
        return res.status(403).json({ error: 'Your account has been deactivated. Please contact the administrator.' });
    }
    if (!verifyPassword(password, user.password)) {
        return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const sessionUser = {
        user_id: user._id,
        full_name: user.full_name,
        role: user.role,
        is_speaker: user.is_speaker ? 1 : 0,
    };

    req.session.regenerate((err) => {
        if (err) return res.status(500).json({ error: 'Could not start session.' });
        req.session.user = sessionUser;
        res.json({ user: sessionUser });
    });
}));

router.post('/logout', (req, res) => {
    req.session.destroy(() => {
        res.clearCookie('elegis.sid');
        res.json({ ok: true });
    });
});

module.exports = router;
