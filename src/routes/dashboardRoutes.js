const express = require('express');
const router = express.Router();
const DashboardController = require('../controllers/DashboardController');
const { authenticateRequest } = require('../middlewares/authMiddleware');

router.get('/metrics', DashboardController.getStats);
router.post('/record-metrics', DashboardController.recordMetrics);
router.get('/openai-key', DashboardController.getOpenAIKey);
router.get('/settings', authenticateRequest, DashboardController.getSettings);
router.post('/settings', authenticateRequest, DashboardController.saveSettings);
router.get('/business-hours', authenticateRequest, DashboardController.getBusinessHours);
router.post('/business-hours', authenticateRequest, DashboardController.saveBusinessHours);

module.exports = router;
