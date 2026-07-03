const path = require('path');
const fs = require('fs-extra');
const { execFile } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

/**
 * Converte um arquivo de áudio para o formato ideal do WhatsApp:
 * - Codec: Opus (libopus)
 * - Container: OGG (extensão .ogg)
 * - Sample Rate: 48000 Hz
 * - Mono (1 canal)
 * - Bitrate: 32 kbps (dentro da faixa recomendada de 24 kbps a 64 kbps)
 * 
 * @param {string} inputPath Caminho do arquivo de áudio de entrada
 * @param {string} outputPath Caminho do arquivo de áudio de saída
 * @returns {Promise<string>} O caminho do arquivo convertido
 */
function convertToWhatsAppOgg(inputPath, outputPath) {
    return new Promise((resolve, reject) => {
        // Parâmetros para conversão:
        // -y: Sobrescreve o arquivo de saída se já existir
        // -i: Arquivo de entrada
        // -c:a libopus: Utiliza o encoder Opus (ideal para WhatsApp)
        // -b:a 32k: Define o bitrate para 32 kbps (reduz tamanho e melhora estabilidade)
        // -ar 48000: Define o sample rate de áudio para 48 kHz
        // -ac 1: Converte o canal de áudio para Mono (1 canal)
        const args = [
            '-y',
            '-i', inputPath,
            '-c:a', 'libopus',
            '-b:a', '32k',
            '-ar', '48000',
            '-ac', '1',
            outputPath
        ];

        execFile(ffmpegPath, args, (error) => {
            if (error) {
                console.error('[ERRO CONVERSÃO AUDIO FFMPEG]', error);
                reject(error);
            } else {
                resolve(outputPath);
            }
        });
    });
}

module.exports = {
    convertToWhatsAppOgg
};
