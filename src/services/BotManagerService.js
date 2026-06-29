const WhatsAppService = require('./WhatsAppService');
const BotService = require('./BotService');

class BotManagerService {
    constructor() {
        this.activeBots = new Map();
        this.io = null;
    }

    setIo(io) {
        this.io = io;
    }

    async getBotInstance(botId) {
        if (!this.activeBots.has(botId)) {
            const botInstance = new WhatsAppService(botId, this.io);
            this.activeBots.set(botId, botInstance);
        }
        return this.activeBots.get(botId);
    }

    async startBot(botId, forceNewAuth = false) {
        const instance = await this.getBotInstance(botId);
        if (!instance.isConnected || forceNewAuth) {
            await instance.start(forceNewAuth);
            console.log(`🚀 Bot ${botId} iniciado via ManagerService`);
        }
        return instance;
    }

    async stopBot(botId) {
        if (this.activeBots.has(botId)) {
            const instance = this.activeBots.get(botId);
            instance.stop();
            this.activeBots.delete(botId);
            console.log(`🛑 Bot ${botId} parado via ManagerService`);
        }
    }

    async startAllBots() {
        const bots = await BotService.listBots(null, true);
        console.log(`📦 Iniciando ${bots.length} bots cadastrados com intervalo de segurança...`);
        
        for (const [index, bot] of bots.entries()) {
            try {
                if (index > 0) {
                    const delay = 5000; // 5 segundos - Inicialização rápida em background
                    console.log(`⏳ Aguardando ${delay/1000}s para iniciar próximo bot (${index + 1}/${bots.length})...`);
                    await new Promise(resolve => setTimeout(resolve, delay));
                }
                
                await this.startBot(bot.id);
            } catch (error) {
                console.error(`❌ Erro ao iniciar bot ${bot.id}: ${error.message}`);
            }
        }
    }

    getStatus(botId) {
        if (!this.activeBots.has(botId)) return 'stopped';
        const instance = this.activeBots.get(botId);
        return instance.isConnected ? 'running' : 'starting';
    }

    getAllStatus() {
        const status = {};
        for (const [botId, instance] of this.activeBots) {
            status[botId] = instance.isConnected ? 'running' : 'starting';
        }
        return status;
    }
}

// Singleton
module.exports = new BotManagerService();
