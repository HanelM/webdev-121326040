const express = require('express');
const session = require('express-session');
const passport = require('passport');
const path = require('path');
const authRoutes = require('./routes/auth');
const groupRoutes = require('./routes/groups');
const ModelService = require('./services/modelService'); // Added for AI support

const app = express();

// Startup check for required environment variables
const required = ['SESSION_SECRET'];
const missing = required.filter((name) => !process.env[name]);
if (missing.length > 0) {
    console.error(`missing ${missing.join(', ')}: see .env.example`);
    process.exit(1);
}

// Middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Serve static files from the public directory for style.css
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } // Set to true if using HTTPS
}));

// Initialize Passport middleware
app.use(passport.initialize());
app.use(passport.session());

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Routes
app.use('/', authRoutes);
app.use('/groups', groupRoutes);

// Global AI help endpoint for the frontend UI widget
app.post('/api/ai-help', async (req, res) => {
    try {
        const { prompt } = req.body;
        const aiResponse = await ModelService.generateResponse(prompt || "Give me a study group suggestion.");
        res.json({ response: aiResponse });
    } catch (error) {
        res.status(500).json({ response: "AI service is currently unavailable." });
    }
});

// Default redirect
app.get('/', (req, res) => {
    res.redirect('/groups');
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok', db: 'ok' });
});

// Handle unknown pages (404) - Updated to prevent capturing static asset failures as API json errors
app.use((req, res, next) => {
    res.status(404).send('Page not found');
});

// Centralized error handling middleware
app.use((err, req, res, next) => {
    console.error(err);
    const status = err.status ?? 500;
    res.status(status).send(status < 500 ? 'That request is not valid' : 'Something went wrong on our side');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});