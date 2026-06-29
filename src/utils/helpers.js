/**
 * Divide um texto em chunks menores
 * @param {string} content - Conteúdo a ser dividido
 * @param {number} firstChunkSize - Tamanho do primeiro chunk (padrão: 100000)
 * @param {number} otherChunkSize - Tamanho dos outros chunks (padrão: 200000)
 * @returns {string[]} Array de chunks
 */
function splitIntoChunks(content, firstChunkSize = 100000, otherChunkSize = 200000) {
    if (!content || content.length === 0) return [];

    const chunks = [];
    const totalLength = content.length;

    // Primeiro chunk (menor)
    if (totalLength > firstChunkSize) {
        let firstChunk = content.substring(0, firstChunkSize);
        const remainingAfterFirst = content.substring(firstChunkSize);

        const breakPoints = [
            firstChunk.lastIndexOf('\n\n'),
            firstChunk.lastIndexOf('.\n'),
            firstChunk.lastIndexOf('.\n\n'),
            firstChunk.lastIndexOf('\n'),
            firstChunk.lastIndexOf('. ')
        ].filter(pos => pos > firstChunkSize * 0.7);

        if (breakPoints.length > 0) {
            const bestBreak = Math.max(...breakPoints);
            firstChunk = content.substring(0, bestBreak + 1);
        }

        chunks.push(firstChunk.trim());

        let remaining = remainingAfterFirst;
        while (remaining.length > 0) {
            if (remaining.length <= otherChunkSize) {
                chunks.push(remaining.trim());
                break;
            }

            let chunk = remaining.substring(0, otherChunkSize);
            const remainingAfterChunk = remaining.substring(otherChunkSize);

            const chunkBreakPoints = [
                chunk.lastIndexOf('\n\n'),
                chunk.lastIndexOf('.\n'),
                chunk.lastIndexOf('.\n\n'),
                chunk.lastIndexOf('\n'),
                chunk.lastIndexOf('. ')
            ].filter(pos => pos > otherChunkSize * 0.7);

            if (chunkBreakPoints.length > 0) {
                const bestBreak = Math.max(...chunkBreakPoints);
                chunk = remaining.substring(0, bestBreak + 1);
                remaining = remaining.substring(bestBreak + 1);
            } else {
                remaining = remainingAfterChunk;
            }

            chunks.push(chunk.trim());
        }
    } else {
        chunks.push(content.trim());
    }

    return chunks.filter(chunk => chunk.length > 0);
}

/**
 * Função para limpar e formatar texto extraído de PDF
 */
function cleanAndFormatPDFText(text) {
    if (!text) return '';

    let cleaned = text
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/\t/g, ' ')
        .replace(/\f/g, '\n\n')
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        .replace(/[\u0000-\u001F\u007F-\u009F]/g, '');

    cleaned = cleaned.replace(/[ \t]+/g, ' ');
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
    cleaned = cleaned.split('\n').map(line => line.trim()).join('\n');
    cleaned = cleaned.replace(/\n{4,}/g, '\n\n\n');

    cleaned = cleaned.replace(/(\n)(\d+[\.\)])\s+/g, '$1$2 ');
    cleaned = cleaned.replace(/(\n)([•\-*])\s+/g, '$1$2 ');

    cleaned = cleaned.replace(/(\n)([A-ZÁÉÍÓÚÇ][^\n]{0,60})(\n)([A-Z])/g, (match, p1, p2, p3, p4) => {
        if (!/[.!?:;]$/.test(p2)) {
            return p1 + p2 + p3 + p3 + p4;
        }
        return match;
    });

    cleaned = cleaned.trim();

    if (cleaned && !cleaned.endsWith('\n')) {
        cleaned += '\n';
    }

    return cleaned;
}

module.exports = {
    splitIntoChunks,
    cleanAndFormatPDFText
};
