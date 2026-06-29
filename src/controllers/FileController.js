const fs = require('fs-extra');
const path = require('path');
const { DIRS } = require('../config');
const { execFile } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

class FileController {
    /**
     * Upload de arquivo para ser processado pela OpenAI futuramente
     * CORRIGIDO: Agora salva com extensão correta e converte áudio para .ogg Opus
     */
    async upload(req, res) {
        try {
            if (!req.file) return res.status(400).json({ error: 'Arquivo nao enviado' });
            
            const filePath = req.file.path;
            const originalName = req.file.originalname;
            
            // Extrair extensão do arquivo original
            const ext = path.extname(originalName).toLowerCase();
            
            // Se não tiver extensão, detectar pelo MIME type
            let finalExt = ext;
            if (!finalExt) {
                finalExt = this.getExtensionFromMimeType(req.file.mimetype);
            }
            
            // Caso seja áudio (por exemplo, gravado via MediaRecorder no frontend como .webm)
            // convertemos para .ogg usando o ffmpeg para compatibilidade nativa no WhatsApp
            const isAudio = ext === '.webm' || req.file.mimetype.startsWith('audio/');
            
            if (isAudio) {
                const newFileName = req.file.filename + '.ogg';
                const newFilePath = path.join(path.dirname(filePath), newFileName);
                
                // Converter usando o ffmpeg estático com parâmetros de qualidade de estúdio (Opus 64kbps, 48kHz)
                await new Promise((resolve, reject) => {
                    execFile(ffmpegPath, ['-y', '-i', filePath, '-c:a', 'libopus', '-b:a', '64k', '-ar', '48000', '-ac', '1', newFilePath], (error) => {
                        if (error) {
                            console.error('[ERRO CONVERSÃO FFMPEG]', error);
                            reject(error);
                        } else {
                            resolve();
                        }
                    });
                });
                
                // Apagar o arquivo original temporário enviado pelo multer
                await fs.remove(filePath);
                
                console.log(`[CONVERTIDO AUDIO] ${originalName} -> ${newFileName}`);
                
                return res.json({
                    id: Date.now(),
                    originalName: originalName,
                    fileName: newFileName,
                    filePath: newFilePath,
                    textFileName: '',
                    textFilePath: 'presente',
                    content: 'Áudio gravado e convertido com sucesso',
                    contentLength: req.file.size,
                    uploadedAt: new Date().toISOString()
                });
            }
            
            // Lógica normal para outros tipos de arquivo
            const newFileName = req.file.filename + finalExt;
            const newFilePath = path.join(path.dirname(filePath), newFileName);
            
            await fs.rename(filePath, newFilePath);
            
            console.log(`[OK] Arquivo recebido: ${originalName} (${req.file.size} bytes)`);
            console.log(`[SALVO] ${newFileName}`);
            
            res.json({
                id: Date.now(),
                originalName: originalName,
                fileName: newFileName,
                filePath: newFilePath,
                textFileName: '',
                textFilePath: 'presente',
                content: 'Arquivo aguardando processamento OpenAI',
                contentLength: req.file.size,
                uploadedAt: new Date().toISOString()
            });
        } catch (error) {
            console.error('[ERRO] FileController.upload:', error);
            res.status(500).json({ error: 'Erro no upload: ' + error.message });
        }
    }
    
    /**
     * Detectar extensão pelo MIME type
     */
    getExtensionFromMimeType(mimeType) {
        const mimeMap = {
            'application/pdf': '.pdf',
            'text/plain': '.txt',
            'text/csv': '.csv',
            'application/msword': '.doc',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
            'application/vnd.ms-excel': '.xls',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx'
        };
        return mimeMap[mimeType] || '.bin';
    }

    async listStickers(req, res) {
        try {
            const fs = require('fs-extra');
            const { DIRS } = require('../config');
            const files = await fs.readdir(DIRS.uploads);
            const stickers = files
                .filter(file => file.startsWith('sticker_') && file.endsWith('.webp'))
                .map(file => `/uploads/${file}`);
            res.json({ success: true, stickers });
        } catch (error) {
            console.error('[ERRO] FileController.listStickers:', error);
            res.status(500).json({ error: 'Erro ao listar stickers: ' + error.message });
        }
    }
}

module.exports = new FileController();