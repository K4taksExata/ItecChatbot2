const { getDatabase } = require('./DatabaseService');
const { encrypt, decrypt } = require('../utils/crypto');

/**
 * Carregar bot por ID
 */
async function getBot(botId) {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM bots WHERE id = $1', [botId]);
    const bot = res.rows[0];
    
    if (!bot) return null;
    
    // Buscar QAs da tabela separada
    const qaRes = await db.query('SELECT * FROM bot_qa WHERE "botId" = $1 ORDER BY "createdAt" ASC', [botId]);

    return {
        ...bot,
        openaiApiKey: decrypt(bot.openaiApiKey),
        uploadedFiles: bot.uploadedFiles ? JSON.parse(bot.uploadedFiles) : [],
        qa: qaRes.rows
    };
}

/**
 * Criar novo bot
 */
async function createBot(botData) {
    const db = getDatabase();
    
    const bot = {
        id: botData.id || `bot_${Date.now()}`,
        name: botData.name,
        openaiApiKey: botData.openaiApiKey || '',
        model: botData.model || 'gpt-3.5-turbo',
        maxTokens: botData.maxTokens || 500,
        temperature: botData.temperature || 0.7,
        systemPrompt: botData.systemPrompt || '',
        uploadedFiles: botData.uploadedFiles || [],
        lastActivity: botData.lastActivity || null,
        userId: botData.userId || null,
        adminId: botData.adminId || null,
        createdAt: botData.createdAt || new Date().toISOString(),
        ignoreGroups: botData.ignoreGroups !== undefined ? !!botData.ignoreGroups : true,
        operationMode: botData.operationMode || 'standard',
        adminPhoneNumber: botData.adminPhoneNumber || null
    };
    
    await db.query(`
        INSERT INTO bots (
            id, name, "openaiApiKey", model, "maxTokens", temperature, "systemPrompt",
            "uploadedFiles", "lastActivity", "userId", "adminId", "createdAt", "ignoreGroups", "operationMode", "adminPhoneNumber"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
    `, [
        bot.id,
        bot.name,
        encrypt(bot.openaiApiKey),
        bot.model,
        bot.maxTokens,
        bot.temperature,
        bot.systemPrompt,
        JSON.stringify(bot.uploadedFiles),
        bot.lastActivity,
        bot.userId,
        bot.adminId,
        bot.createdAt,
        bot.ignoreGroups,
        bot.operationMode,
        bot.adminPhoneNumber
    ]);

    // Inserir QAs se existirem
    if (botData.qa && Array.isArray(botData.qa)) {
        for (const item of botData.qa) {
            await addBotQA(bot.id, item.question, item.answer, item.id);
        }
    }
    
    return bot;
}

/**
 * Métodos para QA
 */
async function listBotQA(botId) {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM bot_qa WHERE "botId" = $1 ORDER BY "createdAt" ASC', [botId]);
    return res.rows;
}

