const ChatService = require('../services/ChatService');
const BotManagerService = require('../services/BotManagerService');
const HistoryService = require('../services/HistoryService');

class ChatController {
    constructor() {
        this.listChats = this.listChats.bind(this);
        this.captureChat = this.captureChat.bind(this);
        this.releaseChat = this.releaseChat.bind(this);
        this.finishChat = this.finishChat.bind(this);
        this.getHistory = this.getHistory.bind(this);
        this.sendMessage = this.sendMessage.bind(this);
        this.transferChat = this.transferChat.bind(this);
    }

    async listChats(req, res) {
        try {
            const { botId } = req.query;
            const chats = await ChatService.listChats(botId || null);
            res.json({ success: true, chats });
        } catch (error) {
            console.error('Erro ChatController.listChats:', error);
            res.status(500).json({ error: 'Erro ao listar chats' });
        }
    }

    async captureChat(req, res) {
        try {
            const { botId, contactJid } = req.body;
            if (!botId || !contactJid) return res.status(400).json({ error: 'botId e contactJid são obrigatórios' });

            const attendantId = req.user.id;
            const attendantName = req.user.name;

            const chat = await ChatService.captureChat(botId, contactJid, attendantId, attendantName);
            if (!chat) return res.status(404).json({ error: 'Chat não encontrado ou não atualizado' });

            res.json({ success: true, chat });
        } catch (error) {
            console.error('Erro ChatController.captureChat:', error);
            res.status(500).json({ error: 'Erro ao capturar atendimento' });
        }
    }

    async releaseChat(req, res) {
        try {
            const { botId, contactJid } = req.body;
            if (!botId || !contactJid) return res.status(400).json({ error: 'botId e contactJid são obrigatórios' });

            const chat = await ChatService.releaseChat(botId, contactJid);
            if (!chat) return res.status(404).json({ error: 'Chat não encontrado ou não atualizado' });

            res.json({ success: true, chat });
        } catch (error) {
            console.error('Erro ChatController.releaseChat:', error);
            res.status(500).json({ error: 'Erro ao liberar atendimento' });
        }
    }

    async finishChat(req, res) {
        try {
            const { botId, contactJid } = req.body;
            if (!botId || !contactJid) return res.status(400).json({ error: 'botId e contactJid são obrigatórios' });

            const attendantName = req.user?.name || 'Atendente';
            const chat = await ChatService.finishChat(botId, contactJid, attendantName);
            if (!chat) return res.status(404).json({ error: 'Chat não encontrado ou não atualizado' });

            res.json({ success: true, chat });
        } catch (error) {
            console.error('Erro ChatController.finishChat:', error);
            res.status(500).json({ error: 'Erro ao finalizar atendimento' });
        }
    }

    async transferChat(req, res) {
        try {
            const { botId, contactJid, targetAttendantId } = req.body;
            if (!botId || !contactJid || !targetAttendantId) {
                return res.status(400).json({ error: 'botId, contactJid e targetAttendantId são obrigatórios' });
            }

            const currentAttendantId = req.user.id;
            const currentAttendantName = req.user.name || 'Atendente';

            const chat = await ChatService.transferChat(botId, contactJid, targetAttendantId, currentAttendantId, currentAttendantName);
            if (!chat) return res.status(404).json({ error: 'Chat não encontrado ou não atualizado' });

            res.json({ success: true, chat });
        } catch (error) {
            console.error('Erro ChatController.transferChat:', error);
            res.status(500).json({ error: 'Erro ao transferir atendimento: ' + error.message });
        }
    }

    async getHistory(req, res) {
        try {
            const { botId, contactJid } = req.query;
            if (!botId || !contactJid) return res.status(400).json({ error: 'botId e contactJid são obrigatórios' });

            const history = await HistoryService.getHistory(botId, contactJid, 100);
            res.json({ success: true, history });
        } catch (error) {
            console.error('Erro ChatController.getHistory:', error);
            res.status(500).json({ error: 'Erro ao carregar histórico' });
        }
    }

    async sendMessage(req, res) {
        try {
            const { botId, contactJid, content, quotedMsgId } = req.body;
            if (!botId || !contactJid || !content) {
                return res.status(400).json({ error: 'botId, contactJid e content são obrigatórios' });
            }

            const botInstance = await BotManagerService.getBotInstance(botId);
            if (!botInstance || !botInstance.isConnected) {
                return res.status(400).json({
                    error: 'O WhatsApp deste bot está offline. Conecte-o antes de enviar mensagens.'
                });
            }

            const attendantName = req.user?.name || 'Atendente';
            // Envia a mensagem marcando o atendente logado no banco de dados e enviando via WhatsApp (Baileys) com citação se houver
            await botInstance.sendMessage(contactJid, content, quotedMsgId || null, attendantName);

            res.json({ success: true, message: 'Mensagem enviada com sucesso' });
        } catch (error) {
            console.error('Erro ChatController.sendMessage:', error);
            res.status(500).json({ error: 'Erro ao enviar mensagem via WhatsApp: ' + error.message });
        }
    }

    async reactToMessage(req, res) {
        try {
            const { botId, contactJid, messageId, reaction } = req.body;
            if (!botId || !contactJid || !messageId) {
                return res.status(400).json({ error: 'botId, contactJid e messageId são obrigatórios' });
            }

            const botInstance = await BotManagerService.getBotInstance(botId);
            if (!botInstance || !botInstance.isConnected) {
                return res.status(400).json({
                    error: 'O WhatsApp deste bot está offline. Conecte-o antes de realizar ações.'
                });
            }

            await botInstance.sendReaction(contactJid, messageId, reaction);
            res.json({ success: true, message: 'Reação enviada com sucesso' });
        } catch (error) {
            console.error('Erro ChatController.reactToMessage:', error);
            res.status(500).json({ error: 'Erro ao reagir à mensagem: ' + error.message });
        }
    }
}

module.exports = new ChatController();
