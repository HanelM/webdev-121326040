const express = require('express');
const router = express.Router();
const GroupService = require('../services/groupService');
const GroupRepository = require('../data/groupRepository');
const ModelService = require('../services/modelService');

// Middleware to check if user is authenticated
function requireAuth(req, res, next) {
    if (!req.session.user) {
        if (req.xhr || req.headers.accept?.indexOf('json') > -1) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        return res.redirect('/login');
    }
    next();
}

async function buildUserProjectContext(userId) {
    const dashboardData = await GroupService.listUserDashboard(userId);
    const allMeetings =
        typeof GroupRepository.listAllMeetingsByUser === 'function'
            ? await GroupRepository.listAllMeetingsByUser(userId)
            : (dashboardData.upcomingMeetings || []);

    const created = (dashboardData.createdGroups || []).map(
        (g) => `- Created Group: ${g.name}${g.description ? ` (${g.description})` : ''}`
    );
    const joined = (dashboardData.joinedGroups || []).map(
        (g) => `- Joined Group: ${g.name}${g.description ? ` (${g.description})` : ''}`
    );
    const meetings = (allMeetings || []).map((m) => {
        const when = m.start_time ? new Date(m.start_time).toISOString() : 'time not set';
        const loc = m.location || 'location not set';
        const grp = m.group_name || `group #${m.group_id}`;
        return `- Meeting: ${m.title} in ${grp} at ${when} (${loc})`;
    });

    return [
        created.length ? `Created Groups:\n${created.join('\n')}` : 'Created Groups: none',
        joined.length ? `Joined Groups:\n${joined.join('\n')}` : 'Joined Groups: none',
        meetings.length ? `Meetings:\n${meetings.join('\n')}` : 'Meetings: none'
    ].join('\n\n');
}

router.use(requireAuth);

// Dashboard view
router.get('/', async (req, res) => {
    try {
        const dashboardData = await GroupService.listUserDashboard(req.session.user.id);
        res.render('groups/index', { ...dashboardData, user: req.session.user, error: null });
    } catch (error) {
        res.status(500).send(error.message);
    }
});

// All groups page (created at top, joined below, new groups below)
router.get('/all', async (req, res) => {
    try {
        const createdGroups = await GroupRepository.listCreatedByUser(req.session.user.id);
        const joinedGroups = await GroupRepository.listJoinedOnlyByUser(req.session.user.id);
        const newGroups = await GroupRepository.listNotJoinedByUser(req.session.user.id);
        res.render('groups/all-groups', {
            createdGroups,
            joinedGroups,
            newGroups,
            user: req.session.user,
            error: null
        });
    } catch (error) {
        res.status(500).send(error.message);
    }
});

// Render Create Group Page
router.get('/new', (req, res) => {
    res.render('groups/new-group', { user: req.session.user, error: null });
});

// Create group submission
router.post('/', async (req, res) => {
    try {
        const { name, description, maxMembers } = req.body;
        await GroupService.createGroup(req.session.user.id, {
            name,
            description,
            maxMembers: maxMembers ? parseInt(maxMembers, 10) : 10
        });
        res.redirect('/groups');
    } catch (error) {
        res.status(error.status || 400).render('groups/new-group', {
            user: req.session.user,
            error: error.message
        });
    }
});

// All meetings page (both upcoming and passed from joined/owned groups)
router.get('/meetings/all', async (req, res) => {
    try {
        const meetings = await GroupRepository.listAllMeetingsByUser(req.session.user.id);
        res.render('groups/all-meetings', {
            meetings,
            user: req.session.user,
            error: null
        });
    } catch (error) {
        res.status(500).send(error.message);
    }
});

// Render Create Meeting Page (ONLY groups created by this user for selection dropdown)
router.get('/meetings/new', async (req, res) => {
    try {
        const createdGroups = await GroupRepository.listCreatedByUser(req.session.user.id);
        res.render('groups/new-meeting', { groups: createdGroups, user: req.session.user, error: null });
    } catch (error) {
        res.status(500).send(error.message);
    }
});

