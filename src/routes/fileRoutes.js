const express = require('express');
const router = express.Router();
const FileController = require('../controllers/FileController');
const multer = require('multer');
const { DIRS } = require('../config');

const upload = multer({ dest: DIRS.uploads });

router.post('/upload', upload.single('file'), FileController.upload);
router.get('/stickers', FileController.listStickers);

module.exports = router;
