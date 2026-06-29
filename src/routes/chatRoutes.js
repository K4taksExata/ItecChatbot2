const express = require('express');
const router = express.Router();
const ChatController = require('../controllers/ChatController');
const { authenticateRequest } = require('../middlewares/authMiddleware');

router.get('/chats', authenticateRequest, ChatController.listChats);
router.post('/chats/capture', authenticateRequest, ChatController.captureChat);
router.post('/chats/release', authenticateRequest, ChatController.releaseChat);
router.post('/chats/finish', authenticateRequest, ChatController.finishChat);
router.post('/chats/transfer', authenticateRequest, ChatController.transferChat);
router.get('/chats/history', authenticateRequest, ChatController.getHistory);
router.post('/chats/send', authenticateRequest, ChatController.sendMessage);
router.post('/chats/react', authenticateRequest, ChatController.reactToMessage);

module.exports = router;
