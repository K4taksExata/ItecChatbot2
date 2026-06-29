const { getDatabase } = require('./DatabaseService');

class ContactService {
    getIo() {
        try {
            const BotManagerService = require('./BotManagerService');
            return BotManagerService.io;
        } catch (e) {
            console.error('Erro ao obter Socket.io no ContactService:', e);
            return null;
        }
    }

    async createOrUpdateContact(botId, name, phoneNumber, jid, profilePicUrl = null) {
        if (jid && (jid.endsWith('@broadcast') || jid.endsWith('@g.us'))) return null;
        const db = getDatabase();
        if (!db) return null;

        try {
            const cleanPhone = phoneNumber.replace(/\D/g, '');
            const cleanJid = jid || `${cleanPhone}@s.whatsapp.net`;
            const cleanName = name || `Contato ${cleanPhone}`;
            const now = new Date().toISOString();
            const contactId = `contact_${botId}_${cleanPhone}`;

            // Verifica se o contato já existe
            const res = await db.query(
                'SELECT * FROM contacts WHERE "botId" = $1 AND "phoneNumber" = $2',
                [botId, cleanPhone]
            );

            let contactData = null;
            if (res.rows.length > 0) {
                let updateQuery = `
                    UPDATE contacts 
                    SET name = $1, jid = $2, "updatedAt" = $3
                `;
                const queryParams = [cleanName, cleanJid, now, botId, cleanPhone];
                let paramIndex = 6;
                if (profilePicUrl) {
                    updateQuery += `, "profilePicUrl" = $${paramIndex}`;
                    queryParams.push(profilePicUrl);
                    paramIndex++;
                }
                updateQuery += ` WHERE "botId" = $4 AND "phoneNumber" = $5 RETURNING *`;
                
                const updateRes = await db.query(updateQuery, queryParams);
                contactData = updateRes.rows[0];
            } else {
                const insertRes = await db.query(`
                    INSERT INTO contacts (id, "botId", name, "phoneNumber", jid, "profilePicUrl", "createdAt", "updatedAt")
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                    RETURNING *
                `, [contactId, botId, cleanName, cleanPhone, cleanJid, profilePicUrl, now, now]);
                contactData = insertRes.rows[0];
            }

            // Atualiza o nome e foto correspondente na tabela chats se o chat existir, e notifica o painel
            let chatUpdateQuery = `
                UPDATE chats
                SET "contactName" = $1, "updatedAt" = $2
            `;
            const chatParams = [cleanName, now, botId, cleanJid];
            let chatParamIndex = 5;
            if (profilePicUrl) {
                chatUpdateQuery += `, "profilePicUrl" = $${chatParamIndex}`;
                chatParams.push(profilePicUrl);
                chatParamIndex++;
            }
            chatUpdateQuery += ` WHERE "botId" = $3 AND "contactJid" = $4 RETURNING *`;

            const chatUpdateRes = await db.query(chatUpdateQuery, chatParams);

            if (chatUpdateRes.rows.length > 0) {
                const io = this.getIo();
                if (io) {
                    io.emit('chat-updated', chatUpdateRes.rows[0]);
                }
            }

            return contactData;
        } catch (error) {
            console.error('❌ Erro no ContactService.createOrUpdateContact:', error);
            return null;
        }
    }

    async listContacts(botId) {
        const db = getDatabase();
        if (!db) return [];

        try {
            const res = await db.query(
                'SELECT * FROM contacts WHERE "botId" = $1 ORDER BY name ASC',
                [botId]
            );
            return res.rows;
        } catch (error) {
            console.error('❌ Erro ao listar contatos:', error);
            return [];
        }
    }

    async deleteContact(botId, contactId) {
        const db = getDatabase();
        if (!db) return false;

        try {
            await db.query(
                'DELETE FROM contacts WHERE "botId" = $1 AND id = $2',
                [botId, contactId]
            );
            return true;
        } catch (error) {
            console.error('❌ Erro ao deletar contato:', error);
            return false;
        }
    }

    async syncFromChats(botId) {
        const db = getDatabase();
        if (!db) return 0;

        try {
            // Pega os chats existentes desse bot
            const chatsRes = await db.query(
                'SELECT * FROM chats WHERE "botId" = $1',
                [botId]
            );

            let importedCount = 0;
            const BotManagerService = require('./BotManagerService');
            const botInstance = BotManagerService.activeBots.get(botId);
            const sock = botInstance && botInstance.isConnected ? botInstance.sock : null;

            for (const chat of chatsRes.rows) {
                const jid = chat.contactJid;
                if (!jid || jid.includes('@g.us') || jid.endsWith('@broadcast')) continue;
                const phoneNumber = jid.split('@')[0];
                const name = chat.contactName || `Contato ${phoneNumber}`;
                
                let profilePicUrl = chat.profilePicUrl || null;
                if (!profilePicUrl && sock) {
                    try {
                        profilePicUrl = await sock.profilePictureUrl(jid, 'image').catch(() => null);
                    } catch (e) {}
                }
                
                const contact = await this.createOrUpdateContact(botId, name, phoneNumber, jid, profilePicUrl);
                if (contact) importedCount++;
            }
            return importedCount;
        } catch (error) {
            console.error('❌ Erro no ContactService.syncFromChats:', error);
            return 0;
        }
    }

    async saveLidMapping(lid, jid) {
        const db = getDatabase();
        if (!db || !lid || !jid) return;
        try {
            await db.query(`
                INSERT INTO lid_mappings (lid, jid)
                VALUES ($1, $2)
                ON CONFLICT (lid) DO UPDATE SET jid = $2
            `, [lid, jid]);
        } catch (error) {
            console.error('❌ Erro ao salvar lid mapping:', error);
        }
    }

    async getJidByLid(lid) {
        const db = getDatabase();
        if (!db || !lid) return null;
        try {
            const res = await db.query(
                'SELECT jid FROM lid_mappings WHERE lid = $1',
                [lid]
            );
            return res.rows.length > 0 ? res.rows[0].jid : null;
        } catch (error) {
            console.error('❌ Erro ao buscar jid por lid:', error);
            return null;
        }
    }

    async getLidByJid(jid) {
        const db = getDatabase();
        if (!db || !jid) return null;
        try {
            const res = await db.query(
                'SELECT lid FROM lid_mappings WHERE jid = $1',
                [jid]
            );
            return res.rows.length > 0 ? res.rows[0].lid : null;
        } catch (error) {
            console.error('❌ Erro ao buscar lid por jid:', error);
            return null;
        }
    }
}

module.exports = new ContactService();
