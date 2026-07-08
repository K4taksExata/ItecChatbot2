const { getDatabase } = require('./DatabaseService');

class ChatService {
    // Retorna o objeto do Socket.io do singleton BotManagerService para evitar dependência circular
    getIo() {
        try {
            const BotManagerService = require('./BotManagerService');
            return BotManagerService.io;
        } catch (e) {
            console.error('Erro ao obter Socket.io no ChatService:', e);
            return null;
        }
    }

    async resolveAndMergeChats(db, botId, canonicalJid, jidList) {
        if (!db || !botId || !canonicalJid || !jidList || jidList.length <= 1) return;

        try {
            const res = await db.query(
                'SELECT * FROM chats WHERE "botId" = $1 AND "contactJid" = ANY($2) ORDER BY "updatedAt" DESC',
                [botId, jidList]
            );

            if (res.rows.length <= 1) {
                if (res.rows.length === 1) {
                    const chat = res.rows[0];
                    const canonicalId = `chat_${botId}_${canonicalJid.split('@')[0]}`;
                    if (chat.contactJid !== canonicalJid || chat.id !== canonicalId) {
                        console.log(`[Merge] Atualizando chat único ${chat.id} para JID e ID canônicos: ${canonicalJid}`);
                        await db.query(
                            'UPDATE chats SET "contactJid" = $1, id = $2 WHERE id = $3',
                            [canonicalJid, canonicalId, chat.id]
                        );
                    }
                }
                return;
            }

            console.log(`🔍 [Merge] Detectados ${res.rows.length} chats para o contato ${canonicalJid}. Iniciando mesclagem...`);

            let primaryChat = res.rows.find(c => c.contactJid === canonicalJid) || res.rows[0];
            const canonicalId = `chat_${botId}_${canonicalJid.split('@')[0]}`;
            const chatsToDelete = res.rows.filter(c => c.id !== primaryChat.id);

            for (const dupChat of chatsToDelete) {
                console.log(`   -> Mesclando duplicado: ${dupChat.id} (JID: ${dupChat.contactJid}) para o principal: ${primaryChat.id}`);

                if (dupChat.contactJid !== canonicalJid) {
                    await db.query(
                        'UPDATE messages SET userid = $1 WHERE botid = $2 AND userid = $3',
                        [canonicalJid, botId, dupChat.contactJid]
                    );
                }

                if (primaryChat.status === 'finished' && dupChat.status === 'attending') {
                    primaryChat.status = 'attending';
                    primaryChat.attendantId = dupChat.attendantId;
                } else if (primaryChat.status === 'waiting' && dupChat.status === 'attending') {
                    primaryChat.status = 'attending';
                    primaryChat.attendantId = dupChat.attendantId;
                }

                await db.query('DELETE FROM chats WHERE id = $1', [dupChat.id]);

                const io = this.getIo();
                if (io) {
                    io.emit('chat-merged', {
                        botId: botId,
                        oldJid: dupChat.contactJid,
                        newJid: canonicalJid,
                        deletedChatId: dupChat.id,
                        chat: {
                            ...primaryChat,
                            id: canonicalId,
                            contactJid: canonicalJid
                        }
                    });
                }
            }

            await db.query(
                'UPDATE chats SET "contactJid" = $1, id = $2, status = $3, "attendantId" = $4 WHERE id = $5',
                [canonicalJid, canonicalId, primaryChat.status, primaryChat.attendantId, primaryChat.id]
            );

        } catch (error) {
            console.error('❌ Erro no ChatService.resolveAndMergeChats:', error);
        }
    }

