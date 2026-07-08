const {
    default: makeWASocket,
    DisconnectReason,
    useMultiFileAuthState,
    fetchLatestBaileysVersion,
    downloadMediaMessage
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const qrcode = require('qrcode');
const fs = require('fs-extra');
const path = require('path');
const pino = require('pino');
const { logger } = require('../utils/logger');
const BotService = require('./BotService');
const OpenAIService = require('./OpenAIService');
const { getSetting, setSetting } = require('./DatabaseService');
const HistoryService = require('./HistoryService');
const ChatService = require('./ChatService');

function getMimeType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap = {
        '.pdf': 'application/pdf',
        '.txt': 'text/plain',
        '.csv': 'text/csv',
        '.doc': 'application/msword',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xls': 'application/vnd.ms-excel',
        '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.mp4': 'video/mp4',
        '.webm': 'video/webm',
        '.mp3': 'audio/mpeg',
        '.ogg': 'audio/ogg',
        '.zip': 'application/zip',
        '.rar': 'application/x-rar-compressed'
    };
    return mimeMap[ext] || 'application/octet-stream';
}

class WhatsAppService {
    constructor(botId, io = null) {
        this.botId = botId;
        this.io = io;
        this.sock = null;
        this.isConnected = false;
        this.botNumber = null;
        this.config = null;
        this.openaiService = null;
        this.connectionTime = null;
        this.qrShown = false;
        this.isDeleted = false;
        this.isStarting = false; // Flag para evitar múltiplas tentativas de início simultâneas

        // Reconnection control
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 10;
        this.isReconnecting = false;
        this.lastDisconnectTime = 0;
        this.minReconnectDelay = 10000;
        this.reconnectTimeout = null;

        // ✅ NOVO: Estratégia de matching configurável
        // 'hybrid': tenta QA 85%, se não encontrar consulta documentos
        // 'strict': só usa QA com 95%+ de confiança
        // 'documents': sempre consulta documentos (ignora QA)
        this.matchingStrategy = 'hybrid'; // padrão
        this.qaThreshold = 0.60; // threshold para mode 'hybrid'
    }

    emitLog(message, type = 'info') {
        if (type === 'error') {
            console.error(`[Bot ${this.botId}] ${message}`);
        } else {
            console.log(`[Bot ${this.botId}] ${message}`);
        }

        if (this.io) {
            const event = type === 'error' ? 'bot-error' : 'bot-log';
            this.io.emit(event, {
                botId: this.botId,
                [type === 'error' ? 'error' : 'message']: message
            });
        }
    }

    async loadConfig(quiet = false, force = false) {
        try {
            if (force) this.config = null;
            const config = await BotService.getBot(this.botId);
            if (config) {
                this.config = config;

                // ✅ NOVO: Carregar estratégia de matching das settings
                const savedStrategy = await getSetting(`bot_${this.botId}_matching_strategy`);
                if (savedStrategy) {
                    this.matchingStrategy = savedStrategy;
                }

                if (!quiet) {
                    this.emitLog(` Configuração carregada (Strategy: ${this.matchingStrategy})`);
                }
            } else {
                this.isDeleted = true;
                this.stop();
                throw new Error('Bot não encontrado no banco');
            }
        } catch (error) {
            this.emitLog(` Erro config: ${error.message}`, 'error');
            throw error;
        }
    }

    async initializeOpenAI() {
        let apiKey = process.env.OPENAI_API_KEY || this.config?.openaiApiKey;
        if (!apiKey || apiKey === 'sua_api_key_aqui' || apiKey.trim() === '') {
            this.emitLog(` OpenAI não configurada (Chave ausente)`);
            return false;
        }

        try {
            this.openaiService = new OpenAIService(apiKey.trim());

            try {
                // 1. Garantir Vector Store se houver arquivos
                if (this.config.uploadedFiles && this.config.uploadedFiles.length > 0) {
                    this.emitLog(` Verificando Vector Store para arquivos...`);
                    const vectorStore = await this.openaiService.getOrCreateVectorStore(this.config);

                    if (vectorStore.id !== this.config.openaiVectorStoreId) {
                        this.config.openaiVectorStoreId = vectorStore.id;
                        await BotService.updateBot(this.botId, { openaiVectorStoreId: vectorStore.id });
                    }
                }

                // 2. Garantir Assistant vinculando ao Vector Store
                const assistant = await this.openaiService.getOrCreateAssistant(this.config);
                this.openaiService.assistantId = assistant.id; // Manter em memória para consulta rápida

                // Salvar ID se for novo
                if (assistant.id !== this.config.openaiAssistantId) {
                    this.config.openaiAssistantId = assistant.id;
                    await BotService.updateBot(this.botId, { openaiAssistantId: assistant.id });
                }

                // 3. Sincronizar arquivos para o Vector Store
                if (this.config.openaiVectorStoreId) {
                    await this.syncFilesToOpenAI();
                }

                this.emitLog(` OpenAI inicializada com sucesso (Vector Store ativo)`);
            } catch (e) {
                this.emitLog(` Erro na inicialização da OpenAI: ${e.message}`, 'error');
            }
            return true;
        } catch (error) {
            this.emitLog(` Falha crítica na OpenAI: ${error.message}`, 'error');
            return false;
        }
    }

    /**
     * Sincroniza arquivos do bot com o Vector Store da OpenAI
     */
    async syncFilesToOpenAI() {
        if (!this.openaiService || !this.config.openaiVectorStoreId) return;

        const files = this.config.uploadedFiles || [];
        let needsSave = false;

        for (let i = 0; i < files.length; i++) {
            const file = files[i];

            // Só sincroniza se ainda não tiver ID da OpenAI
            // Se já sincronizou para ESTE vector store, pula
            if (file.openaiFileId && file.vectorStoreId === this.config.openaiVectorStoreId) {
                continue;
            }

            try {
                this.emitLog(` Sincronizando para OpenAI: ${file.originalName}`);

                let fullPath = file.filePath;
                if (!path.isAbsolute(fullPath)) {
                    fullPath = path.join(process.cwd(), fullPath);
                }

                const openaiFile = await this.openaiService.uploadFileAndAddToVectorStore(
                    fullPath,
                    file.originalName,
                    this.config.openaiVectorStoreId,
                    file.openaiFileId // Passa o ID se já existir
                );

                file.openaiFileId = openaiFile.id;
                file.vectorStoreId = this.config.openaiVectorStoreId;
                needsSave = true;
                this.emitLog(` Sincronizado: ${file.originalName}`);
            } catch (error) {
                this.emitLog(` Erro no upload de ${file.originalName}: ${error.message}`, 'error');
            }
        }

        if (needsSave) {
            await BotService.updateBot(this.botId, { uploadedFiles: files });
        }
    }

