const express = require('express');
const router = express.Router();
const NotificationController = require('../controllers/NotificationController');
const { requireAdmin } = require('../middlewares/authMiddleware');

router.get('/', NotificationController.list);
router.get('/all', requireAdmin, NotificationController.listAll);
router.post('/', requireAdmin, NotificationController.create);
router.post('/generate', requireAdmin, NotificationController.generateIA);
router.put('/:id/read', NotificationController.markAsRead);
router.delete('/:id', NotificationController.delete);

module.exports = router;
