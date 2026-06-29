const UserService = require('../services/UserService');
const { activeSessions, generateSessionToken } = require('../middlewares/authMiddleware');

class AuthController {
    async login(req, res) {
        try {
            const { email, password } = req.body;
            if (!email || !password) return res.status(400).json({ error: 'Email e senha são obrigatórios' });

            const user = await UserService.authenticateUser(email, password);
            if (!user) return res.status(401).json({ error: 'Credenciais inválidas' });

            const token = generateSessionToken();
            const expiresAt = Date.now() + (24 * 60 * 60 * 1000); // 24h

            activeSessions.set(token, { userId: user.id, expiresAt });

            const { password: _, ...userNoPass } = user;
            res.json({ success: true, user: userNoPass, sessionToken: token, expiresAt });
        } catch (error) {
            console.error('Erro AuthController.login:', error);
            res.status(500).json({ error: 'Erro ao processar login' });
        }
    }

    async register(req, res) {
        try {
            const { name, email, password, adminPassword, apartmentNumber, phoneNumber } = req.body;
            // Validação simples do adminPassword que o original usava
            if (adminPassword !== 'admex123') return res.status(403).json({ error: 'Senha admin inválida' });

            const user = await UserService.createUser({
                name, email, password, role: 'user', apartmentNumber, phoneNumber
            });

            const { password: _, ...userNoPass } = user;
            res.status(201).json({ success: true, user: userNoPass });
        } catch (error) {
            console.error('Erro AuthController.register:', error);
            res.status(500).json({ error: error.message || 'Erro ao criar conta' });
        }
    }

    async logout(req, res) {
        if (req.sessionToken) activeSessions.delete(req.sessionToken);
        res.json({ success: true, message: 'Logout ok' });
    }
}

module.exports = new AuthController();
