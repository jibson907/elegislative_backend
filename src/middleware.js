function currentUser(req) {
    return req.session && req.session.user ? req.session.user : null;
}

function requireLogin(req, res, next) {
    if (!currentUser(req)) return res.status(401).json({ error: 'Please log in to continue.' });
    next();
}

function requireRole(role) {
    return (req, res, next) => {
        const user = currentUser(req);
        if (!user) return res.status(401).json({ error: 'Please log in to continue.' });
        if (user.role !== role) return res.status(403).json({ error: 'You are not allowed to perform this action.' });
        next();
    };
}

/** Wrap async route handlers so errors reach the error middleware */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { currentUser, requireLogin, requireRole, asyncHandler };
