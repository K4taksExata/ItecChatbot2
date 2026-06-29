const BotService = require('../services/BotService');
const BotManagerService = require('../services/BotManagerService');
const UserService = require('../services/UserService');

class BotController {
    async list(req, res) {
        try {
            const userId = req.user.id;
            const isAdmin = req.user.role === 'admin';
            console.log(`🔍 [BotController.list] Solicitante: ${userId} | Admin: ${isAdmin}`);
            
            const bots = await BotService.listBots(userId, isAdmin);
            console.log(`📦 [BotController.list] Bots encontrados no DB: ${bots.length}`);
            
            // Adicionar status em tempo real
            const enrichedBots = bots.map(bot => ({
                ...bot,
                status: BotManagerService.getStatus(bot.id)
            }));
            
            res.json(enrichedBots);
        } catch (error) {
            console.error('Erro BotController.list:', error);
            res.status(500).json({ error: 'Erro ao listar bots' });
        }
    }

    async getById(req, res) {
        try {
            const { botId } = req.params;
            const bot = await BotService.getBot(botId);
            if (!bot) return res.status(404).json({ error: 'Bot não encontrado' });
            
            bot.status = BotManagerService.getStatus(botId);
            res.json(bot);
        } catch (error) {
            console.error('Erro BotController.getById:', error);
            res.status(500).json({ error: 'Erro ao obter bot' });
        }
    }

    async create(req, res) {
        try {
            const { name, model, maxTokens, temperature, systemPrompt, userId } = req.body;
            if (!name) return res.status(400).json({ error: 'Nome é obrigatório' });

            const targetUserId = userId || req.user.id;
            const envApiKey = process.env.OPENAI_API_KEY || 'sua_api_key_aqui';

            const botId = `bot_${Date.now()}`;
            const config = {
                id: botId,
                name,
                openaiApiKey: envApiKey,
                model: model || 'gpt-3.5-turbo',
                maxTokens: maxTokens || 500,
                temperature: temperature || 0.7,
                systemPrompt: systemPrompt || 'Você é um assistente virtual útil.',
                userId: targetUserId,
                createdAt: new Date().toISOString()
            };

            const newBot = await BotService.createBot(config);
            res.status(201).json(newBot);
        } catch (error) {
            console.error('Erro BotController.create:', error);
            res.status(500).json({ error: 'Erro ao criar bot' });
        }
    }

    async update(req, res) {
        try {
            const { botId } = req.params;
            const updates = req.body;
            
            const updatedBot = await BotService.updateBot(botId, updates);
            res.json(updatedBot);
        } catch (error) {
            console.error('Erro BotController.update:', error);
            res.status(500).json({ error: 'Erro ao atualizar bot' });
        }
    }

    async delete(req, res) {
        try {
            const { botId } = req.params;
            await BotManagerService.stopBot(botId);
            await BotService.deleteBot(botId);
            res.json({ success: true, message: 'Bot deletado' });
        } catch (error) {
            console.error('Erro BotController.delete:', error);
            res.status(500).json({ error: 'Erro ao deletar bot' });
        }
    }

    async toggle(req, res) {
        try {
            const { botId } = req.params;
            const { action } = req.body; // 'start' ou 'stop'

            if (action === 'start') {
                await BotManagerService.startBot(botId);
                res.json({ success: true, status: 'starting' });
            } else {
                await BotManagerService.stopBot(botId);
                res.json({ success: true, status: 'stopped' });
            }
        } catch (error) {
            console.error('Erro BotController.toggle:', error);
            res.status(500).json({ error: 'Erro ao alterar estado do bot' });
        }
    }