async function addBotQA(botId, question, answer, id = null) {
    const db = getDatabase();
    const qaId = id || `qa_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const createdAt = new Date().toISOString();
    
    await db.query(`
        INSERT INTO bot_qa (id, "botId", question, answer, "createdAt")
        VALUES ($1, $2, $3, $4, $5)
    `, [qaId, botId, question, answer, createdAt]);
    
    return { id: qaId, botId, question, answer, createdAt };
}

async function updateBotQA(qaId, question, answer) {
    const db = getDatabase();
    await db.query(`
        UPDATE bot_qa SET question = $1, answer = $2 WHERE id = $3
    `, [question, answer, qaId]);
    return true;
}

async function deleteBotQA(qaId) {
    const db = getDatabase();
    await db.query('DELETE FROM bot_qa WHERE id = $1', [qaId]);
    return true;
}

/**
 * Atualizar bot
 */
async function updateBot(botId, updates) {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM bots WHERE id = $1', [botId]);
    const existing = res.rows[0];
    if (!existing) {
        throw new Error('Bot não encontrado');
    }
    
    const fields = [];
    const values = [];
    let count = 1;
    
    if (updates.name !== undefined) { fields.push(`name = $${count++}`); values.push(updates.name); }
    if (updates.openaiApiKey !== undefined) { fields.push(`"openaiApiKey" = $${count++}`); values.push(encrypt(updates.openaiApiKey)); }
    if (updates.model !== undefined) { fields.push(`model = $${count++}`); values.push(updates.model); }
    if (updates.maxTokens !== undefined) { fields.push(`"maxTokens" = $${count++}`); values.push(updates.maxTokens); }
    if (updates.temperature !== undefined) { fields.push(`temperature = $${count++}`); values.push(updates.temperature); }
    if (updates.systemPrompt !== undefined) { fields.push(`"systemPrompt" = $${count++}`); values.push(updates.systemPrompt); }
    if (updates.uploadedFiles !== undefined) { fields.push(`"uploadedFiles" = $${count++}`); values.push(JSON.stringify(updates.uploadedFiles)); }
    if (updates.lastActivity !== undefined) { fields.push(`"lastActivity" = $${count++}`); values.push(updates.lastActivity); }
    if (updates.userId !== undefined) { fields.push(`"userId" = $${count++}`); values.push(updates.userId); }
    if (updates.adminId !== undefined) { fields.push(`"adminId" = $${count++}`); values.push(updates.adminId); }
    if (updates.ignoreGroups !== undefined) { fields.push(`"ignoreGroups" = $${count++}`); values.push(!!updates.ignoreGroups); }
    if (updates.adminPhoneNumber !== undefined) { fields.push(`"adminPhoneNumber" = $${count++}`); values.push(updates.adminPhoneNumber); }
    if (updates.operationMode !== undefined) { fields.push(`"operationMode" = $${count++}`); values.push(updates.operationMode); }
    if (updates.openaiAssistantId !== undefined) { fields.push(`"openaiAssistantId" = $${count++}`); values.push(updates.openaiAssistantId); }
    if (updates.openaiVectorStoreId !== undefined) { fields.push(`"openaiVectorStoreId" = $${count++}`); values.push(updates.openaiVectorStoreId); }
    
    if (fields.length === 0) {
        return await getBot(botId);
    }
    
    values.push(botId);
    const sql = `UPDATE bots SET ${fields.join(', ')} WHERE id = $${count}`;
    await db.query(sql, values);
    
    return await getBot(botId);
}

/**
 * Deletar bot
 */
async function deleteBot(botId) {
    const db = getDatabase();
    
    try {
        // Limpar dependências para evitar erro de Foreign Key
        await db.query('DELETE FROM messages WHERE botid = $1', [botId]).catch(() => {});
        await db.query('DELETE FROM chats WHERE "botId" = $1', [botId]).catch(() => {});
        await db.query('DELETE FROM contacts WHERE "botId" = $1', [botId]).catch(() => {});
        await db.query('DELETE FROM bot_qa WHERE "botId" = $1', [botId]).catch(() => {});
    } catch (e) {
        console.error('Erro ao limpar dependências do bot:', e);
    }

    await db.query('DELETE FROM bots WHERE id = $1', [botId]);
    return true;
}

/**
 * Listar todos os bots
 */
async function listBots(userId = null, isAdmin = false) {
    const db = getDatabase();
    let query = 'SELECT * FROM bots';
    let params = [];
    
    if (!isAdmin && userId) {
        query += ' WHERE ("userId" = $1 OR "adminId" = $2)';
        params.push(userId, userId);
    }
    
    query += ' ORDER BY "createdAt" DESC';
    const res = await db.query(query, params);
    const botsData = res.rows;

    const enrichedBots = [];
    for (const bot of botsData) {
        const qaRes = await db.query('SELECT * FROM bot_qa WHERE "botId" = $1', [bot.id]);
        enrichedBots.push({
            ...bot,
            openaiApiKey: decrypt(bot.openaiApiKey),
            uploadedFiles: bot.uploadedFiles ? JSON.parse(bot.uploadedFiles) : [],
            qa: qaRes.rows
        });
    }
    return enrichedBots;
}

module.exports = {
    getBot,
    createBot,
    updateBot,
    deleteBot,
    listBots,
    listBotQA,
    addBotQA,
    updateBotQA,
    deleteBotQA
};
;
