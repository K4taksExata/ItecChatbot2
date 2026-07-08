require('dotenv').config();
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs-extra');
const { PORT, HOST, DIRS } = require('./config');
const app = require('./app');
const BotManagerService = require('./services/BotManagerService');
const { initDatabase } = require('./services/DatabaseService');

async function bootstrap() {
    // Force Nodemon Update: 2026-03-31 12:07
    console.log('🚀 Iniciando sistema Exata Chatbot...');

    try {
        // 1. Garantir diretórios
        for (const dir of Object.values(DIRS)) {
            await fs.ensureDir(dir);
        }
        console.log('✅ Diretórios ok');

        // 2. Inicializar Database
        await initDatabase();
        console.log('✅ Banco de dados ok');

        // 3. Setup Servidor & Socket.IO
        const server = http.createServer(app);
        const io = new Server(server, {
            cors: { origin: "*", methods: ["GET", "POST"] },
            pingTimeout: 120000,
            pingInterval: 30000,
            transports: ['polling', 'websocket'],
            maxHttpBufferSize: 1e8
        });

        // 4. Injetar Socket.IO no BotManager
        BotManagerService.setIo(io);
        console.log('✅ Socket.IO configurado');

        // Configurar sinalização de chamadas WebRTC
        io.on('connection', (socket) => {
            console.log(`🔌 Cliente Socket.IO conectado: ${socket.id}`);

            socket.on('join-call-room', (roomId) => {
                socket.join(roomId);
                console.log(`📞 Socket ${socket.id} entrou na sala de chamada: ${roomId}`);
                socket.to(roomId).emit('peer-joined', { socketId: socket.id });
            });

            socket.on('call-signal', ({ roomId, signal }) => {
                socket.to(roomId).emit('call-signal', { signal, senderId: socket.id });
            });

            socket.on('end-call', (roomId) => {
                socket.to(roomId).emit('end-call');
                console.log(`📞 Chamada finalizada na sala: ${roomId}`);
            });

            socket.on('disconnect', () => {
                console.log(`🔌 Cliente Socket.IO desconectado: ${socket.id}`);
            });
        });

        // 5. Iniciar bots ativos em background (sem travar a subida do servidor)
        BotManagerService.startAllBots().catch(err => {
            console.error('❌ Erro na inicialização em background dos bots:', err);
        });
        console.log('✅ Inicialização dos bots disparada em background');

        // 6. Iniciar Listen
        server.listen(PORT, HOST, () => {
            console.log(`🚀 Servidor rodando em http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
        });

        // Global Handlers
        process.on('SIGINT', () => {
            console.log('🛑 Finalizando servidor (SIGINT)');
            process.exit(0);
        });

    } catch (error) {
        console.error('❌ Falha crítica no bootstrap:', error);
        process.exit(1);
    }
}

bootstrap();
// Restarting system... 