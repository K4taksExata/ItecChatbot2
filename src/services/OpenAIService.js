const OpenAI = require('openai');
const fs = require('fs-extra');
const path = require('path');
const axios = require('axios');
const { logger } = require('../utils/logger');

class OpenAIService {
    constructor(apiKey) {
        if (!apiKey || apiKey === 'sua_api_key_aqui') {
            throw new Error('Chave de API da OpenAI nao configurada corretamente.');
        }
        this.openai = new OpenAI({ apiKey });
        this.apiKey = apiKey;

        console.log(`[OpenAIService] Inicializado com chave: ${apiKey.substring(0, 7)}...`);
        if (this.openai.beta) {
            console.log(`[OpenAIService] Beta APIs disponiveis: ${Object.keys(this.openai.beta).join(', ')}`);
        }
    }

    async getOrCreateAssistant(botConfig) {
        try {
            let assistant;
            const assistantConfig = {
                name: "Dona Cecilia Oficial", 
                instructions: `${botConfig.systemPrompt || 'Voce e um assistente prestativo.'}

REGRAS DE OPERACAO (IMPORTANTE):
1. Se encontrar informacao nos arquivos (Regimento, Atas, documentos PDF/TXT), responda com base nela.
2. Se NAO encontrar nos arquivos, deixe claro que a informacao nao esta disponivel na base de conhecimento.
3. SEMPRE mantenha o tom amigavel, simpatico e profissional.
4. Se nao souber, NUNCA invente informacoes ou suponha dados.
5. Voce e Dona Cecilia, assistente virtual do Condominio - seja acessivel e humana nas respostas.`,
                model: "gpt-4o-mini",
                tools: [{ type: "file_search" }]
            };

            if (botConfig.openaiVectorStoreId) {
                assistantConfig.tool_resources = {
                    file_search: {
                        vector_store_ids: [botConfig.openaiVectorStoreId]
                    }
                };
            }

            console.log(`[OpenAI Update] Atualizando Assistente ${botConfig.openaiAssistantId}...`);

            if (botConfig.openaiAssistantId) {
                try {
                    assistant = await this.openai.beta.assistants.update(botConfig.openaiAssistantId, assistantConfig);
                    console.log(`[OK] Assistente atualizado.`);
                    return assistant;
                } catch (e) {
                    console.warn(`[AVISO] Erro ao atualizar assistente: ${e.message}`);
                }
            }

            assistant = await this.openai.beta.assistants.create(assistantConfig);
            return assistant;
        } catch (error) {
            console.error('[ERRO] Ao obter/criar assistente:', error.message);
            throw error;
        }
    }

    async getOrCreateVectorStore(botConfig) {
        try {
            let vectorStore;
            
            const vsInstance = this.openai.vectorStores || this.openai.beta?.vectorStores;

            if (!vsInstance) {
                console.error('[ERRO] API de Vector Stores nao encontrada no SDK!');
                console.log('  OpenAI keys:', Object.keys(this.openai).join(', '));
                if (this.openai.beta) {
                    console.log('  Beta keys:', Object.keys(this.openai.beta).join(', '));
                }
                throw new Error('SDK da OpenAI nao suporta Vector Stores');
            }

            if (botConfig.openaiVectorStoreId) {
                try {
                    vectorStore = await vsInstance.retrieve(botConfig.openaiVectorStoreId);
                    console.log(`[OK] Vector Store encontrado: ${botConfig.openaiVectorStoreId}`);
                    return vectorStore;
                } catch (e) {
                    console.warn(`[AVISO] Vector Store nao encontrado. Criando novo...`);
                }
            }

            vectorStore = await vsInstance.create({
                name: `Vector Store - ${botConfig.name} (${new Date().toISOString()})`
            });
            console.log(`[OK] Vector Store criado: ${vectorStore.id}`);
            return vectorStore;
        } catch (error) {
            console.error('[ERRO] Ao obter/criar Vector Store:', error.message);
            throw error;
        }
    }

    async uploadFileAndAddToVectorStore(filePath, originalName, vectorStoreId, existingFileId = null) {
        try {
            let fileId = existingFileId;

            if (!fileId) {
                if (!(await fs.pathExists(filePath))) {
                    throw new Error(`Arquivo nao encontrado: ${filePath}`);
                }

                console.log(`[UPLOAD] Uploadando ${originalName}...`);
                
                const fileStream = fs.createReadStream(filePath);

                const response = await this.openai.files.create({
                    file: fileStream,
                    purpose: "assistants",
                });
                
                fileId = response.id;
                console.log(`[OK] Arquivo uploaded: ${fileId}`);
            } else {
                console.log(`[REUSE] Arquivo cloud: ${originalName} (${fileId})`);
            }

            const vsInstance = this.openai.vectorStores || this.openai.beta?.vectorStores;
            if (vectorStoreId && vsInstance) {
                try {
                    const existingFiles = await vsInstance.files.list(vectorStoreId);
                    const alreadyExists = existingFiles.data?.some(f => f.id === fileId);
                    
                    if (!alreadyExists) {
                        await vsInstance.files.create(vectorStoreId, { file_id: fileId });
                        console.log(`[OK] Arquivo vinculado ao Vector Store`);
                    } else {
                        console.log(`[OK] Arquivo ja esta no Vector Store`);
                    }
                } catch (e) {
                    if (!e.message.includes('already exists')) {
                        console.error(`[ERRO] Erro ao vincular: ${e.message}`);
                    }
                }
            }

            return { id: fileId };
        } catch (error) {
            console.error('[ERRO] Upload de arquivo:', error.message);
            throw error;
        }
    }

