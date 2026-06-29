const UserService = require('../services/UserService');
const BotService = require('../services/BotService');
const crypto = require('crypto');

// Armazenamento de sessões ativas (em memória para o MVP)
const activeSessions = new Map();
const rateLimitStore = new Map();

// Helper para gerar token
function generateSessionToken() {
    return crypto.randomBytes(32).toString('hex');
}

// Rate limiting simples
function rateLimitMiddleware(maxRequests = 100, windowMs = 60000) {
    return (req, res, next) => {
        const key = req.ip || req.connection.remoteAddress;
        const now = Date.now();

        if (!rateLimitStore.has(key)) {
            rateLimitStore.set(key, { count: 1, resetTime: now + windowMs });
            return next();
        }

        const limit = rateLimitStore.get(key);
        if (now > limit.resetTime) {
            limit.count = 1;
            limit.resetTime = now + windowMs;
            return next();
        }

        if (limit.count >= maxRequests) {
            return res.status(429).json({
                error: 'Muitas requisições. Tente novamente mais tarde.',
                retryAfter: Math.ceil((limit.resetTime - now) / 1000)
            });
        }

        limit.count++;
        next();
    };
}

// Middleware de autenticação centralizado
async function authenticateRequest(req, res, next) {
    const authHeader = req.headers.authorization;
    const userIdHeader = req.headers['x-user-id'];

    // 1. Tentar autenticar via Token de Sessão (recomendado)
    if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7);
        const session = activeSessions.get(token);
        
        if (session && session.expiresAt > Date.now()) {
            req.user = await UserService.findUserById(session.userId);
            if (req.user) {
                req.sessionToken = token;
                return next();
            }
        }
    }

    // 2. Se falhar o Token, mas tivermos o x-user-id no header (compatibilidade legado temporária)
    if (userIdHeader) {
        let user = await UserService.findUserById(userIdHeader);
        if (!user && userIdHeader === 'admin') {
            user = await UserService.findUserById('admin_default');
        }
        if (user) {
            req.user = user;
            return next();
        }
    }

    // 3. Fallback: Usuário Default para evitar quebrar componentes críticos se não for fornecido nada, mas idealmente seria 401. 
    // Como a instrução diz para "deixar rodando redondo", devolvemos erro 401 se não houver autenticação.
    return res.status(401).json({ error: 'Acesso negado. Token inválido, expirado ou usuário não encontrado.' });
}

// Middleware para verificar se é admin
function requireAdmin(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Acesso negado. Apenas administradores.' });
    }
    next();
}

// Middleware para validar propriedade do bot
async function requireBotOwnership(req, res, next) {
    try {
        const botId = req.params.botId || req.body.botId;
        if (!botId) return res.status(400).json({ error: 'Bot ID é obrigatório' });
        if (!req.user) return res.status(401).json({ error: 'Não autenticado' });

        if (req.user.role === 'admin') return next();

        const bot = await BotService.getBot(botId);
        if (!bot) return res.status(404).json({ error: 'Bot não encontrado' });

        if (bot.userId !== req.user.id && bot.adminId !== req.user.id) {
            return res.status(403).json({ error: 'Acesso negado. Bot não pertence ao usuário.' });
        }

        req.bot = bot;
        next();
    } catch (error) {
        console.error('Erro ao verificar propriedade do bot:', error);
        return res.status(500).json({ error: 'Erro interno' });
    }
}

// Limpeza de sessões
setInterval(() => {
    const now = Date.now();
    for (const [token, session] of activeSessions.entries()) {
        if (session.expiresAt <= now) activeSessions.delete(token);
    }
}, 60000);

module.exports = {
    activeSessions,
    authenticateRequest,
    requireAdmin,
    requireBotOwnership,
    rateLimitMiddleware,
    generateSessionToken
};
