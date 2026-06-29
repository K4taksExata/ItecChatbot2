const ContactService = require('../services/ContactService');

class ContactController {
    constructor() {
        this.listContacts = this.listContacts.bind(this);
        this.createContact = this.createContact.bind(this);
        this.deleteContact = this.deleteContact.bind(this);
        this.syncFromChats = this.syncFromChats.bind(this);
        this.importArray = this.importArray.bind(this);
    }

    async listContacts(req, res) {
        try {
            const { botId } = req.query;
            if (!botId) {
                return res.status(400).json({ error: 'Parâmetro botId é obrigatório' });
            }
            const contacts = await ContactService.listContacts(botId);
            res.json({ success: true, contacts });
        } catch (error) {
            console.error('Erro ContactController.listContacts:', error);
            res.status(500).json({ error: 'Erro ao listar contatos' });
        }
    }

    async createContact(req, res) {
        try {
            const { botId, name, phoneNumber } = req.body;
            if (!botId || !name || !phoneNumber) {
                return res.status(400).json({ error: 'Parâmetros botId, name e phoneNumber são obrigatórios' });
            }
            let profilePicUrl = null;
            try {
                const BotManagerService = require('../services/BotManagerService');
                const botInstance = BotManagerService.activeBots.get(botId);
                if (botInstance && botInstance.sock && botInstance.isConnected) {
                    const cleanPhone = phoneNumber.replace(/\D/g, '');
                    const jid = `${cleanPhone}@s.whatsapp.net`;
                    profilePicUrl = await botInstance.sock.profilePictureUrl(jid, 'image').catch(() => null);
                }
            } catch (e) {}

            const contact = await ContactService.createOrUpdateContact(botId, name, phoneNumber, null, profilePicUrl);
            res.json({ success: true, contact });
        } catch (error) {
            console.error('Erro ContactController.createContact:', error);
            res.status(500).json({ error: 'Erro ao criar contato' });
        }
    }

    async deleteContact(req, res) {
        try {
            const { botId, id } = req.body;
            if (!botId || !id) {
                return res.status(400).json({ error: 'Parâmetros botId e id são obrigatórios' });
            }
            const success = await ContactService.deleteContact(botId, id);
            res.json({ success });
        } catch (error) {
            console.error('Erro ContactController.deleteContact:', error);
            res.status(500).json({ error: 'Erro ao deletar contato' });
        }
    }

    async syncFromChats(req, res) {
        try {
            const { botId } = req.body;
            if (!botId) {
                return res.status(400).json({ error: 'Parâmetro botId é obrigatório' });
            }
            const count = await ContactService.syncFromChats(botId);
            res.json({ success: true, count });
        } catch (error) {
            console.error('Erro ContactController.syncFromChats:', error);
            res.status(500).json({ error: 'Erro ao sincronizar contatos' });
        }
    }

    async importArray(req, res) {
        try {
            const { botId, contacts } = req.body;
            if (!botId || !Array.isArray(contacts)) {
                return res.status(400).json({ error: 'Parâmetros botId e contacts (array) são obrigatórios' });
            }

            let importedCount = 0;
            for (const item of contacts) {
                if (item.name && item.phoneNumber) {
                    const contact = await ContactService.createOrUpdateContact(botId, item.name, item.phoneNumber);
                    if (contact) importedCount++;
                }
            }
            res.json({ success: true, count: importedCount });
        } catch (error) {
            console.error('Erro ContactController.importArray:', error);
            res.status(500).json({ error: 'Erro ao importar contatos' });
        }
    }
}

module.exports = new ContactController();
