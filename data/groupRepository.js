const db = require('./database');

class GroupRepository {
    // Helper to check if we are using PostgreSQL
    static isPostgres() {
        return typeof db.query === 'function';
    }

    // --- Groups ---
    static async create(name, description, ownerId, maxMembers = 10) {
        if (this.isPostgres()) {
            const result = await db.query(
                'INSERT INTO groups (name, description, owner_id, max_members) VALUES ($1, $2, $3, $4) RETURNING id',
                [name, description, ownerId, maxMembers]
            );
            return result.rows[0].id;
        } else {
            const stmt = db.prepare(`
                INSERT INTO groups (name, description, owner_id, max_members)
                VALUES (?, ?, ?, ?)
            `);
            const info = stmt.run(name, description, ownerId, maxMembers);
            return info.lastInsertRowid;
        }
    }

    static async findById(id) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT g.*, u.name AS owner_name, u.email AS owner_email
                FROM groups g
                LEFT JOIN users u ON g.owner_id = u.id
                WHERE g.id = $1
            `, [id]);
            return result.rows[0] || null;
        } else {
            return db.prepare(`
                SELECT g.*, u.name AS owner_name, u.email AS owner_email
                FROM groups g
                LEFT JOIN users u ON g.owner_id = u.id
                WHERE g.id = ?
            `).get(id) || null;
        }
    }

    static async listAll() {
        if (this.isPostgres()) {
            const result = await db.query('SELECT * FROM groups ORDER BY id DESC');
            return result.rows || [];
        } else {
            return db.prepare('SELECT * FROM groups ORDER BY id DESC').all() || [];
        }
    }

    static async listCreatedByUser(userId) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT * FROM groups
                WHERE owner_id = $1
                ORDER BY id DESC
            `, [userId]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT * FROM groups
                WHERE owner_id = ?
                ORDER BY id DESC
            `).all(userId) || [];
        }
    }

    static async listJoinedOnlyByUser(userId) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT DISTINCT g.*
                FROM groups g
                JOIN memberships m ON g.id = m.group_id
                WHERE m.user_id = $1 AND g.owner_id <> $1
                ORDER BY g.id DESC
            `, [userId]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT DISTINCT g.*
                FROM groups g
                JOIN memberships m ON g.id = m.group_id
                WHERE m.user_id = ? AND g.owner_id <> ?
                ORDER BY g.id DESC
            `).all(userId, userId) || [];
        }
    }

    static async listJoinedByUser(userId) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT DISTINCT g.*
                FROM groups g
                LEFT JOIN memberships m ON g.id = m.group_id
                WHERE g.owner_id = $1 OR m.user_id = $1
                ORDER BY g.id DESC
            `, [userId]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT DISTINCT g.*
                FROM groups g
                LEFT JOIN memberships m ON g.id = m.group_id
                WHERE g.owner_id = ? OR m.user_id = ?
                ORDER BY g.id DESC
            `).all(userId, userId) || [];
        }
    }

    static async listNotJoinedByUser(userId) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT g.*
                FROM groups g
                WHERE g.owner_id <> $1
                  AND NOT EXISTS (
                      SELECT 1 FROM memberships m
                      WHERE m.group_id = g.id AND m.user_id = $1
                  )
                ORDER BY g.id DESC
            `, [userId]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT g.*
                FROM groups g
                WHERE g.owner_id <> ?
                  AND NOT EXISTS (
                      SELECT 1 FROM memberships m
                      WHERE m.group_id = g.id AND m.user_id = ?
                  )
                ORDER BY g.id DESC
            `).all(userId, userId) || [];
        }
    }

    // --- Memberships ---
    static async addMember(userId, groupId) {
        if (this.isPostgres()) {
            return await db.query(
                'INSERT INTO memberships (user_id, group_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
                [userId, groupId]
            );
        } else {
            const stmt = db.prepare(
                'INSERT OR IGNORE INTO memberships (user_id, group_id) VALUES (?, ?)'
            );
            return stmt.run(userId, groupId);
        }
    }

    static async removeMember(userId, groupId) {
        if (this.isPostgres()) {
            return await db.query(
                'DELETE FROM memberships WHERE user_id = $1 AND group_id = $2',
                [userId, groupId]
            );
        } else {
            const stmt = db.prepare(
                'DELETE FROM memberships WHERE user_id = ? AND group_id = ?'
            );
            return stmt.run(userId, groupId);
        }
    }

    static async countMembers(groupId) {
        if (this.isPostgres()) {
            const result = await db.query(
                'SELECT COUNT(*) AS count FROM memberships WHERE group_id = $1',
                [groupId]
            );
            return parseInt(result.rows[0]?.count, 10) || 0;
        } else {
            const row = db.prepare(
                'SELECT COUNT(*) AS count FROM memberships WHERE group_id = ?'
            ).get(groupId);
            return row ? parseInt(row.count, 10) : 0;
        }
    }

    static async getMembership(userId, groupId) {
        if (this.isPostgres()) {
            const result = await db.query(
                'SELECT * FROM memberships WHERE user_id = $1 AND group_id = $2',
                [userId, groupId]
            );
            return result.rows[0] || null;
        } else {
            return db.prepare(
                'SELECT * FROM memberships WHERE user_id = ? AND group_id = ?'
            ).get(userId, groupId) || null;
        }
    }

    static async listMembers(groupId) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT u.id, u.name, u.email
                FROM users u
                JOIN memberships m ON u.id = m.user_id
                WHERE m.group_id = $1
            `, [groupId]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT u.id, u.name, u.email
                FROM users u
                JOIN memberships m ON u.id = m.user_id
                WHERE m.group_id = ?
            `).all(groupId) || [];
        }
    }

    // --- Meetings ---
    static async createMeeting(groupId, title, startTime, endTime, location) {
        if (this.isPostgres()) {
            const result = await db.query(`
                INSERT INTO meetings (group_id, title, start_time, end_time, location)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING id
            `, [groupId, title, startTime, endTime, location]);
            return result.rows[0].id;
        } else {
            const stmt = db.prepare(`
                INSERT INTO meetings (group_id, title, start_time, end_time, location)
                VALUES (?, ?, ?, ?, ?)
            `);
            const info = stmt.run(groupId, title, startTime, endTime, location);
            return info.lastInsertRowid;
        }
    }

    static async listMeetingsByGroup(groupId) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT *
                FROM meetings
                WHERE group_id = $1
                ORDER BY start_time ASC
            `, [groupId]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT *
                FROM meetings
                WHERE group_id = ?
                ORDER BY start_time ASC
            `).all(groupId) || [];
        }
    }

    static async findOverlappingMeeting(groupId, startTime, endTime) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT *
                FROM meetings
                WHERE group_id = $1
                  AND start_time < $3
                  AND end_time > $2
                LIMIT 1
            `, [groupId, startTime, endTime]);
            return result.rows[0] || null;
        } else {
            return db.prepare(`
                SELECT *
                FROM meetings
                WHERE group_id = ?
                  AND start_time < ?
                  AND end_time > ?
                LIMIT 1
            `).get(groupId, endTime, startTime) || null;
        }
    }

    static async listUpcomingByUser(userId) {
        const now = new Date().toISOString();
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT DISTINCT m.*, g.name AS group_name
                FROM meetings m
                JOIN groups g ON m.group_id = g.id
                LEFT JOIN memberships ms ON g.id = ms.group_id
                WHERE (ms.user_id = $1 OR g.owner_id = $1)
                  AND m.start_time >= $2
                ORDER BY m.start_time ASC
            `, [userId, now]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT DISTINCT m.*, g.name AS group_name
                FROM meetings m
                JOIN groups g ON m.group_id = g.id
                LEFT JOIN memberships ms ON g.id = ms.group_id
                WHERE (ms.user_id = ? OR g.owner_id = ?)
                  AND m.start_time >= ?
                ORDER BY m.start_time ASC
            `).all(userId, userId, now) || [];
        }
    }

    static async listAllMeetingsByUser(userId) {
        if (this.isPostgres()) {
            const result = await db.query(`
                SELECT DISTINCT m.*, g.name AS group_name
                FROM meetings m
                JOIN groups g ON m.group_id = g.id
                LEFT JOIN memberships ms ON g.id = ms.group_id
                WHERE ms.user_id = $1 OR g.owner_id = $1
                ORDER BY m.start_time DESC
            `, [userId]);
            return result.rows || [];
        } else {
            return db.prepare(`
                SELECT DISTINCT m.*, g.name AS group_name
                FROM meetings m
                JOIN groups g ON m.group_id = g.id
                LEFT JOIN memberships ms ON g.id = ms.group_id
                WHERE ms.user_id = ? OR g.owner_id = ?
                ORDER BY m.start_time DESC
            `).all(userId, userId) || [];
        }
    }
}

module.exports = GroupRepository;