    async createOrUpdateChat(botId, contactJid, contactName, status = 'waiting', profilePicUrl = null) {
        if (!contactJid || contactJid.endsWith('@broadcast') || contactJid.endsWith('@g.us')) return null;
        const db = getDatabase();
        if (!db) return null;

        try {
            const ContactService = require('./ContactService');
            let canonicalJid = contactJid;
            let alternateJid = null;

            if (contactJid.endsWith('@lid')) {
                const resolved = await ContactService.getJidByLid(contactJid);
                if (resolved) {
                    canonicalJid = resolved;
                    alternateJid = contactJid;
                }
            } else if (contactJid.endsWith('@s.whatsapp.net')) {
                const resolvedLid = await ContactService.getLidByJid(contactJid);
                if (resolvedLid) {
                    alternateJid = resolvedLid;
                }
            }

            const jidList = [canonicalJid];
            if (alternateJid) jidList.push(alternateJid);

            // Mesclar chats duplicados antes de qualquer operação
            await this.resolveAndMergeChats(db, botId, canonicalJid, jidList);

            // Busca se existe esse contato salvo na tabela de contatos (agenda)
            let finalContactName = contactName || 'Cliente WhatsApp';

            const contactRes = await db.query(
                'SELECT name, "profilePicUrl" FROM contacts WHERE "botId" = $1 AND jid = ANY($2)',
                [botId, jidList]
            );
            
            let finalProfilePicUrl = profilePicUrl;
            if (contactRes.rows.length > 0) {
                if (contactRes.rows[0].name) {
                    finalContactName = contactRes.rows[0].name;
                }
                if (!finalProfilePicUrl && contactRes.rows[0].profilePicUrl) {
                    finalProfilePicUrl = contactRes.rows[0].profilePicUrl;
                }
            }

            const contactNameClean = finalContactName;
            const now = new Date().toISOString();

            // Verifica se o chat já existe usando canonical ou alternate
            const res = await db.query(
                'SELECT * FROM chats WHERE "botId" = $1 AND "contactJid" = ANY($2)',
                [botId, jidList]
            );

            let chatData = null;

            if (res.rows.length > 0) {
                const existingChat = res.rows[0];
                let updateQuery = `
                    UPDATE chats 
                    SET "contactName" = $1, "updatedAt" = $2, "contactJid" = $3
                `;
                const queryParams = [contactNameClean, now, canonicalJid, botId, existingChat.contactJid];
                let paramIndex = 6;

                if (existingChat.status === 'finished') {
                    updateQuery += `, status = 'waiting'`;
                }

                if (finalProfilePicUrl) {
                    updateQuery += `, "profilePicUrl" = $${paramIndex}`;
                    queryParams.push(finalProfilePicUrl);
                    paramIndex++;
                }

                updateQuery += ` WHERE "botId" = $4 AND "contactJid" = $5 RETURNING *`;
                
                const updateRes = await db.query(updateQuery, queryParams);
                chatData = updateRes.rows[0];
            } else {
                // Insere novo chat como "Aguardando" por padrão
                const chatId = `chat_${botId}_${canonicalJid.split('@')[0]}`;
                const insertRes = await db.query(`
                    INSERT INTO chats (id, "botId", "contactJid", "contactName", status, "profilePicUrl", "createdAt", "updatedAt")
                    VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                    RETURNING *
                `, [chatId, botId, canonicalJid, contactNameClean, status, finalProfilePicUrl, now, now]);
                chatData = insertRes.rows[0];
            }

            // Notifica via Socket.IO
            const io = this.getIo();
            if (io) {
                io.emit('chat-updated', chatData);
            }

            return chatData;
        } catch (error) {
            console.error('❌ Erro no ChatService.createOrUpdateChat:', error);
            return null;
        }
    }

    async setChatNeedsHuman(botId, contactJid, needsHuman = true) {
        const db = getDatabase();
        if (!db) return null;

        try {
            const ContactService = require('./ContactService');
            let canonicalJid = contactJid;
            let alternateJid = null;

            if (contactJid.endsWith('@lid')) {
                const resolved = await ContactService.getJidByLid(contactJid);
                if (resolved) {
                    canonicalJid = resolved;
                    alternateJid = contactJid;
                }
            } else if (contactJid.endsWith('@s.whatsapp.net')) {
                const resolvedLid = await ContactService.getLidByJid(contactJid);
                if (resolvedLid) {
                    alternateJid = resolvedLid;
                }
            }

            const jidList = [canonicalJid];
            if (alternateJid) jidList.push(alternateJid);

            const now = new Date().toISOString();

            const res = await db.query(`
                UPDATE chats 
                SET "needsHuman" = $1, "updatedAt" = $2
                WHERE "botId" = $3 AND "contactJid" = ANY($4)
                RETURNING *
            `, [needsHuman, now, botId, jidList]);

            if (res.rows.length > 0) {
                const chatData = res.rows[0];
                const io = this.getIo();
                if (io) {
                    io.emit('chat-updated', chatData);
                    if (needsHuman) {
                        io.emit('human-intervention-needed', {
                            botId: botId,
                            contactJid: canonicalJid,
                            contactName: chatData.contactName
                        });
                    }
                }
                return chatData;
            }
            return null;
        } catch (error) {
            console.error('❌ Erro no ChatService.setChatNeedsHuman:', error);
            return null;
        }
    }

