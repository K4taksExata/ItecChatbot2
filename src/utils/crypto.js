const crypto = require('crypto');

// A chave deve ter 32 bytes para AES-256-CBC
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'exata-chatbot-default-secret-key-32'; 
const IV_LENGTH = 16; // Para AES, IV é sempre 16 bytes

function encrypt(text) {
    if (!text) return null;
    try {
        // Garantir que a chave tenha 32 bytes (truncar ou preencher)
        const key = Buffer.alloc(32, ENCRYPTION_KEY).slice(0, 32);
        const iv = crypto.randomBytes(IV_LENGTH);
        const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
        let encrypted = cipher.update(text);
        encrypted = Buffer.concat([encrypted, cipher.final()]);
        return iv.toString('hex') + ':' + encrypted.toString('hex');
    } catch (error) {
        console.error('❌ Erro na criptografia:', error);
        return text; // Fallback para o texto original se falhar
    }
}

function decrypt(text) {
    if (!text) return null;
    // Se não tiver o formato de hex:hex (iv:encrypted), provavelmente não está criptografado
    if (!text.includes(':')) return text;

    try {
        const textParts = text.split(':');
        const iv = Buffer.from(textParts.shift(), 'hex');
        const encryptedText = Buffer.from(textParts.join(':'), 'hex');
        const key = Buffer.alloc(32, ENCRYPTION_KEY).slice(0, 32);
        const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
        let decrypted = decipher.update(encryptedText);
        decrypted = Buffer.concat([decrypted, decipher.final()]);
        return decrypted.toString();
    } catch (error) {
        // Se falhar, assume que é texto plano que continha ':' por acaso
        return text;
    }
}

module.exports = { encrypt, decrypt };
