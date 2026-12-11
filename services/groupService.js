const GroupRepository = require('../data/groupRepository');

function createNotFoundError() {
    const error = new Error('Group not found');
    error.status = 404;
    return error;
}

class GroupService {
    static async createGroup(userId, { name, description, maxMembers }) {
        if (!name || name.trim() === '') {
            throw new Error('Group name is required');
        }

        // FIX: Added 'await' so groupId resolves to the actual integer ID
        const groupId = await GroupRepository.create(name, description, userId, maxMembers);

        // [AC-2] A student who creates a new study group becomes its owner and sees themselves in the members list
        // FIX: Added 'await' here as well
        await GroupRepository.addMember(userId, groupId);

        return await GroupRepository.findById(groupId);
    }

    static async getGroupDetails(groupId, userId) {
        const group = await GroupRepository.findById(groupId);
        if (!group) {
            throw createNotFoundError();
        }

        const members = await GroupRepository.listMembers(groupId);
        const meetings = await GroupRepository.listMeetingsByGroup(groupId);
        const userMembership = await GroupRepository.getMembership(userId, groupId);

        return {
            ...group,
            members,
            meetings,
            isMember: Boolean(userMembership) || group.owner_id === userId,
            isOwner: group.owner_id === userId
        };
    }

    static async listUserDashboard(userId) {
        const createdGroups = await GroupRepository.listCreatedByUser(userId);
        const joinedGroups = await GroupRepository.listJoinedOnlyByUser(userId);
        const myGroups = await GroupRepository.listJoinedByUser(userId);
        const upcomingMeetings = await GroupRepository.listUpcomingByUser(userId);
        const rawOpenGroups = await GroupRepository.listNotJoinedByUser(userId);

        const myGroupIds = new Set(myGroups.map(g => Number(g.id)));
        const openGroups = rawOpenGroups.filter(g => !myGroupIds.has(Number(g.id)));

        return {
            createdGroups,
            joinedGroups,
            myGroups,
            upcomingMeetings,
            openGroups
        };
    }

    static async joinGroup(groupId, userId) {
        const group = await GroupRepository.findById(groupId);
        if (!group) {
            throw createNotFoundError();
        }

        // [AC-11] A student who attempts to join a group they are already a member of is refused with a 409 Conflict status and the message "Already a member"
        const existing = await GroupRepository.getMembership(userId, groupId);
        if (existing) {
            const error = new Error('Already a member');
            error.status = 409;
            throw error;
        }

        // [AC-3] A student who attempts to join a group that has reached its maximum member limit sees the message "This group is full" and cannot join
        const currentCount = await GroupRepository.countMembers(groupId);
        if (currentCount >= group.max_members) {
            const error = new Error('This group is full');
            error.status = 409;
            throw error;
        }

        // [AC-10] A student who clicks "Join Group" is successfully added to the group members list
        await GroupRepository.addMember(userId, groupId);
        return { success: true };
    }

    static async leaveGroup(groupId, userId) {
        const group = await GroupRepository.findById(groupId);
        if (!group) {
            throw createNotFoundError();
        }

        if (group.owner_id === userId) {
            const error = new Error('Owner cannot leave group');
            error.status = 403;
            throw error;
        }

        // [AC-5] A member who leaves a study group no longer sees that group's upcoming meetings on their dashboard
        await GroupRepository.removeMember(userId, groupId);
        return { success: true };
    }

    static async searchMaterials(query, userId) {

        return {
            query,
            results: []
        };
    }

    static async scheduleMeeting(groupId, userId, { title, startTime, endTime, location }) {
        const group = await GroupRepository.findById(groupId);
        if (!group) {
            throw createNotFoundError();
        }

        // Authorization check: Only owner can schedule
        if (group.owner_id !== userId) {
            const error = new Error('Only the group owner can schedule meetings');
            error.status = 403;
            throw error;
        }

        // Basic validation with status codes
        if (!title || !startTime || !endTime || !location) {
            const error = new Error('All meeting fields are required');
            error.status = 400;
            throw error;
        }

        const start = new Date(startTime);
        const end = new Date(endTime);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
            const error = new Error('Invalid start or end date');
            error.status = 400;
            throw error;
        }

        // [AC-6] Start time must be before end time
        if (start >= end) {
            const error = new Error('Start time must be before end time');
            error.status = 400;
            throw error;
        }

        // [AC-4] An owner who schedules a meeting with past dates sees a validation error
        if (start < new Date()) {
            const error = new Error('Past dates not allowed');
            error.status = 400;
            throw error;
        }

        // Overlap validation (Business rule for 409 Conflict)
        const overlap = await GroupRepository.findOverlappingMeeting(groupId, startTime, endTime);
        if (overlap) {
            const error = new Error('Meeting overlaps with an existing meeting');
            error.status = 409;
            throw error;
        }

        const meetingId = await GroupRepository.createMeeting(groupId, title, startTime, endTime, location);
        return { id: meetingId, success: true };
    }
}

module.exports = GroupService;