    async transcribeAudio(audioBuffer, filename = 'audio.ogg') {
        try {
            const tempDir = path.join(__dirname, '..', '..', 'temp');
            await fs.ensureDir(tempDir);
            const tempFile = path.join(tempDir, `transcribe_${Date.now()}_${filename}`);
            await fs.writeFile(tempFile, audioBuffer);

            const transcription = await this.openai.audio.transcriptions.create({
                file: fs.createReadStream(tempFile),
                model: "whisper-1",
            });

            await fs.remove(tempFile);
            return transcription.text;
        } catch (error) {
            console.error('[ERRO] Transcricao:', error.message);
            throw error;
        }
    }

    async generateTTS(text, voice = 'alloy') {
        try {
            const mp3 = await this.openai.audio.speech.create({
                model: "tts-1",
                voice: voice,
                input: text,
            });
            return Buffer.from(await mp3.arrayBuffer());
        } catch (error) {
            console.error('[ERRO] TTS:', error.message);
            throw error;
        }
    }

    async askAssistant(assistantId, threadId, question) {
        try {
            if (!assistantId) {
                console.error('[ERRO] Assistant ID nao fornecido!');
                return {
                    answer: null,
                    threadId: null,
                    error: 'Assistant nao configurado',
                    isException: true
                };
            }

            let currentThreadId = threadId;
            if (!currentThreadId) {
                const thread = await this.openai.beta.threads.create();
                currentThreadId = thread.id;
                console.log(`[OK] Nova thread: ${currentThreadId}`);
            }

            await this.openai.beta.threads.messages.create(currentThreadId, {
                role: "user",
                content: question
            });

            const run = await this.openai.beta.threads.runs.create(currentThreadId, {
                assistant_id: assistantId
            });

            console.log(`[PROCESS] Run iniciado: ${run.id}`);

            let runStatus = await this.openai.beta.threads.runs.retrieve(currentThreadId, run.id);
            let attempts = 0;
            const maxAttempts = 120;
            
            while (runStatus.status !== 'completed' && attempts < maxAttempts) {
                if (['failed', 'cancelled', 'expired'].includes(runStatus.status)) {
                    console.error(`[ERRO] Run falhou: ${runStatus.status}`);
                    
                    return {
                        answer: null,
                        threadId: currentThreadId,
                        error: `Run falhou: ${runStatus.status}`,
                        errorDetails: runStatus.last_error,
                        isRunError: true
                    };
                }

                await new Promise(r => setTimeout(r, 1000));
                runStatus = await this.openai.beta.threads.runs.retrieve(currentThreadId, run.id);
                attempts++;
            }

            if (attempts >= maxAttempts) {
                console.error(`[ERRO] Run timeout`);
                return {
                    answer: null,
                    threadId: currentThreadId,
                    error: 'Timeout ao processar',
                    isTimeout: true
                };
            }

            const messages = await this.openai.beta.threads.messages.list(currentThreadId);
            const lastMessage = messages.data.find(m => m.role === 'assistant' && m.run_id === run.id);
            
            let rawResponse = lastMessage?.content?.[0]?.text?.value || null;
            
            if (!rawResponse || rawResponse.trim().length === 0) {
                console.warn(`[AVISO] Resposta vazia para: "${question}"`);
                return {
                    answer: null,
                    threadId: currentThreadId,
                    error: 'Nenhuma informacao encontrada',
                    isEmpty: true,
                    isEmptyResponse: true
                };
            }
            
            rawResponse = rawResponse.replace(/\u3010.*?\u3011/g, '').trim();

            console.log(`[RESPOSTA] Recebida: ${rawResponse.substring(0, 80)}...`);

            return {
                answer: rawResponse,
                threadId: currentThreadId,
                success: true
            };
        } catch (error) {
            console.error('[ERRO] Consultando assistente:', error.message);
            
            return {
                threadId: threadId || null,
                error: error.message,
                isException: true,
                exceptionDetails: error
            };
        }
    }
}

module.exports = OpenAIService;