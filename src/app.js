const express = require('express');
const cors = require('cors');
const path = require('path');
const { DIRS } = require('./config');
const { authenticateRequest, rateLimitMiddleware } = require('./middlewares/authMiddleware');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const botRoutes = require('./routes/botRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const fileRoutes = require('./routes/fileRoutes');
const chatRoutes = require('./routes/chatRoutes');
const contactRoutes = require('./routes/contactRoutes');
const quickMessageRoutes = require('./routes/quickMessageRoutes');

const app = express();

app.use((req, res, next) => {
    console.log(`🌐 [Global Log] ${req.method} ${req.url} | Headers: ${JSON.stringify(req.headers['x-user-id'] || 'no-uid')}`);
    next();
});

// Middlewares globais
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rotas da API (Protegidas)
app.use('/api', rateLimitMiddleware(100, 60000));
app.use('/api', authRoutes); // Algumas rotas aqui são públicas/anônimas, gerenciadas internamente por authRoutes/authMiddleware
app.use('/api/users', authenticateRequest, userRoutes);
app.use('/api/bots', authenticateRequest, botRoutes);
app.use('/api/notifications', authenticateRequest, notificationRoutes);
app.use('/api', authenticateRequest, dashboardRoutes);
app.use('/api', authenticateRequest, fileRoutes);
app.use('/api', authenticateRequest, chatRoutes);
app.use('/api', authenticateRequest, contactRoutes);
app.use('/api', authenticateRequest, quickMessageRoutes);

// Rotas principais de visualização (DEVE vir antes do static se quisermos redirecionar o /)
app.get('/', (req, res) => res.redirect('/login'));
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'login.html')));
app.get('/dashboard', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
app.get('/configuracao', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'configuracao.html')));
app.get('/expediente', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'expediente.html')));
app.get('/atendimento', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'atendimento.html')));
app.get('/contatos', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'contatos.html')));
app.get('/mensagens_rapidas', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'mensagens_rapidas.html')));
app.get('/usuarios', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'usuarios.html')));
app.get('/kanban', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'kanban.html')));
app.get('/ajuda', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'ajuda.html')));

// Redirecionamento de rotas legadas com .html para a URL limpa correspondente
app.get('/index.html', (req, res) => {
    const query = req.url.includes('?') ? req.url.substring(req.url.indexOf('?')) : '';
    res.redirect(`/dashboard${query}`);
});
app.get('/:page.html', (req, res) => {
    const query = req.url.includes('?') ? req.url.substring(req.url.indexOf('?')) : '';
    res.redirect(`/${req.params.page}${query}`);
});

// Servir arquivos estáticos (Frontend legado)
app.use(express.static(path.join(__dirname, '..', 'public'), { index: false }));

// Servir arquivos de uploads (mídias recebidas e enviadas)
app.use('/uploads', express.static(DIRS.uploads));

// Middleware de Erro Global
app.use((err, req, res, next) => {
    console.error('❌ Erro da Aplicação:', err);
    res.status(err.status || 500).json({
        error: 'Erro interno no servidor',
        message: err.message
    });
});

module.exports = app;
