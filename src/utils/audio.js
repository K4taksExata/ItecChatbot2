const path = require('path');
const fs = require('fs-extra');
const { execFile } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

/**
 * Converte um arquivo de áudio para o formato ideal do WhatsApp:
 * - Codec: Opus (libopus)
 * - Container: OGG (extensão .ogg)
 * - Sample Rate: 24000 Hz (frequência ideal para voz humana sem desperdício de dados)
 * - Mono (1 canal)
 * - Bitrate: 64 kbps (alta qualidade, sem artefatos metálicos)
 * - Otimização: VOIP (otimizado para voz)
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
        // -b:a 64k: Define o bitrate para 64 kbps (alta fidelidade para voz)
        // -ar 24000: Define o sample rate de áudio para 24 kHz (super-wideband, ideal para voz)
        // -ac 1: Converte o canal de áudio para Mono (1 canal)
        // -application voip: Otimiza o codificador Opus especificamente para voz/fala humana
        const args = [
            '-y',
            '-i', inputPath,
            '-c:a', 'libopus',
            '-b:a', '64k',
            '-ar', '24000',
            '-ac', '1',
            '-application', 'voip',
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
