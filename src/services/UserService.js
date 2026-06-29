const { getDatabase } = require('./DatabaseService');
const { encrypt, decrypt } = require('../utils/crypto');

/**
 * Criar novo usuário
 */
async function createUser(userData) {
    const db = getDatabase();

    const existingRes = await db.query('SELECT id FROM users WHERE email = $1', [userData.email]);
    if (existingRes.rows.length > 0) {
        throw new Error('Email já está em uso');
    }

    const newUser = {
        id: `user_${Date.now()}`,
        name: userData.name,
        email: userData.email,
        password: userData.password,
        role: userData.role || 'user',
        apartmentNumber: userData.apartmentNumber || null,
        phoneNumber: userData.phoneNumber || null,
        createdAt: new Date().toISOString(),
        isActive: true
    };

    await db.query(`
        INSERT INTO users (id, name, email, password, role, "apartmentNumber", "phoneNumber", "createdAt", "isActive")
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [
        newUser.id,
        newUser.name,
        newUser.email,
        encrypt(newUser.password),
        newUser.role,
        newUser.apartmentNumber,
        newUser.phoneNumber,
        newUser.createdAt,
        newUser.isActive
    ]);

    return newUser;
}

/**
 * Encontrar usuário por email
 */
async function findUserByEmail(email) {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM users WHERE email = $1', [email]);
    let user = res.rows[0];

    if (!user) {
        const allRes = await db.query('SELECT * FROM users');
        const normalizedEmail = (email || '').toLowerCase().trim();
        user = allRes.rows.find(u => (u.email || '').toLowerCase().trim() === normalizedEmail);
    }

    if (!user) return null;

    return {
        ...user,
        isActive: !!user.isActive
    };
}

/**
 * Encontrar usuário por ID
 */
async function findUserById(userId) {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
    const user = res.rows[0];

    if (!user) return null;

    return {
        ...user,
        isActive: !!user.isActive
    };
}

/**
 * Atualizar usuário
 */
async function updateUser(userId, updates) {
    const db = getDatabase();

    const existingRes = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
    const existing = existingRes.rows[0];
    if (!existing) {
        throw new Error('Usuário não encontrado');
    }

    const fields = [];
    const values = [];
    let count = 1;

    if (updates.name !== undefined) {
        fields.push(`name = $${count++}`);
        values.push(updates.name);
    }
    if (updates.email !== undefined) {
        const emailExistsRes = await db.query('SELECT id FROM users WHERE email = $1 AND id != $2', [updates.email, userId]);
        if (emailExistsRes.rows.length > 0) {
            throw new Error('Email já está em uso');
        }
        fields.push(`email = $${count++}`);
        values.push(updates.email);
    }
    if (updates.password !== undefined) {
        fields.push(`password = $${count++}`);
        values.push(encrypt(updates.password));
    }
    if (updates.role !== undefined) {
        fields.push(`role = $${count++}`);
        values.push(updates.role);
    }
    if (updates.apartmentNumber !== undefined) {
        fields.push(`"apartmentNumber" = $${count++}`);
        values.push(updates.apartmentNumber);
    }
    if (updates.phoneNumber !== undefined) {
        fields.push(`"phoneNumber" = $${count++}`);
        values.push(updates.phoneNumber);
    }
    if (updates.isActive !== undefined) {
        fields.push(`"isActive" = $${count++}`);
        values.push(!!updates.isActive);
    }

    if (fields.length === 0) {
        return existing;
    }

    values.push(userId);
    const sql = `UPDATE users SET ${fields.join(', ')} WHERE id = $${count}`;
    await db.query(sql, values);

    return await findUserById(userId);
}

/**
 * Listar todos os usuários
 */
async function listUsers() {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM users ORDER BY "createdAt" DESC');
    const users = res.rows;

    return users.map(user => ({
        ...user,
        isActive: !!user.isActive
    }));
}

/**
 * Verificar credenciais (login)
 */
async function authenticateUser(email, password) {
    const normalizedEmail = (email || '').toLowerCase().trim();
    const normalizedPassword = (password || '').trim();

    if (!normalizedEmail || !normalizedPassword) {
        return null;
    }

    let user = await findUserByEmail(normalizedEmail);

    if (!user) {
        const db = getDatabase();
        const allRes = await db.query('SELECT * FROM users');
        user = allRes.rows.find(u => u.email.toLowerCase().trim() === normalizedEmail);

        if (user) {
            user = { ...user, isActive: !!user.isActive };
        }
    }

    if (!user) return null;

    const storedPasswordCandidate = (user.password || '').trim();
    const decryptedPassword = decrypt(storedPasswordCandidate);

    if (decryptedPassword !== normalizedPassword && storedPasswordCandidate !== normalizedPassword) {
        return null;
    }

    if (!user.isActive) return null;

    const { password: _, ...userWithoutPassword } = user;
    return userWithoutPassword;
}

/**
 * Deletar usuário
 */
async function deleteUser(userId) {
    const db = getDatabase();

    const res = await db.query('SELECT * FROM users WHERE id = $1', [userId]);
    const user = res.rows[0];
    if (!user) {
        throw new Error('Usuário não encontrado');
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        await client.query('DELETE FROM notifications WHERE "userId" = $1', [userId]);
        await client.query('UPDATE bots SET "adminId" = NULL WHERE "adminId" = $1', [userId]);
        await client.query('DELETE FROM bots WHERE "userId" = $1', [userId]);
        await client.query('DELETE FROM users WHERE id = $1', [userId]);
        await client.query('COMMIT');
        return true;
    } catch (e) {
        await client.query('ROLLBACK');
        console.error('Erro ao deletar usuário em cascata:', e);
        throw e;
    } finally {
        client.release();
    }
}

module.exports = {
    createUser,
    findUserByEmail,
    findUserById,
    updateUser,
    listUsers,
    authenticateUser,
    deleteUser
};

