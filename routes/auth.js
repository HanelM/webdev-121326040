const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const AuthService = require('../services/authService');
const db = require('../data/db');

function isPostgresClient(client) {
    return Boolean(client && typeof client.query === 'function' && !client.prepare && !client.exec);
}

async function findUserByEmail(email) {
    if (isPostgresClient(db)) {
        const res = await db.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [email]);
        return res.rows[0] || null;
    }
    if (typeof db.prepare === 'function') {
        return db.prepare('SELECT * FROM users WHERE email = ?').get(email) || null;
    }
    if (typeof db.query === 'function') {
        const res = await db.query('SELECT * FROM users WHERE email = ?', [email]);
        return (res.rows && res.rows[0]) || (Array.isArray(res) && res[0]) || null;
    }
    throw new Error('Unsupported database interface in ../data/db');
}

async function findUserById(id) {
    if (isPostgresClient(db)) {
        const res = await db.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
        return res.rows[0] || null;
    }
    if (typeof db.prepare === 'function') {
        return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
    }
    if (typeof db.query === 'function') {
        const res = await db.query('SELECT * FROM users WHERE id = ?', [id]);
        return (res.rows && res.rows[0]) || (Array.isArray(res) && res[0]) || null;
    }
    return null;
}

async function createOAuthUser({ email, name }) {
    const placeholderHash = `OAUTH_${crypto.randomBytes(16).toString('hex')}`;
    if (isPostgresClient(db)) {
        const res = await db.query(
            'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING *',
            [email, name, placeholderHash]
        );
        return res.rows[0];
    }
    if (typeof db.prepare === 'function') {
        const info = db
            .prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)')
            .run(email, name, placeholderHash);
        return findUserById(info.lastInsertRowid);
    }
    throw new Error('Unsupported database interface in ../data/db');
}

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const hasGoogleOAuth = Boolean(googleClientId && googleClientSecret);

if (hasGoogleOAuth) {
    passport.use(
        new GoogleStrategy(
            {
                clientID: googleClientId,
                clientSecret: googleClientSecret,
                callbackURL:
                    process.env.GOOGLE_CALLBACK_URL ||
                    'https://webdev-121326040.onrender.com/api/auth/google/callback'
            },
            async (accessToken, refreshToken, profile, done) => {
                try {
                    const email =
                        profile.emails && profile.emails[0] && profile.emails[0].value
                            ? profile.emails[0].value.trim().toLowerCase()
                            : null;

                    if (!email) {
                        return done(new Error('Google account email is required'), null);
                    }

                    const name = profile.displayName || email.split('@')[0];

                    let user = await findUserByEmail(email);
                    if (!user) {
                        user = await createOAuthUser({ email, name });
                    }

                    return done(null, user);
                } catch (err) {
                    return done(err, null);
                }
            }
        )
    );
}

passport.serializeUser((user, done) => {
    done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
    try {
        const user = await findUserById(id);
        done(null, user || false);
    } catch (err) {
        done(err, null);
    }
});

// Standard Login & Register Routes
router.get('/login', (req, res) => {
    if (req.session && req.session.user) {
        return res.redirect('/groups');
    }
    res.render('login', { error: null, googleEnabled: hasGoogleOAuth });
});

router.post('/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const user = await AuthService.login(email, password);
        req.session.user = user;
        res.redirect('/groups');
    } catch (error) {
        res.render('login', { error: error.message, googleEnabled: hasGoogleOAuth });
    }
});

router.get('/register', (req, res) => {
    if (req.session && req.session.user) {
        return res.redirect('/groups');
    }
    res.render('register', { error: null, googleEnabled: hasGoogleOAuth });
});

router.post('/register', async (req, res) => {
    const { email, password, name } = req.body;
    try {
        const user = await AuthService.register(email, password, name);
        req.session.user = user;
        res.redirect('/groups');
    } catch (error) {
        res.render('register', { error: error.message, googleEnabled: hasGoogleOAuth });
    }
});

router.post('/logout', (req, res) => {
    if (!req.session) {
        return res.redirect('/login');
    }
    req.session.destroy(() => {
        res.redirect('/login');
    });
});

// --- Google OAuth Routes ---
router.get('/auth/google', (req, res, next) => {
    if (!hasGoogleOAuth) {
        return res.redirect('/login');
    }
    return passport.authenticate('google', { scope: ['profile', 'email'] })(req, res, next);
});

router.get('/auth/google/callback', (req, res, next) => {
    if (!hasGoogleOAuth) {
        return res.redirect('/login');
    }
    return passport.authenticate('google', { failureRedirect: '/login' }, (err, user) => {
        if (err || !user) {
            return res.redirect('/login');
        }
        req.session.user = user;
        return res.redirect('/groups');
    })(req, res, next);
});

module.exports = router;