// Schedule meeting submission
router.post('/meetings', async (req, res) => {
    try {
        const { groupId, title, startTime, endTime, location } = req.body;
        const parsedGroupId = parseInt(groupId, 10);
        if (Number.isNaN(parsedGroupId)) {
            throw new Error('Please select a valid group.');
        }
        await GroupService.scheduleMeeting(parsedGroupId, req.session.user.id, {
            title,
            startTime,
            endTime,
            location
        });
        res.redirect(`/groups/${parsedGroupId}`);
    } catch (error) {
        const createdGroups = await GroupRepository.listCreatedByUser(req.session.user.id);
        res.status(error.status || 400).render('groups/new-meeting', {
            groups: createdGroups,
            user: req.session.user,
            error: error.message
        });
    }
});

// Group details view
router.get('/:id', async (req, res) => {
    try {
        const groupId = parseInt(req.params.id, 10);
        if (Number.isNaN(groupId)) {
            return res.status(400).send('Invalid group ID');
        }
        const groupDetails = await GroupService.getGroupDetails(groupId, req.session.user.id);
        res.render('groups/show', { group: groupDetails, user: req.session.user, error: null });
    } catch (error) {
        if (error.message === 'Group not found') {
            return res.status(404).send('Group not found');
        }
        res.status(500).send(error.message);
    }
});

// Join group
router.post('/:id/join', async (req, res) => {
    const groupId = parseInt(req.params.id, 10);
    try {
        await GroupService.joinGroup(groupId, req.session.user.id);
        res.redirect(`/groups/${groupId}`);
    } catch (error) {
        const dashboardData = await GroupService.listUserDashboard(req.session.user.id);
        res.status(error.status || 400).render('groups/index', {
            ...dashboardData,
            user: req.session.user,
            error: error.message
        });
    }
});

// Leave group
router.post('/:id/leave', async (req, res) => {
    const groupId = parseInt(req.params.id, 10);
    try {
        await GroupService.leaveGroup(groupId, req.session.user.id);
        res.redirect('/groups');
    } catch (error) {
        const groupDetails = await GroupService.getGroupDetails(groupId, req.session.user.id);
        res.status(error.status || 400).render('groups/show', {
            group: groupDetails,
            user: req.session.user,
            error: error.message
        });
    }
});

// Schedule meeting from specific group page
router.post('/:id/meetings', async (req, res) => {
    const groupId = parseInt(req.params.id, 10);
    try {
        const { title, startTime, endTime, location } = req.body;
        await GroupService.scheduleMeeting(groupId, req.session.user.id, {
            title,
            startTime,
            endTime,
            location
        });
        res.redirect(`/groups/${groupId}`);
    } catch (error) {
        const groupDetails = await GroupService.getGroupDetails(groupId, req.session.user.id);
        res.status(error.status || 400).render('groups/show', {
            group: groupDetails,
            user: req.session.user,
            error: error.message
        });
    }
});

// AI Study Assistant Endpoint
router.post('/api/ai-help', async (req, res) => {
    try {
        const { prompt, scope } = req.body || {};
        const normalizedScope = scope === 'all' ? 'all' : 'project';
        const cleanPrompt =
            typeof prompt === 'string' && prompt.trim()
                ? prompt.trim()
                : normalizedScope === 'project'
                  ? 'Summarize my groups and upcoming meetings.'
                  : 'Give me a study group suggestion.';

        const projectContext =
            normalizedScope === 'project' ? await buildUserProjectContext(req.session.user.id) : '';

        const aiResponse = await ModelService.generateResponse(cleanPrompt, {
            scope: normalizedScope,
            projectContext
        });
        res.json({ response: aiResponse, scope: normalizedScope });
    } catch (error) {
        console.error('AI Study Assistant error:', error);
        res.status(500).json({ response: 'AI service is currently unavailable.' });
    }
});

module.exports = router;