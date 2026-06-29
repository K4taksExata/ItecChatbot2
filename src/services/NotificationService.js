const { getDatabase } = require('./DatabaseService');
const crypto = require('crypto');

/**
 * Criar nova notificação
 */
async function createNotification(notificationData) {
    const db = getDatabase();

    const notification = {
        id: crypto.randomUUID(),
        userId: notificationData.userId,
        title: notificationData.title,
        message: notificationData.message,
        type: notificationData.type || 'Informativo',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        isRead: false,
        sentBy: notificationData.sentBy || 'admin'
    };

    await db.query(`
        INSERT INTO notifications (id, "userId", title, message, type, "createdAt", "updatedAt", "isRead", "sentBy")
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [
        notification.id,
        notification.userId,
        notification.title,
        notification.message,
        notification.type,
        notification.createdAt,
        notification.updatedAt,
        notification.isRead,
        notification.sentBy
    ]);

    return notification;
}

/**
 * Atualizar notificação existente
 */
async function updateNotification(id, updates) {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM notifications WHERE id = $1', [id]);
    const existing = res.rows[0];
    if (!existing) throw new Error('Notificação não encontrada');

    const type = updates.type !== undefined ? updates.type : existing.type;
    const title = updates.title !== undefined ? updates.title : existing.title;
    const message = updates.message !== undefined ? updates.message : existing.message;
    const updatedAt = new Date().toISOString();

    await db.query(`
        UPDATE notifications 
        SET type = $1, title = $2, message = $3, "updatedAt" = $4
        WHERE id = $5
    `, [type, title, message, updatedAt, id]);

    return { ...existing, ...updates, updatedAt };
}

/**
 * Listar todas as notificações (apenas admin)
 */
async function listAllNotifications() {
    const db = getDatabase();
    const res = await db.query(`

        SELECT n.*, u.name as "userName", u."apartmentNumber" as unit
        FROM notifications n
        JOIN users u ON n."userId" = u.id
        ORDER BY n."createdAt" DESC
    `);
    return res.rows;
}

/**
 * Listar notificações de um usuário
 */
async function listNotifications(userId) {
    const db = getDatabase();
    const res = await db.query('SELECT * FROM notifications WHERE "userId" = $1 ORDER BY "createdAt" DESC', [userId]);
    return res.rows;
}

/**
 * Marcar notificação como lida
 */
async function markAsRead(notificationId) {
    const db = getDatabase();
    await db.query('UPDATE notifications SET "isRead" = TRUE, "updatedAt" = $1 WHERE id = $2', [
        new Date().toISOString(),
        notificationId
    ]);
    return true;
}

/**
 * Deletar notificação
 */
async function deleteNotification(notificationId) {
    const db = getDatabase();
    await db.query('DELETE FROM notifications WHERE id = $1', [notificationId]);
    return true;
}

module.exports = {
    createNotification,
    updateNotification,
    listAllNotifications,
    listNotifications,
    markAsRead,
    deleteNotification
};