    async start(req, res) {
        try {
            const { botId } = req.params;
            await BotManagerService.startBot(botId);
            res.json({ success: true, status: 'starting' });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async stop(req, res) {
        try {
            const { botId } = req.params;
            await BotManagerService.stopBot(botId);
            res.json({ success: true, status: 'stopped' });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async disconnect(req, res) {
        try {
            const { botId } = req.params;
            // Desconectar envolve parar e limpar sessão
            await BotManagerService.stopBot(botId);
            const authDir = require('path').join(__dirname, '..', '..', 'auth_info', botId);
            const fs = require('fs-extra');
            if (await fs.pathExists(authDir)) {
                await fs.remove(authDir);
            }
            res.json({ success: true, status: 'disconnected' });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async getQR(req, res) {
        try {
            const { botId } = req.params;
            const qrPath = require('path').join(__dirname, '..', '..', 'bot-configs', `${botId}_qr.json`);
            const fs = require('fs-extra');
            
            if (await fs.pathExists(qrPath)) {
                const qrData = await fs.readJson(qrPath);
                // Se o QR tem mais de 2 minutos, pode estar expirado
                if (Date.now() - qrData.timestamp > 120000) {
                    return res.json({ qrCode: null, status: 'expired' });
                }
                res.json(qrData);
            } else {
                res.status(404).json({ qrCode: null, status: 'not_found' });
            }
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async importBot(req, res) {
        try {
            const botData = req.body;
            if (!botData.name) return res.status(400).json({ error: 'Dados do bot inválidos: nome ausente' });

            // Verificar se o userId do JSON existe no banco local
            let targetUserId = req.user.id; // Fallback para o usuário logado
            if (botData.userId) {
                const userExists = await UserService.findUserById(botData.userId);
                if (userExists) {
                    targetUserId = botData.userId;
                }
            }
            
            // Garantir que temos um ID único
            let botId = botData.id || `bot_${Date.now()}`;
            const existing = await BotService.getBot(botId);
            if (existing) {
                botId = `bot_${Date.now()}_imported`;
            }

            const config = {
                ...botData,
                id: botId,
                userId: targetUserId,
                createdAt: botData.createdAt || new Date().toISOString()
            };

            // Garantir adminId válido se existir
            if (config.adminId) {
                const adminExists = await UserService.findUserById(config.adminId);
                if (!adminExists) delete config.adminId;
            }

            // Remover campos de status em tempo real se existirem no JSON
            delete config.status;

            const newBot = await BotService.createBot(config);
            res.status(201).json(newBot);
        } catch (error) {
            console.error('Erro BotController.importBot:', error);
            res.status(500).json({ error: 'Erro ao importar bot: ' + error.message });
        }
    }

    async listQA(req, res) {
        try {
            const { botId } = req.params;
            const qas = await BotService.listBotQA(botId);
            res.json(qas);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async addQA(req, res) {
        try {
            const { botId } = req.params;
            const { question, answer } = req.body;
            const qa = await BotService.addBotQA(botId, question, answer);
            res.status(201).json(qa);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async updateQA(req, res) {
        try {
            const { qaId } = req.params;
            const { question, answer } = req.body;
            await BotService.updateBotQA(qaId, question, answer);
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async deleteQA(req, res) {
        try {
            const { qaId } = req.params;
            await BotService.deleteBotQA(qaId);
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async test(req, res) {
        try {
            const { botId } = req.params;
            const { message } = req.body;
            
            // Tentar obter a instância existente para manter blindagem e IDs corretos
            const botInstance = await BotManagerService.getBotInstance(botId);
            
            // Carregar config atualizada do banco
            await botInstance.loadConfig(true);

            // Garantir que a OpenAI está inicializada para este bot
            if (!botInstance.openaiService) {
                const initialized = await botInstance.initializeOpenAI();
                if (!initialized) {
                    return res.status(400).json({ error: 'OpenAI não pôde ser inicializada. Verifique a chave API.' });
                }
            }
            
            // Usar o método processAI da instância (Q&A Match + OpenAI)
            console.log(`🧪 [Test Endpoint] Mensagem para ${botId}: ${message}`);
            const response = await botInstance.processAI(message, 'test_user');
            
            res.json({ success: true, response });
        } catch (error) {
            console.error('Erro BotController.test:', error);
            res.status(500).json({ error: 'Erro ao processar mensagem de teste: ' + error.message });
        }
    }
}

module.exports = new BotController();