    async generateAndSendQR(qrString) {
        try {
            if (this.isConnected || !qrString) return;

            // Log de depuração básico
            this.emitLog(` Gerando QR Code (tamanho string: ${qrString.length})...`);

            const qrCodeDataURL = await qrcode.toDataURL(qrString, {
                margin: 2,
                scale: 8,
                color: {
                    dark: '#000000',
                    light: '#ffffff'
                }
            });

            const qrDir = path.join(__dirname, '..', '..', 'bot-configs');
            await fs.ensureDir(qrDir);
            const qrPath = path.join(qrDir, `${this.botId}_qr.json`);

            const qrData = {
                qrCode: qrCodeDataURL,
                timestamp: Date.now(),
                botId: this.botId,
                status: 'pending'
            };

            await fs.writeJson(qrPath, qrData);

            this.qrShown = true;
            if (this.io) {
                this.io.emit('qr-code', qrData);
            }
            this.emitLog(` ✅ QR Code pronto para leitura`);
        } catch (error) {
            this.emitLog(` ❌ Erro ao gerar/enviar QR: ${error.message}`, 'error');
        }
    }

    setupEvents(saveCreds) {
        this.sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update;

            if (qr) await this.generateAndSendQR(qr);

            if (connection === 'close') {
                const statusCode = (lastDisconnect?.error instanceof Boom)
                    ? lastDisconnect.error.output?.statusCode
                    : lastDisconnect?.error?.statusCode || 0;

                const reason = lastDisconnect?.error?.message || 'Desconhecido';
                this.emitLog(` Conexão fechada (Status: ${statusCode}, Razão: ${reason})`);

                const isLoggedOut = statusCode === DisconnectReason.loggedOut;
                const isBadSession = statusCode === DisconnectReason.badSession;
                const isConnectionReplaced = statusCode === DisconnectReason.connectionReplaced;
                const isForbidden = statusCode === DisconnectReason.forbidden;
                const isRestartRequired = statusCode === DisconnectReason.restartRequired;

                this.isConnected = false;

                // 1. Sessão encerrada ou corrompida: apaga credenciais e exige novo QR
                if (isLoggedOut || isBadSession) {
                    this.emitLog(` Sessão inválida, expirada ou desconectada (Status: ${statusCode}). Limpando dados de pareamento...`, 'error');
                    await this.clearQRFile();

                    const authDir = path.join(process.cwd(), 'auth_info', this.botId);
                    try {
                        await fs.remove(authDir);
                        this.emitLog(` Pasta de autenticação removida para o bot ${this.botId}`);
                    } catch (e) {
                        this.emitLog(` Erro ao remover pasta de autenticação: ${e.message}`, 'error');
                    }

                    if (this.io) {
                        this.io.emit('bot-status', { botId: this.botId, status: 'disconnected' });
                    }
                    return; // Interrompe reconexão
                }

                // 2. Se for exigida reinicialização interna pelo Baileys
                if (isRestartRequired) {
                    this.emitLog(` Reinicialização interna exigida pelo WhatsApp (Status: 410). Reconectando...`);
                    this.start();
                    return;
                }

                // 3. Para qualquer outro caso (erro de rede, timeout, conexão substituída, banimento, etc.)
                this.emitLog(` Conexão encerrada. Reconexão automática desativada (Status: ${statusCode}).`, 'warning');
                this.stop();
                if (this.io) {
                    this.io.emit('bot-status', { botId: this.botId, status: 'stopped' });
                }
            } else if (connection === 'open') {
                this.isConnected = true;
                this.reconnectAttempts = 0;
                this.botNumber = this.sock.user?.id?.split(':')[0];
                this.emitLog(` Conectado com sucesso como ${this.botNumber}`);

                if (this.io) {
                    this.io.emit('bot-status', { botId: this.botId, status: 'running' });
                    this.io.emit('qr-clear', { botId: this.botId });
                }
            }
        });

        this.sock.ev.on('messaging-history.set', async ({ chats, contacts, messages, isLatest }) => {
            try {
                this.emitLog(` Recebido histórico de sincronização: ${contacts?.length || 0} contatos.`);
                if (contacts && contacts.length > 0) {
                    const ContactService = require('./ContactService');
                    let importedCount = 0;
                    for (const contact of contacts) {
                        let jid = contact.id;
                        if (!jid || jid.includes('@g.us') || jid.endsWith('@broadcast')) continue;

                        const lid = contact.lid || (jid.endsWith('@lid') ? jid : null);
                        const phoneNumber = contact.phoneNumber || (jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : null);
                        const pnJid = phoneNumber ? (phoneNumber.includes('@') ? phoneNumber : `${phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`) : null;

                        if (lid && pnJid) {
                            await ContactService.saveLidMapping(lid, pnJid);
                        }

                        if (jid.endsWith('@lid')) {
                            const resolvedJid = pnJid || await ContactService.getJidByLid(jid);
                            if (resolvedJid) {
                                jid = resolvedJid;
                            }
                        }

                        if (jid.includes('@lid')) continue;

                        const cleanPhone = jid.split('@')[0];
                        const name = contact.name || contact.notify || contact.verifiedName || cleanPhone;
                        const contactResult = await ContactService.createOrUpdateContact(this.botId, name, cleanPhone, jid);
                        if (contactResult) {
                            importedCount++;
                        }
                    }
                    this.emitLog(` Importados/atualizados ${importedCount} contatos do histórico do WhatsApp.`);
                }
            } catch (e) {
                this.emitLog(` Erro ao processar histórico de mensagens/contatos: ${e.message}`, 'error');
            }
        });

        this.sock.ev.on('call', async (calls) => {
            try {
                const NotificationService = require('./NotificationService');
                for (const call of calls) {
                    if (call.status === 'offer') {
                        const fromJid = call.from;
                        const callId = call.id;

                        this.emitLog(` Chamada de voz/vídeo recebida de: ${fromJid} (ID: ${callId})`);

                        // 1. Rejeitar a chamada no WhatsApp
                        try {
                            await this.sock.rejectCall(callId, fromJid);
                        } catch (rejectErr) {
                            this.emitLog(` Erro ao rejeitar chamada: ${rejectErr.message}`, 'error');
                        }

                        // 2. Resolver o nome real do contato
                        let callerName = fromJid.split('@')[0];
                        try {
                            const db = require('./DatabaseService').getDatabase();
                            const contactRes = await db.query(
                                'SELECT name FROM contacts WHERE "botId" = $1 AND jid = $2',
                                [this.botId, fromJid]
                            );
                            if (contactRes.rows.length > 0 && contactRes.rows[0].name) {
                                callerName = contactRes.rows[0].name;
                            }
                        } catch (err) { }

                        // 3. Enviar mensagem automática via WhatsApp
                        const autoMsg = `Olá! No momento não conseguimos atender chamadas de voz ou vídeo por este número de WhatsApp. 📞\n\nPor favor, nos envie uma mensagem de texto ou áudio que responderemos o mais rápido possível! Obrigado.`;
                        try {
                            await this.sendMessage(fromJid, autoMsg);
                        } catch (sendErr) {
                            this.emitLog(` Erro ao enviar aviso de chamada rejeitada: ${sendErr.message}`, 'error');
                        }

                        // 4. Criar notificação no sistema para todos os operadores/administradores
                        try {
                            const db = require('./DatabaseService').getDatabase();
                            const usersRes = await db.query('SELECT id FROM users');
                            for (const userRow of usersRes.rows) {
                                await NotificationService.createNotification({
                                    userId: userRow.id,
                                    title: 'Chamada Recusada',
                                    message: `O contato ${callerName} tentou ligar, mas a chamada foi recusada automaticamente.`,
                                    type: 'Aviso',
                                    sentBy: 'WhatsApp Link'
                                });
                            }
                        } catch (notifErr) {
                            this.emitLog(` Erro ao criar notificação de chamada: ${notifErr.message}`, 'error');
                        }

                        // 5. Emitir evento Socket.IO para abrir alerta de chamada no frontend
                        if (this.io) {
                            this.io.emit('whatsapp-incoming-call', {
                                botId: this.botId,
                                contactJid: fromJid,
                                contactName: callerName
                            });
                        }
                    }
                }
            } catch (err) {
                this.emitLog(` Erro geral no tratamento de chamadas: ${err.message}`, 'error');
            }
        });

        this.sock.ev.on('creds.update', saveCreds);

        this.sock.ev.on('messages.upsert', async (m) => {
            const msg = m.messages[0];
            if (!msg.message || msg.key.fromMe) return;
            if (msg.key.remoteJid && (msg.key.remoteJid.endsWith('@broadcast') || msg.key.remoteJid.endsWith('@g.us'))) return;
            await this.handleMessage(msg);
        });

        this.sock.ev.on('contacts.upsert', async (contacts) => {
            try {
                const ContactService = require('./ContactService');
                for (const contact of contacts) {
                    let jid = contact.id;
                    if (!jid || jid.includes('@g.us') || jid.endsWith('@broadcast')) continue;

                    // Mapeamento LID <-> PN
                    const lid = contact.lid || (jid.endsWith('@lid') ? jid : null);
                    const phoneNumber = contact.phoneNumber || (jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : null);
                    const pnJid = phoneNumber ? (phoneNumber.includes('@') ? phoneNumber : `${phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`) : null;

                    if (lid && pnJid) {
                        await ContactService.saveLidMapping(lid, pnJid);
                    }

                    if (jid.endsWith('@lid')) {
                        const resolvedJid = pnJid || await ContactService.getJidByLid(jid);
                        if (resolvedJid) {
                            jid = resolvedJid;
                        }
                    }

                    if (jid.includes('@lid')) continue; // Ignora se ainda for LID não resolvido para evitar números aleatórios

                    const cleanPhone = jid.split('@')[0];
                    const name = contact.name || contact.notify || contact.verifiedName || cleanPhone;
                    await ContactService.createOrUpdateContact(this.botId, name, cleanPhone, jid);
                }
            } catch (e) {
                this.emitLog(`Erro ao salvar contatos recebidos: ${e.message}`, 'error');
            }
        });

        this.sock.ev.on('contacts.update', async (updates) => {
            try {
                const ContactService = require('./ContactService');
                for (const update of updates) {
                    let jid = update.id;
                    if (!jid || jid.includes('@g.us') || jid.endsWith('@broadcast')) continue;

                    // Mapeamento LID <-> PN
                    const lid = update.lid || (jid.endsWith('@lid') ? jid : null);
                    const phoneNumber = update.phoneNumber || (jid.endsWith('@s.whatsapp.net') ? jid.split('@')[0] : null);
                    const pnJid = phoneNumber ? (phoneNumber.includes('@') ? phoneNumber : `${phoneNumber.replace(/\D/g, '')}@s.whatsapp.net`) : null;

                    if (lid && pnJid) {
                        await ContactService.saveLidMapping(lid, pnJid);
                    }

                    if (jid.endsWith('@lid')) {
                        const resolvedJid = pnJid || await ContactService.getJidByLid(jid);
                        if (resolvedJid) {
                            jid = resolvedJid;
                        }
                    }

                    if (jid.includes('@lid')) continue;

                    const cleanPhone = jid.split('@')[0];
                    if (update.name || update.notify || update.verifiedName) {
                        const name = update.name || update.notify || update.verifiedName;
                        let profilePicUrl = null;
                        try {
                            profilePicUrl = await this.sock.profilePictureUrl(jid, 'image').catch(() => null);
                        } catch (e) { }
                        await ContactService.createOrUpdateContact(this.botId, name, cleanPhone, jid, profilePicUrl);
                    }
                }
            } catch (e) {
                this.emitLog(`Erro ao atualizar contatos recebidos: ${e.message}`, 'error');
            }
        });

        this.sock.ev.on('presence.update', async (presence) => {
            try {
                const jid = presence.id;
                if (!jid || jid.includes('@g.us') || jid.endsWith('@broadcast')) return;

                // Extrai as presenças enviadas pelo Baileys
                const keys = Object.keys(presence.presences || {});
                if (keys.length === 0) return;

                const userPresence = presence.presences[keys[0]];
                if (userPresence && this.io) {
                    this.io.emit('whatsapp-presence-updated', {
                        botId: this.botId,
                        contactJid: jid,
                        presence: userPresence.lastKnownPresence // 'composing' | 'recording' | 'paused'
                    });
                }
            } catch (e) {
                // silent
            }
        });
    }

    async handleMessage(msg) {
        try {
            let sender = msg.key.remoteJid;
            if (!sender || sender.endsWith('@broadcast') || sender.endsWith('@g.us')) return;

            // Evitar processamento de mensagens duplicadas (deduplicação por ID de mensagem)
            if (msg.key.id) {
                if (!this.processedMessageIds) {
                    this.processedMessageIds = new Set();
                }
                if (this.processedMessageIds.has(msg.key.id)) {
                    this.emitLog(` [Deduplication] Mensagem já processada em memória (ID: ${msg.key.id})`);
                    return;
                }
                this.processedMessageIds.add(msg.key.id);
                // Limitar tamanho do Set cache
                if (this.processedMessageIds.size > 1000) {
                    const firstItem = this.processedMessageIds.values().next().value;
                    this.processedMessageIds.delete(firstItem);
                }

                const { getDatabase } = require('./DatabaseService');
                const db = getDatabase();
                if (db) {
                    const existingMsg = await db.query('SELECT id FROM messages WHERE id = $1', [msg.key.id]);
                    if (existingMsg.rows.length > 0) {
                        this.emitLog(` [Deduplication] Mensagem já existe no banco de dados (ID: ${msg.key.id})`);
                        return;
                    }
                }
            }

            const isGroup = sender.endsWith('@g.us');
            let senderName = msg.pushName || 'Usuário';

            const ContactService = require('./ContactService');

            // Resolver LID para PN real se for chat privado
            if (sender.endsWith('@lid')) {
                const altJid = [
                    msg.key.remoteJidAlt,
                    msg.key.participantAlt,
                    msg.key.senderPn,
                    msg.senderPn,
                    msg.participantAlt
                ].find(j => typeof j === 'string' && j.endsWith('@s.whatsapp.net'));

                if (altJid) {
                    await ContactService.saveLidMapping(sender, altJid);
                    sender = altJid;
                } else {
                    const resolvedJid = await ContactService.getJidByLid(sender);
                    if (resolvedJid) {
                        sender = resolvedJid;
                    }
                }
            }

            // Mapear participante se for grupo
            if (isGroup) {
                const participant = msg.key.participant;
                const participantAlt = msg.key.participantAlt;
                if (participant && participant.endsWith('@lid') && participantAlt && participantAlt.endsWith('@s.whatsapp.net')) {
                    await ContactService.saveLidMapping(participant, participantAlt);
                }
            }

            if (isGroup && this.config.ignoreGroups) return;

            const { getDatabase } = require('./DatabaseService');
            const db = getDatabase();

            // Obter nome real/salvo do contato se não estiver presente na mensagem atual
            if (db) {
                let alternateJid = null;
                if (sender.endsWith('@s.whatsapp.net')) {
                    alternateJid = await ContactService.getLidByJid(sender);
                } else if (sender.endsWith('@lid')) {
                    alternateJid = await ContactService.getJidByLid(sender);
                }
                const jidsToCheck = [sender];
                if (alternateJid) jidsToCheck.push(alternateJid);

                const contactRes = await db.query(
                    'SELECT name FROM contacts WHERE "botId" = $1 AND jid = ANY($2)',
                    [this.botId, jidsToCheck]
                );

                if (contactRes.rows.length > 0 && contactRes.rows[0].name) {
                    senderName = contactRes.rows[0].name;
                } else {
                    const chatRes = await db.query(
                        'SELECT "contactName" FROM chats WHERE "botId" = $1 AND "contactJid" = ANY($2)',
                        [this.botId, jidsToCheck]
                    );
                    if (chatRes.rows.length > 0 && chatRes.rows[0].contactName && chatRes.rows[0].contactName !== 'Cliente WhatsApp' && !chatRes.rows[0].contactName.startsWith('Contato ')) {
                        senderName = chatRes.rows[0].contactName;
                    }
                }
            }

            // Se for mensagem de reação (reagir/desreagir) do WhatsApp
            if (msg.message?.reactionMessage) {
                const reactMsg = msg.message.reactionMessage;
                const targetId = reactMsg.key?.id;
                const emoji = reactMsg.text || '';

                if (targetId) {
                    await HistoryService.updateReaction(targetId, emoji);

                    if (this.io) {
                        this.io.emit('whatsapp-reaction-updated', {
                            botId: this.botId,
                            contactJid: sender,
                            messageId: targetId,
                            reaction: emoji
                        });
                    }
                }
                return;
            }

            const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
            const audio = msg.message.audioMessage || msg.message.pttMessage;
            const sticker = msg.message.stickerMessage;
            const image = msg.message.imageMessage;
            const video = msg.message.videoMessage;
            const document = msg.message.documentMessage;

            // Extrair citação/reply se houver (Baileys contextInfo)
            let textToSave = text;
            const contextInfo = msg.message.extendedTextMessage?.contextInfo;
            if (contextInfo && contextInfo.quotedMessage) {
                const quotedMessage = contextInfo.quotedMessage;
                const quotedText = quotedMessage.conversation ||
                    quotedMessage.extendedTextMessage?.text ||
                    quotedMessage.imageMessage?.caption ||
                    quotedMessage.videoMessage?.caption ||
                    (quotedMessage.audioMessage ? '[Áudio]' : '') ||
                    (quotedMessage.stickerMessage ? '[Figurinha]' : '') ||
                    '';

                if (quotedText) {
                    const cleanQuotedText = quotedText.length > 50 ? quotedText.substring(0, 50) + '...' : quotedText;
                    textToSave = `[Em resposta a: "${cleanQuotedText}"] ${text}`;
                }
            }

            // Criar ou atualizar o chat no painel de atendimento
            let profilePicUrl = null;
            try {
                profilePicUrl = await this.sock.profilePictureUrl(sender, 'image').catch(() => null);
            } catch (err) { }

            // Verificar status anterior do chat para saber se envia mensagem de boas-vindas
            let isNewSession = false;
            if (db) {
                const ContactService = require('./ContactService');
                let canonicalJid = sender;
                let alternateJid = null;
                if (sender.endsWith('@lid')) {
                    const resolved = await ContactService.getJidByLid(sender);
                    if (resolved) {
                        canonicalJid = resolved;
                        alternateJid = sender;
                    }
                } else if (sender.endsWith('@s.whatsapp.net')) {
                    const resolvedLid = await ContactService.getLidByJid(sender);
                    if (resolvedLid) {
                        alternateJid = resolvedLid;
                    }
                }
                const jidList = [canonicalJid];
                if (alternateJid) jidList.push(alternateJid);

                const res = await db.query(
                    'SELECT status FROM chats WHERE "botId" = $1 AND "contactJid" = ANY($2)',
                    [this.botId, jidList]
                );
                if (res.rows.length === 0 || res.rows[0].status === 'finished') {
                    isNewSession = true;
                }
            }

            await ChatService.createOrUpdateChat(this.botId, sender, senderName, 'waiting', profilePicUrl);

            let isOutsideOffice = false;
            try {
                const BusinessHoursService = require('./BusinessHoursService');
                isOutsideOffice = await BusinessHoursService.isOutsideBusinessHours();
            } catch (err) {
                console.error('Erro ao verificar expediente:', err);
            }

            if (isNewSession) {
                try {
                    if (isOutsideOffice) {
                        const BusinessHoursService = require('./BusinessHoursService');
                        const { outOfOfficeTemplate } = await BusinessHoursService.getSettings();
                        const cleanPhone = sender.split('@')[0];
                        const outOfOfficeMessage = outOfOfficeTemplate
                            .replace(/{nome}/g, senderName || 'Cliente')
                            .replace(/{telefone}/g, cleanPhone);
                        await this.sendMessage(sender, outOfOfficeMessage, null, "Suporte Itec (Fora de Expediente)");
                    } else {
                        const welcomeTemplate = await getSetting('welcomeMessageTemplate', 'Bem-vindo ao suporte da Itec, como posso ajudar?');
                        const cleanPhone = sender.split('@')[0];
                        const welcomeMessage = welcomeTemplate
                            .replace(/{nome}/g, senderName || 'Cliente')
                            .replace(/{telefone}/g, cleanPhone);
                        await this.sendMessage(sender, welcomeMessage, null, "Suporte Itec");
                    }
                } catch (sendErr) {
                    this.emitLog(`Erro ao enviar mensagem inicial: ${sendErr.message}`, 'error');
                }
            }

            // Verificar se o chat está capturado por um atendente humano
            const chatStatus = await ChatService.getChatStatus(this.botId, sender);
            const isAttending = chatStatus === 'attending';

            // Determinar o texto de notificação de forma dinâmica
            let displayMsgText = textToSave;
            if (audio) displayMsgText = '[Áudio]';
            else if (sticker) displayMsgText = '[Figurinha]';
            else if (image) displayMsgText = '[Imagem]';
            else if (video) displayMsgText = '[Vídeo]';
            else if (document) displayMsgText = '[Documento]';
            else if (!text) displayMsgText = '[Mídia]';

            // Notificar via WebSocket
            if (this.io) {
                this.io.emit('whatsapp-message-received', {
                    botId: this.botId,
                    contactJid: sender,
                    contactName: senderName,
                    message: displayMsgText,
                    timestamp: Date.now()
                });
            }

            const { DIRS } = require('../config');

            if (audio) {
                this.emitLog(` Áudio de ${senderName}`);
                try {
                    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger });

                    // Salvar o arquivo de áudio localmente
                    const filename = `audio_${msg.key.id}.ogg`;
                    const filepath = path.join(DIRS.uploads, filename);
                    await fs.writeFile(filepath, buffer);
                    const fileUrl = `/uploads/${filename}`;

                    // Transcrever o áudio
                    let transcription = "";
                    try {
                        transcription = await this.openaiService.transcribeAudio(buffer);
                    } catch (transcribeErr) {
                        this.emitLog(` Erro transcrição: ${transcribeErr.message}`, 'warning');
                    }

                    // Formatar conteúdo final
                    let audioContent = `[AudioUrl:${fileUrl}] ${transcription || '(Transcrição indisponível)'}`;

                    if (contextInfo && contextInfo.quotedMessage) {
                        const quotedMessage = contextInfo.quotedMessage;
                        const quotedText = quotedMessage.conversation ||
                            quotedMessage.extendedTextMessage?.text ||
                            quotedMessage.imageMessage?.caption ||
                            quotedMessage.videoMessage?.caption ||
                            '';
                        if (quotedText) {
                            const cleanQuotedText = quotedText.length > 50 ? quotedText.substring(0, 50) + '...' : quotedText;
                            audioContent = `[Em resposta a: "${cleanQuotedText}"] [AudioUrl:${fileUrl}] ${transcription || '(Transcrição indisponível)'}`;
                        }
                    }

                    await HistoryService.saveMessage(this.botId, sender, 'user', audioContent, msg.key.id, senderName);

                    // Responder via AI se o robô estiver no comando (e não for início de conversa e não for fora de expediente)
                    if (!isNewSession && !isOutsideOffice && !isAttending && transcription) {
                        const response = await this.processAI(transcription, sender);
                        if (response) await this.sendMessage(sender, response);
                    }
                } catch (err) {
                    this.emitLog(` Erro ao processar áudio: ${err.message}`, 'error');
                }
            } else if (sticker) {
                this.emitLog(` Figurinha de ${senderName}`);
                try {
                    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger });
                    const filename = `sticker_${msg.key.id}.webp`;
                    const filepath = path.join(DIRS.uploads, filename);
                    await fs.writeFile(filepath, buffer);

                    const fileUrl = `/uploads/${filename}`;
                    await HistoryService.saveMessage(this.botId, sender, 'user', fileUrl, msg.key.id, senderName);
                } catch (err) {
                    this.emitLog(` Erro ao salvar figurinha: ${err.message}`, 'error');
                }
            } else if (image) {
                this.emitLog(` Imagem de ${senderName}`);
                try {
                    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger });
                    const filename = `image_${msg.key.id}.jpeg`;
                    const filepath = path.join(DIRS.uploads, filename);
                    await fs.writeFile(filepath, buffer);

                    const fileUrl = `/uploads/${filename}`;
                    await HistoryService.saveMessage(this.botId, sender, 'user', `[ImageUrl:${fileUrl}]`, msg.key.id, senderName);
                } catch (err) {
                    this.emitLog(` Erro ao salvar imagem: ${err.message}`, 'error');
                }
            } else if (video) {
                this.emitLog(` Vídeo de ${senderName}`);
                try {
                    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger });
                    const filename = `video_${msg.key.id}.mp4`;
                    const filepath = path.join(DIRS.uploads, filename);
                    await fs.writeFile(filepath, buffer);

                    const fileUrl = `/uploads/${filename}`;
                    await HistoryService.saveMessage(this.botId, sender, 'user', `[VideoUrl:${fileUrl}]`, msg.key.id, senderName);
                } catch (err) {
                    this.emitLog(` Erro ao salvar vídeo: ${err.message}`, 'error');
                }
            } else if (document) {
                this.emitLog(` Documento de ${senderName}`);
                try {
                    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger });
                    const originalName = document.fileName || 'documento';
                    const ext = path.extname(originalName) || '.bin';
                    const filename = `doc_${msg.key.id}${ext}`;
                    const filepath = path.join(DIRS.uploads, filename);
                    await fs.writeFile(filepath, buffer);

                    const fileUrl = `/uploads/${filename}`;
                    await HistoryService.saveMessage(this.botId, sender, 'user', `[DocumentUrl:${fileUrl}|filename:${originalName}]`, msg.key.id, senderName);
                } catch (err) {
                    this.emitLog(` Erro ao salvar documento: ${err.message}`, 'error');
                }
            } else if (text) {
                this.emitLog(` Mensagem de ${senderName}: ${text.substring(0, 50)}`);
                await HistoryService.saveMessage(this.botId, sender, 'user', textToSave, msg.key.id, senderName);
                if (!isNewSession && !isOutsideOffice && !isAttending) {
                    const response = await this.processAI(text, sender);
                    if (response) await this.sendMessage(sender, response);
                }
            }
        } catch (error) {
            this.emitLog(` Erro mensagem: ${error.message}`, 'error');
        }
    }

    /**
     * ✅ PROCESSAMENTO COM PRIORIDADE: ARQUIVOS (DOCS) PRIMEIRO, DEPOIS QA
     */
    async processAI(text, userId) {
        const lowerText = text.toLowerCase().trim();
        const humanKeywords = [
            "atendente", "humano", "falar com atendente", "falar com humano",
            "falar com pessoa", "suporte humano", "atendente humano", "operador",
            "falar com operador", "transferir", "ajuda humana", "pessoa real", "atendimento humano",
            "falar com alguem", "falar com alguém"
        ];
        const requestedHuman = humanKeywords.some(kw => lowerText.includes(kw));

        if (requestedHuman) {
            this.emitLog(` ⚠️ Solicitação de atendente humano detectada para ${userId}`);
            const ChatService = require('./ChatService');
            await ChatService.setChatNeedsHuman(this.botId, userId, true);
            return "Entendido! Estou chamando um atendente humano para falar com você. Por favor, aguarde um momento. 🧑‍💻";
        }

        if (!this.openaiService && !(await this.initializeOpenAI())) {
            this.emitLog(` IA desativada para esta mensagem`);
            return null;
        }

        this.emitLog(` [Priority] Consultando documentos/arquivos primeiro...`);

        // 1. Tentar primeiro nos DOCUMENTOS (OpenAI Assistant)
        const docAnswer = await this.queryDocuments(text, userId, 0);

        // Detectar se o assistente não encontrou a informação
        const docAnswerLower = (docAnswer || "").toLowerCase();
        const notFoundKeywords = [
            "não encontrei",
            "não está disponível na minha base",
            "não possuo informação",
            "não há menção",
            "não encontrei essa informação",
            "base de conhecimento",
            "desculpe, não encontrei",
            "no info"
        ];

        const assistantFailed = !docAnswer ||
            docAnswer.trim().length < 5 ||
            notFoundKeywords.some(kw => docAnswerLower.includes(kw));

        if (!assistantFailed) {
            this.emitLog(` [Document Match] Resposta encontrada nos arquivos.`);
            return docAnswer;
        }

        this.emitLog(` [Document Fail] Não encontrado nos arquivos. Tentando QA local...`);

        // 2. Tentar no QA local como fallback
        const qas = this.config.qa || [];
        const msgText = text.toLowerCase().trim();
        let bestMatch = null;
        let highestScore = 0;

        for (const qa of qas) {
            const q = qa.question.toLowerCase().trim();
            const score = this.calculateSimilarity(msgText, q);
            if (score > highestScore) {
                highestScore = score;
                bestMatch = qa;
            }
        }

        const confidencePercent = (highestScore * 100).toFixed(1);

        if (highestScore >= this.qaThreshold) {
            this.emitLog(` [QA Match Fallback] Confiança: ${confidencePercent}% | Q: "${bestMatch.question}"`);
            return bestMatch.answer;
        }

        // 3. Se nada foi encontrado, significa falha do bot
        this.emitLog(` ⚠️ Intervenção humana necessária por falta de respostas para ${userId}`);
        const ChatService = require('./ChatService');
        await ChatService.setChatNeedsHuman(this.botId, userId, true);

        // Retorna a resposta do assistente (que geralmente é um "não encontrei")
        this.emitLog(` [No Match] Confiança QA: ${confidencePercent}% | Retornando resposta padrão.`);
        return docAnswer || "Desculpe, não encontrei essa informação na minha base de conhecimento.";
    }

    /**
     * ✅ Método para consultar documentos via OpenAI Assistant
     */
    async queryDocuments(text, userId, qaConfidence) {
        try {
            const threadKey = `thread_${this.botId}_${userId}`;
            const threadId = await getSetting(threadKey);

            const result = await this.openaiService.askAssistant(
                this.config.openaiAssistantId || this.openaiService.assistantId,
                threadId,
                text
            );

            if (result.threadId !== threadId) {
                await setSetting(threadKey, result.threadId);
            }

            if (result.error) {
                this.emitLog(` [OpenAI Error] ${result.error}`, 'error');
                return null;
            }

            return result.answer;
        } catch (error) {
            this.emitLog(` Erro OpenAI: ${error.message}`, 'error');
            return null;
        }
    }

    async sendMessage(to, text, quotedMsgId = null, senderName = 'Suporte Itec') {
        if (!this.isConnected || !this.sock) return;
        try {
            const isAudio = text.startsWith('[AudioUrl:') && text.endsWith(']');

            // Simular digitação/gravação antes de enviar para humanizar a conversa (apenas para o robô)
            if (senderName === 'Suporte Itec') {
                try {
                    if (isAudio) {
                        await this.sock.sendPresenceUpdate('recording', to);
                    } else {
                        await this.sock.sendPresenceUpdate('composing', to);
                    }
                    // Delay proporcional ao tamanho da mensagem (mínimo 1s, máximo 3.5s)
                    const delayMs = isAudio ? 3000 : Math.min(Math.max(text.length * 35, 1200), 3500);
                    await new Promise(resolve => setTimeout(resolve, delayMs));
                    await this.sock.sendPresenceUpdate('paused', to);
                } catch (presErr) {
                    // Silenciar erros de presença se o canal de status estiver indisponível
                }
            }

            let options = {};
            let textToSave = text;
            if (quotedMsgId) {
                const { getDatabase } = require('./DatabaseService');
                const db = getDatabase();
                const res = await db.query('SELECT * FROM messages WHERE id = $1', [quotedMsgId]);
                if (res.rows.length > 0) {
                    const orig = res.rows[0];
                    const fromMe = orig.role === 'assistant';

                    options.quoted = {
                        key: {
                            remoteJid: to,
                            fromMe: fromMe,
                            id: quotedMsgId
                        },
                        message: {
                            conversation: orig.content
                        }
                    };

                    // Limpar o prefixo da mensagem original se ela mesma era uma citação
                    let origText = orig.content;
                    if (origText.startsWith('[Em resposta a: "')) {
                        const closeIdx = origText.indexOf('"] ');
                        if (closeIdx !== -1) {
                            origText = origText.substring(closeIdx + 3);
                        }
                    }
                    const cleanOrigText = origText.length > 50 ? origText.substring(0, 50) + '...' : origText;
                    textToSave = `[Em resposta a: "${cleanOrigText}"] ${text}`;
                }
            }

            const isSticker = (text.startsWith('http') || text.startsWith('/uploads/')) &&
                (text.endsWith('.png') || text.includes('flaticon') || text.endsWith('.webp')) &&
                !text.startsWith('[AudioUrl:');
            const isImageMsg = text.startsWith('[ImageUrl:') && text.endsWith(']');
            const isVideoMsg = text.startsWith('[VideoUrl:') && text.endsWith(']');
            const isDocumentMsg = text.startsWith('[DocumentUrl:') && text.endsWith(']');

            let sentMsg;
            if (isAudio) {
                const audioPath = text.replace('[AudioUrl:', '').replace(']', '');
                const filename = audioPath.replace('/uploads/', '');
                const { DIRS } = require('../config');
                let filepath = path.join(DIRS.uploads, filename);

                // Só converte se não for um arquivo .ogg já padronizado (para evitar dupla compressão)
                if (path.extname(filepath).toLowerCase() !== '.ogg') {
                    const { convertToWhatsAppOgg } = require('../utils/audio');
                    const tempConvertedPath = filepath.replace(path.extname(filepath), '') + '_temp.ogg';
                    const finalOggPath = filepath.replace(path.extname(filepath), '') + '.ogg';
                    
                    try {
                        if (await fs.pathExists(filepath)) {
                            await convertToWhatsAppOgg(filepath, tempConvertedPath);
                            // Substitui o original pelo áudio convertido e padronizado
                            await fs.move(tempConvertedPath, finalOggPath, { overwrite: true });
                            filepath = finalOggPath;
                        }
                    } catch (convErr) {
                        console.error('[ERRO TRANSCODIFICAÇÃO WHATSAPP]', convErr);
                        if (await fs.pathExists(tempConvertedPath)) {
                            await fs.remove(tempConvertedPath).catch(() => {});
                        }
                    }
                }

                const buffer = await fs.readFile(filepath);

                sentMsg = await this.sock.sendMessage(to, {
                    audio: buffer,
                    mimetype: 'audio/ogg; codecs=opus',
                    ptt: true
                }, options);
            } else if (isSticker) {
                let stickerSource = text;
                if (text.startsWith('/uploads/')) {
                    const { DIRS } = require('../config');
                    const filename = text.replace('/uploads/', '');
                    stickerSource = path.join(DIRS.uploads, filename);
                }
                sentMsg = await this.sock.sendMessage(to, { sticker: { url: stickerSource } }, options);
            } else if (isImageMsg) {
                const imageUrl = text.replace('[ImageUrl:', '').replace(']', '');
                const filename = imageUrl.replace('/uploads/', '');
                const { DIRS } = require('../config');
                const filepath = path.join(DIRS.uploads, filename);
                sentMsg = await this.sock.sendMessage(to, { image: { url: filepath } }, options);
            } else if (isVideoMsg) {
                const videoUrl = text.replace('[VideoUrl:', '').replace(']', '');
                const filename = videoUrl.replace('/uploads/', '');
                const { DIRS } = require('../config');
                const filepath = path.join(DIRS.uploads, filename);
                sentMsg = await this.sock.sendMessage(to, { video: { url: filepath } }, options);
            } else if (isDocumentMsg) {
                const inner = text.replace('[DocumentUrl:', '').replace(']', '');
                const parts = inner.split('|');
                const fileUrl = parts[0];
                const filenamePart = parts.find(p => p.startsWith('filename:'));
                const originalName = filenamePart ? filenamePart.replace('filename:', '') : 'documento';

                const filename = fileUrl.replace('/uploads/', '');
                const { DIRS } = require('../config');
                const filepath = path.join(DIRS.uploads, filename);
                const mimetype = getMimeType(filepath);

                sentMsg = await this.sock.sendMessage(to, {
                    document: { url: filepath },
                    mimetype: mimetype,
                    fileName: originalName
                }, options);
            } else {
                const textWithSender = `*${senderName}*\n${text}`;
                sentMsg = await this.sock.sendMessage(to, { text: textWithSender }, options);
            }
            const sentId = sentMsg?.key?.id || `msg_${Date.now()}`;

            // Capturar mapeamento LID <-> PN a partir da mensagem enviada
            if (sentMsg && sentMsg.key) {
                const rJid = sentMsg.key.remoteJid;
                const rAlt = sentMsg.key.remoteJidAlt;
                if (rJid && rAlt) {
                    if (rJid.endsWith('@lid') && rAlt.endsWith('@s.whatsapp.net')) {
                        const ContactService = require('./ContactService');
                        await ContactService.saveLidMapping(rJid, rAlt);
                    } else if (rJid.endsWith('@s.whatsapp.net') && rAlt.endsWith('@lid')) {
                        const ContactService = require('./ContactService');
                        await ContactService.saveLidMapping(rAlt, rJid);
                    }
                } else if (rJid && rJid.endsWith('@lid') && to.endsWith('@s.whatsapp.net')) {
                    const ContactService = require('./ContactService');
                    await ContactService.saveLidMapping(rJid, to);
                }
            }

            await HistoryService.saveMessage(this.botId, to, 'assistant', textToSave, sentId, senderName);
            if (this.io) {
                this.io.emit('whatsapp-message-sent', {
                    botId: this.botId,
                    contactId: to.split('@')[0],
                    message: textToSave,
                    timestamp: Date.now()
                });
            }
        } catch (error) {
            this.emitLog(` Erro envio: ${error.message}`, 'error');
        }
    }

    async sendReaction(to, messageId, reaction) {
        if (!this.isConnected || !this.sock) return;
        try {
            const { getDatabase } = require('./DatabaseService');
            const db = getDatabase();
            const res = await db.query('SELECT role, userid FROM messages WHERE id = $1', [messageId]);
            let fromMe = false;
            let targetJid = to;
            if (res.rows.length > 0) {
                fromMe = res.rows[0].role === 'assistant';
                targetJid = res.rows[0].userid;
            }

            const reactionMessage = {
                react: {
                    text: reaction || '',
                    key: {
                        remoteJid: targetJid,
                        fromMe: fromMe,
                        id: messageId
                    }
                }
            };

            await this.sock.sendMessage(targetJid, reactionMessage);
            await HistoryService.updateReaction(messageId, reaction);

            if (this.io) {
                this.io.emit('whatsapp-reaction-updated', {
                    botId: this.botId,
                    contactJid: to,
                    messageId: messageId,
                    reaction: reaction
                });
            }
        } catch (error) {
            this.emitLog(` Erro ao reagir: ${error.message}`, 'error');
        }
    }

    async start(forceNewAuth = false) {
        if (this.isStarting) {
            this.emitLog(` Já existe uma inicialização em curso para este bot.`);
            return;
        }

        try {
            this.isStarting = true;
            await this.loadConfig(true);

            if (!this.openaiService) {
                await this.initializeOpenAI();
            }

            const authDir = path.join(process.cwd(), 'auth_info', this.botId);
            if (forceNewAuth) {
                try {
                    await fs.remove(authDir);
                    await this.clearQRFile();
                    this.emitLog(` Sessão anterior removida.`);
                } catch (e) {
                    this.emitLog(` Erro ao remover sessão antiga: ${e.message}`);
                }
            }

            const { state, saveCreds } = await useMultiFileAuthState(authDir);

            // Tenta obter versão com timeout para evitar travamento
            let version = [2, 3000, 1015901307]; // Versão de fallback
            try {
                const latest = await fetchLatestBaileysVersion().catch(() => null);
                if (latest && latest.version) version = latest.version;
            } catch (e) { /* use default */ }

            this.sock = makeWASocket({
                logger: pino({ level: 'error' }),
                auth: state,
                version,
                browser: ["Exata Chatbot", "Desktop", "1.0.0"],
                printQRInTerminal: false,
                connectTimeoutMs: 60000,
                defaultQueryTimeoutMs: 60000,
                keepAliveIntervalMs: 30000,
                retryRequestDelayMs: 5000,
                msgRetryCounterCache: null, // Evitar problemas de recriptografia recorrente
                syncFullHistory: true,
                shouldSyncHistoryMessage: () => true
            });

            this.setupEvents(saveCreds);
        } catch (error) {
            this.emitLog(` ❌ Erro ao iniciar conexão: ${error.message}`, 'error');
        } finally {
            this.isStarting = false;
        }
    }

    async clearQRFile() {
        try {
            const qrPath = path.join(__dirname, '..', '..', 'bot-configs', `${this.botId}_qr.json`);
            if (await fs.pathExists(qrPath)) {
                await fs.remove(qrPath);
            }
            if (this.io) {
                this.io.emit('qr-clear', { botId: this.botId });
            }
        } catch (e) {
            // silent
        }
    }

    stop() {
        if (this.sock) {
            this.sock.ev.removeAllListeners();
            this.sock.end();
            this.sock = null;
        }
        this.isConnected = false;
        if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout);
    }

    /**
     * Calcula similaridade entre duas strings (0 a 1)
     * Usa Distância de Levenshtein normalizada
     */
    calculateSimilarity(s1, s2) {
        if (!s1 || !s2) return 0;
        const longer = s1.length > s2.length ? s1 : s2;
        const shorter = s1.length > s2.length ? s2 : s1;
        const longerLength = longer.length;
        if (longerLength === 0) return 1.0;

        // Distância de Levenshtein
        const costs = new Array();
        for (let i = 0; i <= s1.length; i++) {
            let lastValue = i;
            for (let j = 0; j <= s2.length; j++) {
                if (i === 0) {
                    costs[j] = j;
                } else if (j > 0) {
                    let newValue = costs[j - 1];
                    if (s1.charAt(i - 1) !== s2.charAt(j - 1)) {
                        newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
                    }
                    costs[j - 1] = lastValue;
                    lastValue = newValue;
                }
            }
            if (i > 0) costs[s2.length] = lastValue;
        }

        const distance = costs[s2.length];
        return (longerLength - distance) / longerLength;
    }
}

module.exports = WhatsAppService;