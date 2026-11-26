const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const express = require('express');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const { connectDB } = require('./db');

async function main() {
    const conn = await connectDB();
    const app = express();

    app.set('trust proxy', 1);
    app.use(express.json());
    app.use(session({
        name: 'elegis.sid',
        secret: process.env.SESSION_SECRET || 'change-me',
        resave: false,
        saveUninitialized: false,
        store: MongoStore.create({ client: conn.getClient(), dbName: conn.name, collectionName: 'sessions' }),
        cookie: { httpOnly: true, sameSite: 'lax', maxAge: 1000 * 60 * 60 * 8 },
    }));

    app.use('/api/auth', require('./routes/auth'));
    app.use('/api/stats', require('./routes/stats'));
    app.use('/api/bills', require('./routes/bills'));
    app.use('/api/comments', require('./routes/comments'));
    app.use('/api/users', require('./routes/users'));
    app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

    // Serve the built React app (frontend/dist) in production
    const dist = path.join(__dirname, '..', '..', 'frontend', 'dist');
    if (fs.existsSync(dist)) {
        app.use(express.static(dist));
        app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
    }

    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
        console.error(err);
        res.status(500).json({ error: 'Something went wrong. Please try again.' });
    });

    const port = process.env.PORT || 5050;
    const server = app.listen(port, () => console.log(`E-Legislative API running on http://localhost:${port}`));
    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`Port ${port} is already in use by another program. Stop that program or set a different PORT in backend/.env (and the proxy target in frontend/vite.config.js).`);
        } else {
            console.error(err);
        }
        process.exit(1);
    });
}

main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
});
