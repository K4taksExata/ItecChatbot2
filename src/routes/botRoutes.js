const express = require('express');
const router = express.Router();
const BotController = require('../controllers/BotController');
const { requireBotOwnership, requireAdmin } = require('../middlewares/authMiddleware');

router.get('/', BotController.list);
router.post('/', BotController.create);
router.post('/import', BotController.importBot);
router.get('/:botId', requireBotOwnership, BotController.getById);
router.put('/:botId', requireBotOwnership, BotController.update);
router.delete('/:botId', requireBotOwnership, BotController.delete);
router.post('/:botId/toggle', requireBotOwnership, BotController.toggle);
router.post('/:botId/start', requireBotOwnership, BotController.start);
router.post('/:botId/stop', requireBotOwnership, BotController.stop);
router.post('/:botId/disconnect', requireBotOwnership, BotController.disconnect);
router.post('/:botId/test', requireBotOwnership, BotController.test);
router.get('/:botId/qr', requireBotOwnership, BotController.getQR);

// Rotas para QA
router.get('/:botId/qa', requireBotOwnership, BotController.listQA);
router.post('/:botId/qa', requireBotOwnership, BotController.addQA);
router.put('/:botId/qa/:qaId', requireBotOwnership, BotController.updateQA);
router.delete('/:botId/qa/:qaId', requireBotOwnership, BotController.deleteQA);

module.exports = router;
