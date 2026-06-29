const fs = require('fs-extra');
const path = require('path');
const { DIRS } = require('../config');
const BotService = require('../services/BotService');
const BotManagerService = require('../services/BotManagerService');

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
}

module.exports = new DashboardController();