    async captureChat(botId, contactJid, attendantId, attendantName) {
        const db = getDatabase();
        if (!db) return null;

        try {
            const ContactService = require('./ContactService');
            let canonicalJid = contactJid;
            let alternateJid = null;

            if (contactJid.endsWith('@lid')) {
                const resolved = await ContactService.getJidByLid(contactJid);
                if (resolved) {
                    canonicalJid = resolved;
                    alternateJid = contactJid;
                }
            } else if (contactJid.endsWith('@s.whatsapp.net')) {
                const resolvedLid = await ContactService.getLidByJid(contactJid);
                if (resolvedLid) {
                    alternateJid = resolvedLid;
                }
            }

            const jidList = [canonicalJid];
            if (alternateJid) jidList.push(alternateJid);

            // Mesclar chats duplicados antes de qualquer operação
            await this.resolveAndMergeChats(db, botId, canonicalJid, jidList);

            const now = new Date().toISOString();
            
            // 1. Verifica se o chat já existe no banco usando canonical ou alternate

            const checkRes = await db.query(
                'SELECT * FROM chats WHERE "botId" = $1 AND "contactJid" = ANY($2)',
                [botId, jidList]
            );

            let chatData = null;

            if (checkRes.rows.length > 0) {
                const existingChat = checkRes.rows[0];
                // Se existe, atualiza migrando para o canonicalJid
                const res = await db.query(`
                    UPDATE chats 
                    SET status = 'attending', "attendantId" = $1, "updatedAt" = $2, "contactJid" = $3, "needsHuman" = FALSE
                    WHERE "botId" = $4 AND "contactJid" = $5
                    RETURNING *
                `, [attendantId, now, canonicalJid, botId, existingChat.contactJid]);
                chatData = res.rows[0];
            } else {
                // Se não existe, precisamos criar o chat diretamente como 'attending'!
                // Busca se existe esse contato salvo na tabela de contatos para pegar o nome correto
                let contactName = 'Cliente WhatsApp';
                let profilePicUrl = null;
                const contactRes = await db.query(
                    'SELECT name, "profilePicUrl" FROM contacts WHERE "botId" = $1 AND jid = ANY($2)',
                    [botId, jidList]
                );
                if (contactRes.rows.length > 0) {
                    contactName = contactRes.rows[0].name || contactName;
                    profilePicUrl = contactRes.rows[0].profilePicUrl || null;
                } else {
                    const cleanPhone = canonicalJid.split('@')[0];
                    contactName = `Contato ${cleanPhone}`;
                }

                const chatId = `chat_${botId}_${canonicalJid.split('@')[0]}`;
                const insertRes = await db.query(`
                    INSERT INTO chats (id, "botId", "contactJid", "contactName", status, "attendantId", "profilePicUrl", "createdAt", "updatedAt", "needsHuman")
                    VALUES ($1, $2, $3, $4, 'attending', $5, $6, $7, $7, FALSE)
                    RETURNING *
                `, [chatId, botId, canonicalJid, contactName, attendantId, profilePicUrl, now]);
                chatData = insertRes.rows[0];
            }

            // Emite notificação de captura
            const io = this.getIo();
            if (io) {
                io.emit('chat-captured', {
                    chat: chatData,
                    attendantName: attendantName
                });
                // E também emite chat-updated para atualizar a lista
                io.emit('chat-updated', chatData);
            }

            // Envia mensagem via WhatsApp informando que o atendimento foi capturado (assíncrono)
            try {
                const BotManagerService = require('./BotManagerService');
                const botInstance = await BotManagerService.getBotInstance(botId);
                if (botInstance && botInstance.isConnected) {
                    botInstance.sendMessage(
                        canonicalJid,
                        `Atendimento Capturado pelo atendente *${attendantName}*`,
                        null,
                        "Sistema"
                    ).catch(err => console.error('❌ Erro ao enviar mensagem de captura via WhatsApp:', err));
                }
            } catch (err) {
                console.error('❌ Erro ao obter instância do bot para mensagem de captura:', err);
            }

            return chatData;
        } catch (error) {
            console.error('❌ Erro no ChatService.captureChat:', error);
            return null;
        }
    }

