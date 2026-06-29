const { getDatabase } = require('./DatabaseService');

class HistoryService {
    async saveMessage(botId, userId, role, content, messageId = null, senderName = null) {
        if (!userId || userId.endsWith('@broadcast') || userId.endsWith('@g.us')) return;
        const db = getDatabase();
        if (!db) return;

        try {
            const idToSave = messageId || `msg_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
            await db.query(`
                INSERT INTO messages (id, botid, userid, role, content, timestamp, "senderName")
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                ON CONFLICT (id) DO NOTHING
            `, [idToSave, botId, userId, role, content, new Date().toISOString(), senderName]);
        } catch (error) {
            console.error('❌ Erro ao salvar histórico:', error);
        }
    }

    async getHistory(botId, userId, limit = 50) {
        const db = getDatabase();
        if (!db) return [];

        try {
            const res = await db.query(`
                SELECT id, role AS direction, role, content, reaction, "senderName", timestamp AS "createdAt", timestamp FROM messages 
                WHERE botid = $1 AND userid = $2
                ORDER BY timestamp DESC
                LIMIT $3
            `, [botId, userId, limit]);
            const rows = res.rows;
            return rows.reverse(); // Ordem cronológica para o bot
        } catch (error) {
            console.error('❌ Erro ao ler histórico:', error);
            return [];
        }
    }

    async updateReaction(messageId, reaction) {
        const db = getDatabase();
        if (!db) return;

        try {
            await db.query(`
                UPDATE messages SET reaction = $1 WHERE id = $2
            `, [reaction || null, messageId]);
        } catch (error) {
            console.error('❌ Erro ao atualizar reação no banco:', error);
        }
    }
}

module.exports = new HistoryService();

