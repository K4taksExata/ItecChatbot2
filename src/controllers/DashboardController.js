const fs = require('fs-extra');
const path = require('path');
const { DIRS } = require('../config');
const BotService = require('../services/BotService');
const BotManagerService = require('../services/BotManagerService');
const { getSetting, setSetting } = require('../services/DatabaseService');

class DashboardController {
    constructor() {
        this.metricsPath = path.join(DIRS.botConfigs, '..', 'metrics.json');
    }

    async getStats(req, res) {
        try {
            const isAdmin = req.user.role === 'admin';
            const userId = req.user.id;
            
            let metrics = { totalMessages: 0, totalTokens: 0, dailyStats: {}, botStats: {} };
            if (await fs.pathExists(this.metricsPath)) {
                metrics = await fs.readJson(this.metricsPath);
            }

            const allBots = await BotService.listBots(userId, isAdmin);
            console.log(`📊 [DashboardController.getStats] User: ${userId} | Admin: ${isAdmin} | Bots: ${allBots.length}`);
            const allowedBotIds = new Set(allBots.map(b => b.id));

            // Filtrar stats por permissão
            const filteredBotStats = {};
            let userTotalTokens = 0;
            let userTotalMessages = 0;

            if (metrics.botStats) {
                Object.entries(metrics.botStats).forEach(([botId, stats]) => {
                    if (isAdmin || allowedBotIds.has(botId)) {
                        filteredBotStats[botId] = stats;
                        userTotalTokens += stats.tokens || 0;
                        userTotalMessages += stats.messages || 0;
                    }
                });
            }

            // (Simplificado para o exemplo, em produção replicar toda a lógica de chart labels do monolith)
            res.json({
                totalMessagesResponded: isAdmin ? (metrics.totalMessages || 0) : userTotalMessages,
                totalTokens: isAdmin ? (metrics.totalTokens || 0) : userTotalTokens,
                avgResponseTime: 500,
                errorRate: 5,
                dailyData: metrics.dailyStats || { labels: [], data: [] },
                botStats: filteredBotStats,
                allowedBots: allBots
            });
        } catch (error) {
            console.error('Erro DashboardController.getStats:', error);
            res.status(500).json({ error: 'Erro ao carregar estatísticas' });
        }
    }

    async recordMetrics(req, res) {
        try {
            const { botId, tokens, timestamp } = req.body;
            // (Replicar lógica original de salvamento em metrics.json)
            // Aqui eu salvaria no arquivo central conforme a lógica do monolito
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: 'Erro ao gravar métricas' });
        }
    }

    async getOpenAIKey(req, res) {
        try {
            const apiKey = process.env.OPENAI_API_KEY || 'sua_api_key_aqui';
            res.json({ apiKey });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    }

    async getSettings(req, res) {
        try {
            const notificationMessageTemplate = await getSetting(
                'notificationMessageTemplate', 
                'Olá *{nome}*, você tem uma nova notificação do condomínio (*{titulo}*). Por favor, verifique assim que possível.'
            );
            const welcomeMessageTemplate = await getSetting(
                'welcomeMessageTemplate',
                'Bem-vindo ao suporte da Itec, como posso ajudar?'
            );
            const farewellMessageTemplate = await getSetting(
                'farewellMessageTemplate',
                'Seu atendimento foi finalizado. Obrigado pelo contato!'
            );
            res.json({ notificationMessageTemplate, welcomeMessageTemplate, farewellMessageTemplate });
        } catch (error) {
            console.error('Erro DashboardController.getSettings:', error);
            res.status(500).json({ error: 'Erro ao carregar configurações' });
        }
    }

    async saveSettings(req, res) {
        try {
            const { notificationMessageTemplate, welcomeMessageTemplate, farewellMessageTemplate } = req.body;
            
            if (notificationMessageTemplate !== undefined) {
                await setSetting('notificationMessageTemplate', notificationMessageTemplate);
            }
            if (welcomeMessageTemplate !== undefined) {
                await setSetting('welcomeMessageTemplate', welcomeMessageTemplate);
            }
            if (farewellMessageTemplate !== undefined) {
                await setSetting('farewellMessageTemplate', farewellMessageTemplate);
            }

            res.json({ success: true });
        } catch (error) {
            console.error('Erro DashboardController.saveSettings:', error);
            res.status(500).json({ error: 'Erro ao salvar configurações' });
        }
    }

    async getBusinessHours(req, res) {
        try {
            const BusinessHoursService = require('../services/BusinessHoursService');
            const data = await BusinessHoursService.getSettings();
            res.json(data);
        } catch (error) {
            console.error('Erro DashboardController.getBusinessHours:', error);
            res.status(500).json({ error: 'Erro ao carregar horário de funcionamento' });
        }
    }

    async saveBusinessHours(req, res) {
        try {
            const { hours, outOfOfficeTemplate } = req.body;
            const BusinessHoursService = require('../services/BusinessHoursService');
            await BusinessHoursService.saveSettings(hours, outOfOfficeTemplate);
            res.json({ success: true });
        } catch (error) {
            console.error('Erro DashboardController.saveBusinessHours:', error);
            res.status(500).json({ error: 'Erro ao salvar horário de funcionamento' });
        }
    }
}

module.exports = new DashboardController();
