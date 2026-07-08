const fs = require('fs-extra');
const path = require('path');

class MigrationService {
    constructor(db) {
        this.db = db; // Agora é o pool do pg
        this.migrationsPath = path.join(__dirname, '..', '..', 'migrations');
    }

    async init() {
        await this.db.query(`
            CREATE TABLE IF NOT EXISTS migrations_history (
                id SERIAL PRIMARY KEY,
                name TEXT UNIQUE NOT NULL,
                executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
    }

    async run() {
        await this.init();
        
        const coreMigrations = [
            {
                name: '001_initial_schema',
                up: `
                    CREATE TABLE IF NOT EXISTS settings (
                        key TEXT PRIMARY KEY,
                        value TEXT NOT NULL
                    );
                    CREATE TABLE IF NOT EXISTS users (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        email TEXT UNIQUE NOT NULL,
                        password TEXT NOT NULL,
                        role TEXT NOT NULL DEFAULT 'user',
                        "apartmentNumber" TEXT,
                        "phoneNumber" TEXT,
                        "createdAt" TEXT NOT NULL,
                        "isActive" BOOLEAN NOT NULL DEFAULT TRUE
                    );
                    CREATE TABLE IF NOT EXISTS bots (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        "openaiApiKey" TEXT,
                        model TEXT NOT NULL DEFAULT 'gpt-3.5-turbo',
                        "maxTokens" INTEGER NOT NULL DEFAULT 500,
                        temperature REAL NOT NULL DEFAULT 0.7,
                        "systemPrompt" TEXT,
                        "uploadedFiles" TEXT,
                        qa TEXT,
                        "lastActivity" TEXT,
                        "userId" TEXT,
                        "adminId" TEXT,
                        "createdAt" TEXT NOT NULL,
                        FOREIGN KEY ("userId") REFERENCES users(id),
                        FOREIGN KEY ("adminId") REFERENCES users(id)
                    );
                `
            },
            {
                name: '002_add_bot_columns',
                up: `
                    DO $$ 
                    BEGIN 
                        BEGIN
                            ALTER TABLE bots ADD COLUMN "ignoreGroups" BOOLEAN NOT NULL DEFAULT TRUE;
                        EXCEPTION
                            WHEN duplicate_column THEN RAISE NOTICE 'column ignoreGroups already exists in bots';
                        END;
                        BEGIN
                            ALTER TABLE bots ADD COLUMN "adminPhoneNumber" TEXT;
                        EXCEPTION
                            WHEN duplicate_column THEN RAISE NOTICE 'column adminPhoneNumber already exists in bots';
                        END;
                        BEGIN
                            ALTER TABLE bots ADD COLUMN "operationMode" TEXT NOT NULL DEFAULT 'standard';
                        EXCEPTION
                            WHEN duplicate_column THEN RAISE NOTICE 'column operationMode already exists in bots';
                        END;
                        BEGIN
                            ALTER TABLE bots ADD COLUMN "openaiAssistantId" TEXT;
                        EXCEPTION
                            WHEN duplicate_column THEN RAISE NOTICE 'column openaiAssistantId already exists in bots';
                        END;
                        BEGIN
                            ALTER TABLE bots ADD COLUMN "openaiVectorStoreId" TEXT;
                        EXCEPTION
                            WHEN duplicate_column THEN RAISE NOTICE 'column openaiVectorStoreId already exists in bots';
                        END;
                    END $$;
                `
            },
            {
                name: '003_notifications_table',
                up: `
                    CREATE TABLE IF NOT EXISTS notifications (
                        id TEXT PRIMARY KEY,
                        "userId" TEXT NOT NULL,
                        title TEXT NOT NULL,
                        message TEXT NOT NULL,
                        type TEXT DEFAULT 'Informativo',
                        "createdAt" TEXT NOT NULL,
                        "updatedAt" TEXT,
                        "isRead" BOOLEAN NOT NULL DEFAULT FALSE,
                        "sentBy" TEXT,
                        FOREIGN KEY ("userId") REFERENCES users(id)
                    );
                `
            },
            {
                name: '004_messages_table',
                up: `
                    CREATE TABLE IF NOT EXISTS messages (
                        id TEXT PRIMARY KEY,
                        botId TEXT NOT NULL,
                        userId TEXT NOT NULL,
                        role TEXT NOT NULL,
                        content TEXT NOT NULL,
                        timestamp TEXT NOT NULL,
                        FOREIGN KEY (botId) REFERENCES bots(id)
                    );
                    CREATE INDEX IF NOT EXISTS idx_messages_botId ON messages(botId);
                    CREATE INDEX IF NOT EXISTS idx_messages_userId ON messages(userId);
                `
            },
            {
                name: '005_default_admin',
                up: `
                    INSERT INTO users (id, name, email, password, role, "createdAt", "isActive")
                    VALUES (
                        'admin_default',
                        'Suporte Exata',
                        'suporte@exata.net',
                        '${require('../utils/crypto').encrypt('admex123')}',
                        'admin',
                        '${new Date().toISOString()}',
                        TRUE
                    ) ON CONFLICT (id) DO NOTHING;
                `
            },
            {
                name: '006_qa_table',
                up: `
                    CREATE TABLE IF NOT EXISTS bot_qa (
                        id TEXT PRIMARY KEY,
                        "botId" TEXT NOT NULL,
                        question TEXT NOT NULL,
                        answer TEXT NOT NULL,
                        "createdAt" TEXT NOT NULL,
                        FOREIGN KEY ("botId") REFERENCES bots(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_qa_botId ON bot_qa("botId");
                `
            },
            {
                name: '007_contacts_table',
                up: `
                    CREATE TABLE IF NOT EXISTS contacts (
                        id TEXT PRIMARY KEY,
                        "botId" TEXT NOT NULL,
                        name TEXT NOT NULL,
                        "phoneNumber" TEXT NOT NULL,
                        jid TEXT NOT NULL,
                        "createdAt" TEXT NOT NULL,
                        "updatedAt" TEXT NOT NULL,
                        FOREIGN KEY ("botId") REFERENCES bots(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_contacts_botId ON contacts("botId");
                    CREATE INDEX IF NOT EXISTS idx_contacts_phoneNumber ON contacts("phoneNumber");
                `
            },
            {
                name: '008_add_reaction_to_messages',
                up: `
                    ALTER TABLE messages ADD COLUMN IF NOT EXISTS reaction TEXT;
                `
            },
            {
                name: '009_lid_mappings_table',
                up: `
                    CREATE TABLE IF NOT EXISTS lid_mappings (
                        lid TEXT PRIMARY KEY,
                        jid TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_lid_mappings_jid ON lid_mappings(jid);
                `
            },
            {
                name: '010_add_profile_pic_columns',
                up: `
                    ALTER TABLE contacts ADD COLUMN IF NOT EXISTS "profilePicUrl" TEXT;
                    ALTER TABLE chats ADD COLUMN IF NOT EXISTS "profilePicUrl" TEXT;
                `
            },
            {
                name: '011_quick_messages_table',
                up: `
                    CREATE TABLE IF NOT EXISTS quick_messages (
                        id SERIAL PRIMARY KEY,
                        shortcut TEXT UNIQUE NOT NULL,
                        content TEXT NOT NULL,
                        "createdAt" TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    );
                `
            },
            {
                name: '012_default_quick_messages',
                up: `
                    INSERT INTO quick_messages (shortcut, content) VALUES
                    ('/notificacao', 'Olá *{nome}*, você tem uma nova notificação do condomínio (*{titulo}*). Por favor, verifique assim que possível.'),
                    ('/senha', 'Karllos0316@'),
                    ('/boasvindas', 'Olá *{nome}*, seja muito bem-vindo(a)! Como posso te ajudar hoje?'),
                    ('/suporte', 'Olá *{nome}*, o seu atendimento foi encaminhado para o suporte técnico. Por favor, aguarde um momento.')
                    ON CONFLICT (shortcut) DO NOTHING;
                `
            },
            {
                name: '013_messages_sender_name',
                up: `
                    ALTER TABLE messages ADD COLUMN IF NOT EXISTS "senderName" TEXT;
                `
            },
            {
                name: '014_chats_needs_human',
                up: `
                    ALTER TABLE chats ADD COLUMN IF NOT EXISTS "needsHuman" BOOLEAN DEFAULT FALSE;
                `
            }
        ];

        for (const migration of coreMigrations) {
            const alreadyRunRes = await this.db.query('SELECT id FROM migrations_history WHERE name = $1', [migration.name]);
            if (alreadyRunRes.rows.length === 0) {
                console.log(`🚚 Executando migração: ${migration.name}`);
                try {
                    await this.db.query(migration.up);
                    await this.db.query('INSERT INTO migrations_history (name) VALUES ($1)', [migration.name]);
                    console.log(`✅ Migração ${migration.name} finalizada`);
                } catch (error) {
                    if (error.message.includes('already exists') || error.message.includes('duplicate_column')) {
                        await this.db.query('INSERT INTO migrations_history (name) VALUES ($1)', [migration.name]);
                        console.log(`ℹ️ Migração ${migration.name} já aplicada, marcada como concluída`);
                    } else {
                        console.error(`❌ Erro na migração ${migration.name}:`, error);
                        throw error;
                    }
                }
            }
        }
        await this.cleanupDuplicateChats();
    }

    async cleanupDuplicateChats() {
        console.log('🧹 [Cleanup] Iniciando verificação de chats duplicados históricos no banco...');
        try {
            const mappingRes = await this.db.query('SELECT lid, jid FROM lid_mappings');
            const mappings = mappingRes.rows;

            if (mappings.length > 0) {
                console.log(`🧹 [Cleanup] Processando ${mappings.length} mapeamentos LID/JID para unificação de chats...`);
                for (const map of mappings) {
                    const lid = map.lid;
                    const jid = map.jid;

                    // Unificar proativamente as mensagens do LID para o JID do telefone
                    await this.db.query(
                        'UPDATE messages SET userid = $1 WHERE userid = $2',
                        [jid, lid]
                    );

                    const chatsRes = await this.db.query(
                        'SELECT * FROM chats WHERE "contactJid" = $1 OR "contactJid" = $2 ORDER BY "updatedAt" DESC',
                        [lid, jid]
                    );

                    if (chatsRes.rows.length > 1) {
                        console.log(`🧹 [Cleanup] Encontrados ${chatsRes.rows.length} chats para LID ${lid} / JID ${jid}. Mesclando...`);
                        
                        let primaryChat = chatsRes.rows.find(c => c.contactJid === jid) || chatsRes.rows[0];
                        const botId = primaryChat.botId;
                        const canonicalId = `chat_${botId}_${jid.split('@')[0]}`;
                        const chatsToDelete = chatsRes.rows.filter(c => c.id !== primaryChat.id);

                        for (const dupChat of chatsToDelete) {
                            console.log(`   -> Mesclando histórico do chat ${dupChat.id} (JID: ${dupChat.contactJid}) para o principal ${primaryChat.id}`);
                            
                            await this.db.query(
                                'UPDATE messages SET userid = $1 WHERE botid = $2 AND userid = $3',
                                [jid, botId, dupChat.contactJid]
                            );

                            if (primaryChat.status === 'finished' && dupChat.status === 'attending') {
                                primaryChat.status = 'attending';
                                primaryChat.attendantId = dupChat.attendantId;
                            } else if (primaryChat.status === 'waiting' && dupChat.status === 'attending') {
                                primaryChat.status = 'attending';
                                primaryChat.attendantId = dupChat.attendantId;
                            }

                            await this.db.query('DELETE FROM chats WHERE id = $1', [dupChat.id]);
                        }

                        await this.db.query(
                            'UPDATE chats SET "contactJid" = $1, id = $2, status = $3, "attendantId" = $4 WHERE id = $5',
                            [jid, canonicalId, primaryChat.status, primaryChat.attendantId, primaryChat.id]
                        );
                    } else if (chatsRes.rows.length === 1) {
                        const chat = chatsRes.rows[0];
                        const botId = chat.botId;
                        const canonicalId = `chat_${botId}_${jid.split('@')[0]}`;
                        if (chat.contactJid === lid || chat.id !== canonicalId) {
                            console.log(`   -> Corrigindo chat único ${chat.id} de LID ${lid} para JID canônico ${jid}`);
                            await this.db.query(
                                'UPDATE chats SET "contactJid" = $1, id = $2 WHERE id = $3',
                                [jid, canonicalId, chat.id]
                            );
                        }
                    }
                }
            }

            const genericDupRes = await this.db.query(`
                SELECT "botId", "contactJid" FROM chats 
                GROUP BY "botId", "contactJid" 
                HAVING COUNT(*) > 1
            `);

            for (const row of genericDupRes.rows) {
                const { botId, contactJid } = row;
                console.log(`🧹 [Cleanup] Resolvendo duplicação estrita de contactJid no banco: Bot: ${botId}, JID: ${contactJid}`);
                const chatsRes = await this.db.query(
                    'SELECT * FROM chats WHERE "botId" = $1 AND "contactJid" = $2 ORDER BY "updatedAt" DESC',
                    [botId, contactJid]
                );

                if (chatsRes.rows.length > 1) {
                    const primaryChat = chatsRes.rows[0];
                    const canonicalId = `chat_${botId}_${contactJid.split('@')[0]}`;
                    const chatsToDelete = chatsRes.rows.slice(1);

                    for (const dupChat of chatsToDelete) {
                        await this.db.query('DELETE FROM chats WHERE id = $1', [dupChat.id]);
                    }

                    await this.db.query(
                        'UPDATE chats SET id = $1 WHERE id = $2',
                        [canonicalId, primaryChat.id]
                    );
                }
            }

            console.log('🧹 [Cleanup] Limpeza de chats duplicados concluída com sucesso!');
        } catch (error) {
            console.error('❌ Erro no cleanupDuplicateChats:', error);
        }
    }
}

module.exports = MigrationService;
