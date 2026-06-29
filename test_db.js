/**
 * ⚠️ SCRIPT UTILITÁRIO AVULSO (Debugging)
 * Este script é usado exclusivamente para depuração manual da conexão com o PostgreSQL.
 * Não é utilizado no processo de execução em produção do chatbot.
 */
const { Client } = require('pg');
require('dotenv').config();

async function test() {
    console.log('Testando conexão com PostgreSQL com as variáveis:');
    console.log('DB_USER:', process.env.DB_USER);
    console.log('DB_HOST:', process.env.DB_HOST);
    console.log('DB_NAME:', process.env.DB_NAME);
    console.log('DB_PORT:', process.env.DB_PORT);
    
    const client = new Client({
        user: process.env.DB_USER,
        host: process.env.DB_HOST,
        database: process.env.DB_NAME,
        password: process.env.DB_PASSWORD,
        port: process.env.DB_PORT ? parseInt(process.env.DB_PORT) : 5432,
    });

    try {
        await client.connect();
        console.log('✅ Conexão estabelecida com sucesso!');
        await client.end();
    } catch (err) {
        console.error('❌ Erro na conexão:');
        console.error(err);
    }
}

test();
