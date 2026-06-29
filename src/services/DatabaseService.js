const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool(process.env.DATABASE_URL ? {
    connectionString: process.env.DATABASE_URL
} : {
    user: process.env.DB_USER || 'admexata',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_NAME || 'chatbots',
    password: process.env.DB_PASSWORD || 'admex123',
    port: process.env.DB_PORT || 5434,
});

let isInitialized = false;

async function initDatabase() {
    try {
        if (isInitialized) return pool;

        const client = await pool.connect();
        console.log('✅ Conexão com PostgreSQL estabelecida com sucesso!');
        client.release();

        const MigrationService = require('./MigrationService');
        const migrationService = new MigrationService(pool);
        await migrationService.run();

        isInitialized = true;
        console.log('✅ Banco de dados PostgreSQL inicializado e migrado.');
        return pool;
    } catch (error) {
        console.error('❌ Erro ao inicializar banco de dados PostgreSQL:', error);
        throw error;
    }
}

function getDatabase() {
    return pool;
}

// Wrapper para facilitar a transição de tipos de retorno (SQLlite era .get(), .all(), .run())
async function query(text, params) {
    return pool.query(text, params);
}

async function getSetting(key, defaultValue = null) {
    try {
        const res = await pool.query('SELECT value FROM settings WHERE key = $1', [key]);
        return res.rows.length > 0 ? res.rows[0].value : defaultValue;
    } catch (error) {
        return defaultValue;
    }
}

async function setSetting(key, value) {
    try {
        await pool.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2', [key, value]);
        return true;
    } catch (error) {
        return false;
    }
}

module.exports = {
    initDatabase,
    getDatabase,
    query,
    getSetting,
    setSetting,
    pool
};

