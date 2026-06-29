const db = require('../services/DatabaseService');

async function getQuickMessages(req, res, next) {
    try {
        const result = await db.query('SELECT * FROM quick_messages ORDER BY shortcut ASC');
        return res.json({ success: true, quickMessages: result.rows });
    } catch (error) {
        console.error('Erro ao listar mensagens rápidas:', error);
        next(error);
    }
}

async function saveQuickMessage(req, res, next) {
    try {
        const { id, shortcut, content } = req.body;
        
        if (!shortcut || !content) {
            return res.status(400).json({ success: false, error: 'Atalho e conteúdo são obrigatórios.' });
        }

        // Validar que o atalho começa com /
        let cleanShortcut = shortcut.trim();
        if (!cleanShortcut.startsWith('/')) {
            cleanShortcut = '/' + cleanShortcut;
        }
        
        // Impedir espaços no atalho
        if (cleanShortcut.includes(' ')) {
            return res.status(400).json({ success: false, error: 'O atalho não pode conter espaços.' });
        }

        if (id) {
            // Update
            const checkRes = await db.query('SELECT * FROM quick_messages WHERE shortcut = $1 AND id <> $2', [cleanShortcut, id]);
            if (checkRes.rows.length > 0) {
                return res.status(400).json({ success: false, error: `O atalho "${cleanShortcut}" já está em uso.` });
            }

            const updateRes = await db.query(
                'UPDATE quick_messages SET shortcut = $1, content = $2 WHERE id = $3 RETURNING *',
                [cleanShortcut, content.trim(), id]
            );
            return res.json({ success: true, quickMessage: updateRes.rows[0] });
        } else {
            // Insert
            const checkRes = await db.query('SELECT * FROM quick_messages WHERE shortcut = $1', [cleanShortcut]);
            if (checkRes.rows.length > 0) {
                return res.status(400).json({ success: false, error: `O atalho "${cleanShortcut}" já está em uso.` });
            }

            const insertRes = await db.query(
                'INSERT INTO quick_messages (shortcut, content) VALUES ($1, $2) RETURNING *',
                [cleanShortcut, content.trim()]
            );
            return res.json({ success: true, quickMessage: insertRes.rows[0] });
        }
    } catch (error) {
        console.error('Erro ao salvar mensagem rápida:', error);
        next(error);
    }
}

async function deleteQuickMessage(req, res, next) {
    try {
        const { id } = req.params;
        if (!id) {
            return res.status(400).json({ success: false, error: 'ID é obrigatório.' });
        }

        await db.query('DELETE FROM quick_messages WHERE id = $1', [id]);
        return res.json({ success: true, message: 'Mensagem rápida excluída com sucesso.' });
    } catch (error) {
        console.error('Erro ao excluir mensagem rápida:', error);
        next(error);
    }
}

module.exports = {
    getQuickMessages,
    saveQuickMessage,
    deleteQuickMessage
};
