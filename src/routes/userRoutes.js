const express = require('express');
const router = express.Router();
const UserService = require('../services/UserService');

// Listar todos os usuários
router.get('/', async (req, res) => {
    try {
        const users = await UserService.listUsers();
        // Remover senhas por segurança antes de enviar
        const safeUsers = users.map(user => {
            const { password, ...userWithoutPassword } = user;
            return userWithoutPassword;
        });
        res.json(safeUsers);
    } catch (err) {
        console.error('Erro ao listar usuários:', err);
        res.status(500).json({ error: 'Erro ao listar usuários' });
    }
});

// Obter usuário por ID
router.get('/:userId', async (req, res) => {
    try {
        const user = await UserService.findUserById(req.params.userId);
        if (!user) {
            return res.status(404).json({ error: 'Usuário não encontrado' });
        }
        const { password, ...userWithoutPassword } = user;
        res.json(userWithoutPassword);
    } catch (err) {
        console.error(`Erro ao obter usuário ${req.params.userId}:`, err);
        res.status(500).json({ error: 'Erro ao obter usuário' });
    }
});

// Criar novo usuário
router.post('/', async (req, res) => {
    try {
        const { name, email, password, role, apartmentNumber, phoneNumber, isActive } = req.body;
        if (!name || !email || !password) {
            return res.status(400).json({ error: 'Nome, email e senha são obrigatórios' });
        }

        const newUser = await UserService.createUser({
            name,
            email,
            password,
            role: role || 'user',
            apartmentNumber,
            phoneNumber,
            isActive: isActive !== undefined ? isActive : true
        });

        const { password: _, ...userWithoutPassword } = newUser;
        res.status(201).json(userWithoutPassword);
    } catch (err) {
        console.error('Erro ao criar usuário:', err);
        res.status(500).json({ error: err.message || 'Erro ao criar usuário' });
    }
});

// Atualizar usuário
router.put('/:userId', async (req, res) => {
    try {
        const { name, email, password, role, apartmentNumber, phoneNumber, isActive } = req.body;
        const updates = {};

        if (name !== undefined) updates.name = name;
        if (email !== undefined) updates.email = email;
        if (password !== undefined && password.trim() !== '') updates.password = password;
        if (role !== undefined) updates.role = role;
        if (apartmentNumber !== undefined) updates.apartmentNumber = apartmentNumber;
        if (phoneNumber !== undefined) updates.phoneNumber = phoneNumber;
        if (isActive !== undefined) updates.isActive = isActive;

        const updatedUser = await UserService.updateUser(req.params.userId, updates);
        const { password: _, ...userWithoutPassword } = updatedUser;
        res.json(userWithoutPassword);
    } catch (err) {
        console.error(`Erro ao atualizar usuário ${req.params.userId}:`, err);
        res.status(500).json({ error: err.message || 'Erro ao atualizar usuário' });
    }
});

// Deletar usuário
router.delete('/:userId', async (req, res) => {
    try {
        await UserService.deleteUser(req.params.userId);
        res.json({ success: true, message: 'Usuário excluído com sucesso' });
    } catch (err) {
        console.error(`Erro ao excluir usuário ${req.params.userId}:`, err);
        res.status(500).json({ error: err.message || 'Erro ao excluir usuário' });
    }
});

module.exports = router;