    async releaseChat(botId, contactJid) {
        const db = getDatabase();
        if (!db) return null;

        try {
            const ContactService = require('./ContactService');
            let canonicalJid = contactJid;
            let alternateJid = null;

            if (contactJid.endsWith('@lid')) {
                const resolved = await ContactService.getJidByLid(contactJid);
                if (resolved) {
                    canonicalJid = resolved;
                    alternateJid = contactJid;
                }
            } else if (contactJid.endsWith('@s.whatsapp.net')) {
                const resolvedLid = await ContactService.getLidByJid(contactJid);
                if (resolvedLid) {
                    alternateJid = resolvedLid;
                }
            }

            const jidList = [canonicalJid];
            if (alternateJid) jidList.push(alternateJid);

            // Mesclar chats duplicados antes de qualquer operação
            await this.resolveAndMergeChats(db, botId, canonicalJid, jidList);

            const now = new Date().toISOString();

            const res = await db.query(`
                UPDATE chats 
                SET status = 'waiting', "attendantId" = NULL, "updatedAt" = $1, "contactJid" = $2
                WHERE "botId" = $3 AND "contactJid" = ANY($4)
                RETURNING *
            `, [now, canonicalJid, botId, jidList]);

            if (res.rows.length === 0) return null;
            const chatData = res.rows[0];

            // Emite notificação de liberação (devolvido ao bot)
            const io = this.getIo();
            if (io) {
                io.emit('chat-released', {
                    chat: chatData
                });
            }

            return chatData;
        } catch (error) {
            console.error('❌ Erro no ChatService.releaseChat:', error);
            return null;
        }
    }

    async finishChat(botId, contactJid, attendantName = 'Atendente') {
        const db = getDatabase();
        if (!db) return null;

        try {
            const ContactService = require('./ContactService');
            let canonicalJid = contactJid;
            let alternateJid = null;

            if (contactJid.endsWith('@lid')) {
                const resolved = await ContactService.getJidByLid(contactJid);
                if (resolved) {
                    canonicalJid = resolved;
                    alternateJid = contactJid;
                }
            } else if (contactJid.endsWith('@s.whatsapp.net')) {
                const resolvedLid = await ContactService.getLidByJid(contactJid);
                if (resolvedLid) {
                    alternateJid = resolvedLid;
                }
            }

            const jidList = [canonicalJid];
            if (alternateJid) jidList.push(alternateJid);

            // Mesclar chats duplicados antes de qualquer operação
            await this.resolveAndMergeChats(db, botId, canonicalJid, jidList);

            const now = new Date().toISOString();

            const res = await db.query(`
                UPDATE chats 
                SET status = 'finished', "attendantId" = NULL, "updatedAt" = $1, "contactJid" = $2
                WHERE "botId" = $3 AND "contactJid" = ANY($4)
                RETURNING *
            `, [now, canonicalJid, botId, jidList]);

            if (res.rows.length === 0) return null;
            const chatData = res.rows[0];

            // Emite notificação de liberação/finalização
            const io = this.getIo();
            if (io) {
                io.emit('chat-released', {
                    chat: chatData
                });
            }

            // Enviar mensagem de encerramento configurada via WhatsApp
            try {
                const { getSetting } = require('./DatabaseService');
                const farewellTemplate = await getSetting(
                    'farewellMessageTemplate',
                    'Seu atendimento foi finalizado. Obrigado pelo contato!'
                );

                if (farewellTemplate && farewellTemplate.trim() !== '') {
                    const cleanPhone = canonicalJid.split('@')[0];
                    const farewellMessage = farewellTemplate
                        .replace(/{nome}/g, chatData.contactName || 'Cliente')
                        .replace(/{telefone}/g, cleanPhone)
                        .replace(/{atendente}/g, attendantName);

                    const BotManagerService = require('./BotManagerService');
                    const botInstance = await BotManagerService.getBotInstance(botId);
                    if (botInstance && botInstance.isConnected) {
                        botInstance.sendMessage(
                            canonicalJid,
                            farewellMessage,
                            null,
                            attendantName
                        ).catch(err => console.error('❌ Erro ao enviar mensagem de encerramento:', err));
                    }
                }
            } catch (msgErr) {
                console.error('❌ Erro ao processar envio de mensagem de encerramento:', msgErr);
            }

            return chatData;
        } catch (error) {
            console.error('❌ Erro no ChatService.finishChat:', error);
            return null;
        }
    }

