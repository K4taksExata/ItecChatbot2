const express = require('express');
const router = express.Router();
const DashboardController = require('../controllers/DashboardController');
const { authenticateRequest } = require('../middlewares/authMiddleware');

router.get('/metrics', DashboardController.getStats);
router.post('/record-metrics', DashboardController.recordMetrics);
router.get('/openai-key', DashboardController.getOpenAIKey);

module.exports = router;