    async transferChat(botId, contactJid, targetAttendantId, currentAttendantId, currentAttendantName = null) {
        const db = getDatabase();
        if (!db) return null;

        try {
            const ContactService = require('./ContactService');
            let canonicalJid = contactJid;
            let alternateJid = null;

            if (contactJid.endsWith('@lid')) {
                const resolved = await ContactService.getJidByLid(contactJid);
                if (resolved) {
                    canonicalJid = resolved;
                    alternateJid = contactJid;
                }
            } else if (contactJid.endsWith('@s.whatsapp.net')) {
                const resolvedLid = await ContactService.getLidByJid(contactJid);
                if (resolvedLid) {
                    alternateJid = resolvedLid;
                }
            }

            const jidList = [canonicalJid];
            if (alternateJid) jidList.push(alternateJid);

            // Mesclar chats duplicados antes de qualquer operação
            await this.resolveAndMergeChats(db, botId, canonicalJid, jidList);

            // 1. Obter informações do novo atendente
            const userRes = await db.query('SELECT name FROM users WHERE id = $1', [targetAttendantId]);
            if (userRes.rows.length === 0) {
                throw new Error('Atendente de destino não encontrado');
            }
            const targetAttendantName = userRes.rows[0].name;

            const now = new Date().toISOString();

            // 2. Atualizar o chat com o novo atendente
            const res = await db.query(`
                UPDATE chats 
                SET status = 'attending', "attendantId" = $1, "updatedAt" = $2, "contactJid" = $3, "needsHuman" = FALSE
                WHERE "botId" = $4 AND "contactJid" = ANY($5)
                RETURNING *
            `, [targetAttendantId, now, canonicalJid, botId, jidList]);

            if (res.rows.length === 0) return null;
            const chatData = res.rows[0];

            // 3. Emitir eventos do Socket.IO
            const io = this.getIo();
            if (io) {
                // Emite chat-transferred indicando a troca
                io.emit('chat-transferred', {
                    chat: chatData,
                    fromAttendantId: currentAttendantId,
                    toAttendantId: targetAttendantId,
                    toAttendantName: targetAttendantName
                });
                // E também emite chat-updated para atualizar a lista lateral de todos os usuários
                io.emit('chat-updated', chatData);
            }

            // Envia mensagem via WhatsApp informando que o atendimento foi transferido (assíncrono)
            try {
                let finalCurrentName = currentAttendantName || "Suporte";
                if (!currentAttendantName && currentAttendantId) {
                    const curUserRes = await db.query('SELECT name FROM users WHERE id = $1', [currentAttendantId]);
                    if (curUserRes.rows.length > 0) {
                        finalCurrentName = curUserRes.rows[0].name;
                    }
                }

                const BotManagerService = require('./BotManagerService');
                const botInstance = await BotManagerService.getBotInstance(botId);
                if (botInstance && botInstance.isConnected) {
                    botInstance.sendMessage(
                        canonicalJid,
                        `Atendimento transferido de *${finalCurrentName}* para *${targetAttendantName}*`,
                        null,
                        "Sistema"
                    ).catch(err => console.error('❌ Erro ao enviar mensagem de transferência via WhatsApp:', err));
                }
            } catch (err) {
                console.error('❌ Erro ao obter instância do bot para mensagem de transferência:', err);
            }

            return chatData;
        } catch (error) {
            console.error('❌ Erro no ChatService.transferChat:', error);
            throw error;
        }
    }

    async getChatStatus(botId, contactJid) {
        const db = getDatabase();
        if (!db) return 'waiting';

        try {
            const ContactService = require('./ContactService');
            let canonicalJid = contactJid;
            let alternateJid = null;

            if (contactJid.endsWith('@lid')) {
                const resolved = await ContactService.getJidByLid(contactJid);
                if (resolved) {
                    canonicalJid = resolved;
                    alternateJid = contactJid;
                }
            } else if (contactJid.endsWith('@s.whatsapp.net')) {
                const resolvedLid = await ContactService.getLidByJid(contactJid);
                if (resolvedLid) {
                    alternateJid = resolvedLid;
                }
            }

            const jidList = [canonicalJid];
            if (alternateJid) jidList.push(alternateJid);

            // Mesclar chats duplicados antes de qualquer operação
            await this.resolveAndMergeChats(db, botId, canonicalJid, jidList);

            const res = await db.query(
                'SELECT status FROM chats WHERE "botId" = $1 AND "contactJid" = ANY($2)',
                [botId, jidList]
            );
            if (res.rows.length === 0) return 'waiting';
            return res.rows[0].status;
        } catch (error) {
            console.error('❌ Erro ao ler status do chat:', error);
            return 'waiting';
        }
    }

    async listChats(botId = null) {
        const db = getDatabase();
        if (!db) return [];

        try {
            let sql = `
                SELECT c.*, u.name as "attendantName", b.name as "botName"
                FROM chats c
                LEFT JOIN users u ON c."attendantId" = u.id
                LEFT JOIN bots b ON c."botId" = b.id
            `;
            const params = [];
            if (botId) {
                sql += ` WHERE c."botId" = $1`;
                params.push(botId);
            }
            sql += ` ORDER BY c."updatedAt" DESC`;

            const res = await db.query(sql, params);
            return res.rows;
        } catch (error) {
            console.error('❌ Erro ao listar chats:', error);
            return [];
        }
    }
}

module.exports = new ChatService();
