// Configuração do Socket.IO com reconexão automática e timeouts aumentados
const socket = typeof io !== 'undefined' ? io({
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    reconnectionAttempts: Infinity,
    timeout: 60000, // 60 segundos para timeout de conexão
    transports: ['polling', 'websocket'], // Permitir polling e websocket
    upgrade: true,
    rememberUpgrade: true
}) : null;

// Estado da aplicação
let currentBotId = null;
let bots = [];
let lastQRCode = null; // Armazenar último QR code exibido para evitar atualizações duplicadas

// Helper para montar headers de autenticação das requisições API
function buildAuthHeaders(extraHeaders = {}) {
    const authToken = localStorage.getItem('authToken');
    const userId = localStorage.getItem('userId') || localStorage.getItem('adminId');

    const headers = {
        'Content-Type': 'application/json',
        ...extraHeaders
    };

    // Enviar token se existir (mantém compatibilidade com authenticatedFetch das páginas HTML)
    if (authToken && !headers['Authorization']) {
        headers['Authorization'] = `Bearer ${authToken}`;
    }

    // Garantir que o backend receba o usuário logado
    if (userId && !headers['x-user-id']) {
        headers['x-user-id'] = userId;
    }

    return headers;
}

// Inicialização
document.addEventListener('DOMContentLoaded', function () {
    // Verificar se está logado
    const isLoggedIn = localStorage.getItem('isLoggedIn');
    console.log('Verificando login:', isLoggedIn);

    if (isLoggedIn !== 'true') {
        console.log('Não está logado, redirecionando para login');
        window.location.href = '/login';
        return;
    }



    console.log('Usuário logado, carregando painel...');

    // Carregar tema salvo
    loadTheme();

    // Checar se deve abrir uma seção específica via URL
    const urlParams = new URLSearchParams(window.location.search);
    const section = urlParams.get('section');
    if (section) {
        // Aguarda UI renderizar pra dar tempo da DOM carregar e trocar a aba
        setTimeout(() => showSection(section), 100);
    }
    // Carregar informações do usuário
    loadUserInfo();

    loadBots();
    loadOpenAIKey();
    setupEventListeners();
    setupSocketListeners();

    // Carregar usuários quando o modal de criar bot for aberto
    const createBotModal = document.getElementById('createBotModal');
    if (createBotModal) {
        createBotModal.addEventListener('show.bs.modal', function () {
            loadUsersForBot();
        });
    }

    // Limpar formulário quando o modal de editar QA for fechado
    const editQAModal = document.getElementById('editQAModal');
    if (editQAModal) {
        editQAModal.addEventListener('hidden.bs.modal', function () {
            document.getElementById('editQAQuestion').value = '';
            document.getElementById('editQAAnswer').value = '';
            currentEditQAId = null;
        });
    }
});

// Carregar API key da OpenAI
async function loadOpenAIKey() {
    try {
        const response = await fetch('/api/openai-key', {
            headers: buildAuthHeaders()
        });
        if (response.ok) {
            const data = await response.json();
            if (data.apiKey) {
                const openaiKeyElement = document.getElementById('openaiApiKey');
                if (openaiKeyElement) {
                    openaiKeyElement.value = data.apiKey;
                }
            }
        }
    } catch (error) {
        console.error('Erro ao carregar API key:', error);
    }
}

// Carregar lista de bots
async function loadBots() {
    try {
        const userId = localStorage.getItem('userId') || localStorage.getItem('adminId');
        const url = userId ? `/api/bots?userId=${userId}` : '/api/bots';

        const response = await fetch(url, {
            headers: buildAuthHeaders()
        });
        bots = await response.json();
        filteredBots = [...bots]; // Inicializar filtros
        updateDashboard();
        renderBotsList();
    } catch (error) {
        console.error('Erro ao carregar bots:', error);
        showAlert('Erro ao carregar bots', 'danger');
    }
}

// Atualizar dashboard
function updateDashboard() {
    const totalBots = bots.length;
    const activeBots = bots.filter(bot => bot.status === 'running').length;
    const stoppedBots = bots.filter(bot => bot.status === 'stopped').length;
    const aiActive = bots.filter(bot => bot.openaiApiKey && bot.openaiApiKey !== 'sua_api_key_aqui').length;

    const totalBotsElement = document.getElementById('totalBots');
    const activeBotsElement = document.getElementById('activeBots');
    const stoppedBotsElement = document.getElementById('stoppedBots');
    const aiActiveElement = document.getElementById('aiActive');

    if (totalBotsElement) totalBotsElement.textContent = totalBots;
    if (activeBotsElement) activeBotsElement.textContent = activeBots;
    if (stoppedBotsElement) stoppedBotsElement.textContent = stoppedBots;
    if (aiActiveElement) aiActiveElement.textContent = aiActive;
}

// Renderizar lista de bots
function renderBotsList() {
    const container = document.getElementById('botsList');

    if (bots.length === 0) {
        container.innerHTML = `
            <div class="col-12">
                <div class="empty-state">
                    <i class="fas fa-robot"></i>
                    <h5>Nenhum bot criado ainda</h5>
                    <p>Clique em "Novo Bot" para criar seu primeiro chatbot</p>
                </div>
            </div>
        `;
        return;
    }

    container.innerHTML = bots.map(bot => `
        <div class="col-md-4 mb-3">
            <div class="card bot-card">
                <div class="card-body">
                    <div class="d-flex justify-content-between align-items-start mb-2">
                        <h6 class="card-title">${bot.name}</h6>
                        <span class="badge ${bot.status === 'running' ? 'bg-success' : 'bg-danger'}">
                            ${bot.status === 'running' ? 'Ativo' : 'Parado'}
                        </span>
                    </div>
                    <p class="card-text text-muted small">
                        <i class="fas fa-brain"></i> ${bot.model || 'gpt-3.5-turbo'}<br>
                        <i class="fas fa-key"></i> ${bot.openaiApiKey && bot.openaiApiKey !== 'sua_api_key_aqui' ? 'IA Configurada' : 'IA Não Configurada'}<br>
                        ${bot.botNumber ? `<i class="fas fa-phone"></i> ${bot.botNumber}<br>` : '<i class="fas fa-phone"></i> Não conectado<br>'}
                        <i class="fas fa-clock"></i> ${bot.lastActivity ? new Date(bot.lastActivity).toLocaleString() : 'Nunca'}
                        ${bot.createdBy ? `<br><i class="fas fa-user"></i> Criado por: ${bot.createdBy.name}` : ''}
                    </p>
                    <div class="d-flex gap-2">
                        <button class="btn btn-primary btn-sm" onclick="manageBot('${bot.id}')">
                            <i class="fas fa-cog"></i> Gerenciar
                        </button>
                        <button class="btn btn-outline-info btn-sm" onclick="exportBot('${bot.id}')" title="Exportar Configurações (JSON)">
                            <i class="fas fa-download"></i>
                        </button>
                        ${bot.status === 'running' ?
            `<button class="btn btn-danger btn-sm" onclick="stopBot('${bot.id}')">
                                <i class="fas fa-stop"></i> Parar
                            </button>` :
            `<button class="btn btn-success btn-sm" onclick="startBot('${bot.id}')">
                                <i class="fas fa-play"></i> Iniciar
                            </button>`
        }
                    </div>
                </div>
            </div>
        </div>
    `).join('');
}

// Carregar usuários para o select
async function loadUsersForBot() {
    try {
        const response = await fetch('/api/users', {
            headers: buildAuthHeaders()
        });
        if (response.ok) {
            const users = await response.json();
            const select = document.getElementById('botUserId');

            // Limpar opções atuais
            select.innerHTML = '<option value="">Selecione um usuário</option>';

            // Filtrar apenas usuários comuns (não admins)
            const commonUsers = users.filter(u => u.role === 'user' && u.isActive);

            if (commonUsers.length === 0) {
                select.innerHTML = '<option value="">Nenhum usuário disponível</option>';
                return;
            }

            // Adicionar opções
            commonUsers.forEach(user => {
                const option = document.createElement('option');
                option.value = user.id;
                option.textContent = `${user.name} (${user.email})`;
                select.appendChild(option);
            });
        } else {
            console.error('Erro ao carregar usuários:', response.status);
            document.getElementById('botUserId').innerHTML = '<option value="">Erro ao carregar usuários</option>';
        }
    } catch (error) {
        console.error('Erro ao carregar usuários:', error);
        document.getElementById('botUserId').innerHTML = '<option value="">Erro ao carregar usuários</option>';
    }
}

// Carregar usuários para o select de atualização
async function loadUsersForUpdateBot(currentUserId = null) {
    try {
        const response = await fetch('/api/users', {
            headers: buildAuthHeaders()
        });
        if (response.ok) {
            const users = await response.json();
            const select = document.getElementById('updateBotUserId');

            // Limpar opções atuais
            select.innerHTML = '<option value="">Nenhum usuário (sem vínculo)</option>';

            // Filtrar apenas usuários comuns (não admins)
            const commonUsers = users.filter(u => u.role === 'user' && u.isActive);

            if (commonUsers.length === 0) {
                select.innerHTML = '<option value="">Nenhum usuário disponível</option>';
                return;
            }

            // Adicionar opções
            commonUsers.forEach(user => {
                const option = document.createElement('option');
                option.value = user.id;
                option.textContent = `${user.name} (${user.email})`;
                if (currentUserId && user.id === currentUserId) {
                    option.selected = true;
                }
                select.appendChild(option);
            });
        } else {
            console.error('Erro ao carregar usuários:', response.status);
            document.getElementById('updateBotUserId').innerHTML = '<option value="">Erro ao carregar usuários</option>';
        }
    } catch (error) {
        console.error('Erro ao carregar usuários:', error);
        document.getElementById('updateBotUserId').innerHTML = '<option value="">Erro ao carregar usuários</option>';
    }
}

// Criar novo bot
async function createBot() {
    // Obter userId selecionado do formulário
    const selectedUserId = document.getElementById('botUserId').value;

    if (!selectedUserId) {
        // Pode seguir sendo nulo sem problema
    }

    // Obter adminId do localStorage
    const adminId = localStorage.getItem('userId') || localStorage.getItem('adminId');

    // SEMPRE enviar string vazia para o backend usar a chave do .env
    // Isso garante que sempre use a chave correta do ambiente
    const formData = {
        name: document.getElementById('botName').value,
        openaiApiKey: '', // SEMPRE vazio - backend usa a chave do .env
        model: document.getElementById('model').value,
        maxTokens: parseInt(document.getElementById('maxTokens').value),
        temperature: parseFloat(document.getElementById('temperature').value),
        systemPrompt: document.getElementById('systemPrompt').value,
        userId: selectedUserId // Usar o userId selecionado pelo admin
    };

    try {
        const response = await fetch('/api/bots', {
            method: 'POST',
            headers: buildAuthHeaders({
                'x-user-id': adminId || ''
            }),
            body: JSON.stringify(formData)
        });

        if (response.ok) {
            const newBot = await response.json();
            bots.push(newBot);
            updateDashboard();
            renderBotsList();

            // Fechar modal e limpar formulário
            bootstrap.Modal.getInstance(document.getElementById('createBotModal')).hide();
            document.getElementById('createBotForm').reset();

            // Recarregar lista de usuários para próxima criação
            loadUsersForBot();

            showAlert('Bot criado com sucesso!', 'success');
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao criar bot:', error);
        showAlert('Erro ao criar bot', 'danger');
    }
}

// Variável global temporária para os dados do bot que está sendo importado
let temporaryImportData = null;

// Importar bot de arquivo JSON
async function importBot(input) {
    if (!input.files || !input.files[0]) return;

    const file = input.files[0];
    const reader = new FileReader();

    reader.onload = async function (e) {
        try {
            const botData = JSON.parse(e.target.result);
            temporaryImportData = botData;

            const importModalEl = document.getElementById('importBotModal');
            const importNameInput = document.getElementById('importBotName');
            const importPreview = document.getElementById('importBotPreview');

            // Pré-preencher nome (se existir no JSON)
            importNameInput.value = botData.name || '';

            // Mostrar preview básico do JSON para conferência
            const previewText = {
                model: botData.model || 'N/A',
                prompt: botData.systemPrompt ? botData.systemPrompt.substring(0, 100) + '...' : 'Vazio',
                qa_count: botData.qa ? botData.qa.length : 0,
                files_count: botData.uploadedFiles ? botData.uploadedFiles.length : 0
            };
            importPreview.innerHTML = `<pre>${JSON.stringify(previewText, null, 2)}</pre>`;

            // Abrir modal de confirmação
            const importModal = bootstrap.Modal.getOrCreateInstance(importModalEl);
            importModal.show();

        } catch (error) {
            console.error('Erro ao processar arquivo:', error);
            showAlert('Formato de arquivo JSON inválido', 'danger');
        } finally {
            // Limpar o input para permitir selecionar o mesmo arquivo novamente
            input.value = '';
        }
    };

    reader.readAsText(file);
}

// Lógica do botão Salvar do modal de Importação
document.addEventListener('DOMContentLoaded', () => {
    const confirmBtn = document.getElementById('confirmImportBtn');
    if (confirmBtn) {
        confirmBtn.onclick = async () => {
            if (!temporaryImportData) return;

            const newName = document.getElementById('importBotName').value.trim();
            if (!newName) {
                showAlert('Por favor, informe um nome para o bot.', 'warning');
                return;
            }

            // Sobrescrever nome no objeto
            temporaryImportData.name = newName;

            // Desabilitar o botão durante processamento
            confirmBtn.disabled = true;
            confirmBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Salvando...';

            try {
                // Mostrar indicador no dashboard também
                showAlert('Importando bot...', 'info');

                const response = await fetch('/api/bots/import', {
                    method: 'POST',
                    headers: buildAuthHeaders(),
                    body: JSON.stringify(temporaryImportData)
                });

                if (response.ok) {
                    const newBot = await response.json();
                    showAlert(`Bot "${newBot.name}" importado com sucesso!`, 'success');

                    // Fechar modal
                    const importModal = bootstrap.Modal.getInstance(document.getElementById('importBotModal'));
                    if (importModal) importModal.hide();

                    loadBots(); // Recarregar lista
                } else {
                    const error = await response.json();
                    showAlert(error.error || 'Erro ao importar bot', 'danger');
                }
            } catch (error) {
                console.error('Erro na requisição:', error);
                showAlert('Erro ao conectar ao servidor', 'danger');
            } finally {
                confirmBtn.disabled = false;
                confirmBtn.innerHTML = '<i class="fas fa-save"></i> Salvar Bot';
                temporaryImportData = null; // Limpar dados temporários
            }
        };
    }
});

// Exportar bot para arquivo JSON
async function exportBot(botId) {
    try {
        const response = await fetch(`/api/bots/${botId}`, {
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            const bot = await response.json();

            // Limpar campos sensíveis e de estado antes de exportar
            const exportData = { ...bot };
            delete exportData.id;
            delete exportData.status;
            delete exportData.lastActivity;
            delete exportData.botNumber;
            delete exportData.openaiAssistantId;
            delete exportData.openaiVectorStoreId;

            // Se for exportação para "outras pessoas", talvez devesse omitir a API Key também
            // Mas por enquanto vamos deixar como um backup fiel

            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(exportData, null, 2));
            const downloadAnchorNode = document.createElement('a');
            downloadAnchorNode.setAttribute("href", dataStr);
            downloadAnchorNode.setAttribute("download", `bot_${bot.name.replace(/\s+/g, '_')}.json`);
            document.body.appendChild(downloadAnchorNode);
            downloadAnchorNode.click();
            downloadAnchorNode.remove();

            showAlert('Configuração do bot exportada com sucesso!', 'success');
        } else {
            showAlert('Erro ao obter dados do bot para exportação', 'danger');
        }
    } catch (error) {
        console.error('Erro ao exportar bot:', error);
        showAlert('Erro ao exportar bot', 'danger');
    }
}
async function manageBot(botId) {
    // Limpar QR code anterior se estiver mudando de bot
    if (currentBotId && currentBotId !== botId) {
        const qrImage = document.getElementById('qrCodeImage');
        const qrLoading = document.getElementById('qrCodeLoading');
        if (qrImage) {
            qrImage.src = '';
            qrImage.style.display = 'none';
            qrImage.removeAttribute('src');
        }
        if (qrLoading) {
            qrLoading.style.display = 'block';
        }

        // Limpar contatos WhatsApp ao mudar de bot
        whatsappContacts.clear();
        currentContactId = null;
        updateContactsList();
        const messagesBody = document.getElementById('messagesBody');
        if (messagesBody) {
            messagesBody.innerHTML = `
                <div class="whatsapp-empty-state">
                    <i class="fas fa-comments fa-3x text-muted mb-3"></i>
                    <p class="text-muted">Selecione uma conversa para ver as mensagens</p>
                </div>
            `;
        }
        const messagesHeader = document.getElementById('messagesHeader');
        if (messagesHeader) messagesHeader.style.display = 'none';
    }

    currentBotId = botId;
    const bot = bots.find(b => b.id === botId);

    if (!bot) {
        showAlert('Bot não encontrado', 'danger');
        return;
    }

    // Preencher informações do modal
    const manageBotName = document.getElementById('manageBotName');
    const manageBotStatus = document.getElementById('manageBotStatus');
    const manageBotModel = document.getElementById('manageBotModel');
    const manageBotAI = document.getElementById('manageBotAI');

    if (manageBotName) manageBotName.textContent = bot.name;
    if (manageBotStatus) {
        manageBotStatus.textContent = bot.status === 'running' ? 'Ativo' : 'Parado';
        manageBotStatus.className = `badge ${bot.status === 'running' ? 'bg-success' : 'bg-danger'}`;
    }
    if (manageBotModel) manageBotModel.textContent = bot.model || 'gpt-3.5-turbo';
    if (manageBotAI) manageBotAI.textContent = bot.openaiApiKey && bot.openaiApiKey !== 'sua_api_key_aqui' ? 'Configurada' : 'Não Configurada';

    // Preencher formulário de edição
    const updateBotName = document.getElementById('updateBotName');
    const updateOpenaiApiKey = document.getElementById('updateOpenaiApiKey');
    const updateModel = document.getElementById('updateModel');
    const updateMaxTokens = document.getElementById('updateMaxTokens');
    const updateTemperature = document.getElementById('updateTemperature');
    const updateSystemPrompt = document.getElementById('updateSystemPrompt');
    const updateIgnoreGroups = document.getElementById('updateIgnoreGroups');
    const updateBotUserId = document.getElementById('updateBotUserId');

    if (updateBotName) updateBotName.value = bot.name;
    if (updateOpenaiApiKey) updateOpenaiApiKey.value = bot.openaiApiKey || '';
    if (updateModel) updateModel.value = bot.model || 'gpt-3.5-turbo';
    if (updateMaxTokens) updateMaxTokens.value = bot.maxTokens || 500;
    if (updateTemperature) updateTemperature.value = bot.temperature || 0.7;
    if (updateSystemPrompt) updateSystemPrompt.value = bot.systemPrompt || '';

    // Se ignoreGroups for 0 ou undefined/null, tratar como 1 (habilitado por padrão)
    // Só desmarca se explicitamente for 0
    if (updateIgnoreGroups) {
        const ignoreGroupsValue = bot.ignoreGroups !== undefined && bot.ignoreGroups !== null ? bot.ignoreGroups : 1;
        updateIgnoreGroups.checked = ignoreGroupsValue === 1 || ignoreGroupsValue === true;
    }

    // Carregar usuários e selecionar o atual (se o elemento existir)
    if (updateBotUserId) {
        loadUsersForUpdateBot(bot.userId);
    }

    // Carregar do backend as informações atuais (QA, Arquivos)
    loadQA();

    // Carregar notificações e usuários para o painel de notificações
    loadUsersForNotif();
    loadAllNotifications();

    // Carregar API key se não estiver preenchida
    if (!bot.openaiApiKey || bot.openaiApiKey === 'sua_api_key_aqui') {
        loadOpenAIKey().then(() => {
            const openaiApiKeyInput = document.getElementById('openaiApiKey');
            const updateOpenaiApiKeyInput = document.getElementById('updateOpenaiApiKey');
            if (openaiApiKeyInput && updateOpenaiApiKeyInput) {
                updateOpenaiApiKeyInput.value = openaiApiKeyInput.value;
            }
        });
    }

    // Atualizar botões
    const startBtn = document.getElementById('startBotBtn');
    const stopBtn = document.getElementById('stopBotBtn');

    if (bot.status === 'running') {
        startBtn.style.display = 'none';
        stopBtn.style.display = 'inline-block';
    } else {
        startBtn.style.display = 'inline-block';
        stopBtn.style.display = 'none';
    }

    // Carregar arquivos
    loadUploadedFiles(bot.uploadedFiles || []);

    // Carregar Q&A
    loadQA();

    // IMPORTANTE: NÃO mostrar QR se bot já está conectado
    // QR Code só deve aparecer quando o bot está rodando MAS ainda não conectou
    // Se já está conectado, não precisa de QR

    // Limpar qualquer QR que possa estar exibido
    const qrRow = document.getElementById('qrCodeRow');
    const qrImage = document.getElementById('qrCodeImage');
    const qrLoading = document.getElementById('qrCodeLoading');

    if (qrRow) {
        qrRow.style.display = 'none'; // Esconder por padrão
    }

    if (qrImage) {
        qrImage.src = '';
        qrImage.style.display = 'none';
        qrImage.removeAttribute('src');
        lastQRCode = null; // Limpar último QR
    }
    if (qrLoading) {
        qrLoading.style.display = 'none';
    }

    // NÃO chamar generateQR() automaticamente
    // O QR será exibido apenas via WebSocket quando o bot realmente precisar de autenticação

    // Mostrar modal evitando múltiplas instâncias/backdrops
    try {
        const modalEl = document.getElementById('manageBotModal');
        if (!modalEl) {
            console.error('Modal manageBotModal não encontrado no DOM');
            showAlert('Erro: Modal de gerenciamento não encontrado', 'danger');
            return;
        }

        cleanupModalBackdrops();

        // Verificar se Bootstrap está disponível
        if (typeof bootstrap === 'undefined' || !bootstrap.Modal) {
            console.error('Bootstrap Modal não está disponível');
            showAlert('Erro: Bootstrap não está carregado corretamente', 'danger');
            return;
        }

        const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

        // Resetar abas para o estado inicial
        resetModalTabs();

        modal.show();
    } catch (error) {
        console.error('Erro ao abrir modal de gerenciamento:', error);
        showAlert('Erro ao abrir modal de gerenciamento: ' + error.message, 'danger');
    }
}

// Função para resetar as abas do modal
function resetModalTabs() {
    const modalEl = document.getElementById('manageBotModal');
    if (!modalEl) return;

    // Remover estado ativo de todas as abas e painéis
    const tabLinks = modalEl.querySelectorAll('.nav-link');
    const tabPanes = modalEl.querySelectorAll('.tab-pane');

    tabLinks.forEach(link => {
        link.classList.remove('active');
        link.setAttribute('aria-selected', 'false');
    });

    tabPanes.forEach(pane => {
        pane.classList.remove('show', 'active');
    });

    // Ativar a primeira aba (Geral)
    const firstTab = modalEl.querySelector('#general-tab');
    const firstTabPane = modalEl.querySelector('#general');

    if (firstTab) {
        firstTab.classList.add('active');
        firstTab.setAttribute('aria-selected', 'true');
    }

    if (firstTabPane) {
        firstTabPane.classList.add('show', 'active');
    }
}

// Iniciar bot
async function startBot(botId = currentBotId) {
    try {
        // Mostrar loading do QR antes de iniciar
        if (currentBotId === botId) {
            const qrRow = document.getElementById('qrCodeRow');
            const qrLoading = document.getElementById('qrCodeLoading');
            if (qrRow) qrRow.style.display = 'block';
            if (qrLoading) qrLoading.style.display = 'block';
        }

        const response = await fetch(`/api/bots/${botId}/start`, {
            method: 'POST',
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            showAlert('Bot iniciado com sucesso! O QR Code aparecerá automaticamente se necessário.', 'success');

            // Atualizar status imediatamente
            const bot = bots.find(b => b.id === botId);
            if (bot) {
                bot.status = 'running';
            }

            // Atualizar botões no modal se estiver aberto
            if (currentBotId === botId) {
                const startBtn = document.getElementById('startBotBtn');
                const stopBtn = document.getElementById('stopBotBtn');
                const statusBadge = document.getElementById('manageBotStatus');

                if (startBtn && stopBtn) {
                    startBtn.style.display = 'none';
                    stopBtn.style.display = 'inline-block';
                }

                if (statusBadge) {
                    statusBadge.textContent = 'Ativo';
                    statusBadge.className = 'badge bg-success';
                }
            }

            updateDashboard();
            renderBotsList();

            // QR será exibido automaticamente via WebSocket quando necessário
            if (currentBotId !== botId) {
                manageBot(botId);
            }

            // Buscar QR code imediatamente após iniciar (polling como backup)
            if (currentBotId === botId) {
                const checkQRInterval = setInterval(async () => {
                    try {
                        const qrResponse = await fetch(`/api/bots/${botId}/qr`, {
                            headers: buildAuthHeaders()
                        });
                        if (qrResponse.ok) {
                            const qrData = await qrResponse.json();
                            if (qrData.qrCode && qrData.qrCode.startsWith('data:image/')) {
                                const qrImage = document.getElementById('qrCodeImage');
                                const qrLoading = document.getElementById('qrCodeLoading');
                                if (qrImage && qrData.qrCode !== lastQRCode) {
                                    qrImage.src = qrData.qrCode;
                                    qrImage.style.display = 'block';
                                    if (qrLoading) qrLoading.style.display = 'none';
                                    lastQRCode = qrData.qrCode;
                                }
                                clearInterval(checkQRInterval); // Parar quando encontrar
                            }
                        }
                    } catch (e) {
                        console.error('Erro ao verificar QR:', e);
                    }
                }, 1500); // Verificar a cada 1.5 segundos

                // Parar polling após 30 segundos
                setTimeout(() => clearInterval(checkQRInterval), 30000);
            }
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao iniciar bot:', error);
        showAlert('Erro ao iniciar bot', 'danger');
    }
}

// Parar bot
async function stopBot(botId = currentBotId) {
    try {
        const response = await fetch(`/api/bots/${botId}/stop`, {
            method: 'POST',
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            showAlert('Bot parado com sucesso!', 'success');

            // Atualizar status imediatamente
            const bot = bots.find(b => b.id === botId);
            if (bot) {
                bot.status = 'stopped';
            }

            // Atualizar botões no modal se estiver aberto
            if (currentBotId === botId) {
                const startBtn = document.getElementById('startBotBtn');
                const stopBtn = document.getElementById('stopBotBtn');
                const statusBadge = document.getElementById('manageBotStatus');

                if (startBtn && stopBtn) {
                    startBtn.style.display = 'inline-block';
                    stopBtn.style.display = 'none';
                }

                if (statusBadge) {
                    statusBadge.textContent = 'Parado';
                    statusBadge.className = 'badge bg-danger';
                }
            }

            updateDashboard();
            renderBotsList();
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao parar bot:', error);
        showAlert('Erro ao parar bot', 'danger');
    }
}

// Desconectar do WhatsApp
async function disconnectBot(botId = currentBotId) {
    if (!botId) {
        showAlert('Selecione um bot primeiro', 'warning');
        return;
    }

    if (!confirm('Tem certeza que deseja desconectar do WhatsApp? Isso fará logout e você precisará escanear o QR Code novamente.')) {
        return;
    }

    try {
        const response = await fetch(`/api/bots/${botId}/disconnect`, {
            method: 'POST',
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            showAlert('Bot desconectado do WhatsApp com sucesso!', 'success');

            // Atualizar status imediatamente
            const bot = bots.find(b => b.id === botId);
            if (bot) {
                bot.status = 'stopped';
            }

            // Atualizar botões no modal se estiver aberto
            if (currentBotId === botId) {
                const startBtn = document.getElementById('startBotBtn');
                const stopBtn = document.getElementById('stopBotBtn');
                const statusBadge = document.getElementById('manageBotStatus');

                if (startBtn && stopBtn) {
                    startBtn.style.display = 'inline-block';
                    stopBtn.style.display = 'none';
                }

                if (statusBadge) {
                    statusBadge.textContent = 'Parado';
                    statusBadge.className = 'badge bg-danger';
                }
            }

            updateDashboard();
            renderBotsList();
        } else {
            const error = await response.json();
            showAlert(error.error || 'Erro ao desconectar bot', 'danger');
        }
    } catch (error) {
        console.error('Erro ao desconectar bot:', error);
        showAlert('Erro ao desconectar bot', 'danger');
    }
}

// Atualizar bot
async function updateBot() {
    const bot = bots.find(b => b.id === currentBotId);
    if (!bot) return;

    // Obter userId selecionado (pode ser vazio para desvincular)
    const selectedUserId = document.getElementById('updateBotUserId').value;

    // Obter adminId do localStorage
    const adminId = localStorage.getItem('userId') || localStorage.getItem('adminId');

    const formData = {
        name: document.getElementById('updateBotName').value,
        openaiApiKey: document.getElementById('updateOpenaiApiKey').value,
        model: document.getElementById('updateModel').value,
        maxTokens: parseInt(document.getElementById('updateMaxTokens').value),
        temperature: document.getElementById('updateTemperature') ? parseFloat(document.getElementById('updateTemperature').value) : 0.7,
        systemPrompt: document.getElementById('updateSystemPrompt').value,
        uploadedFiles: bot.uploadedFiles || [], // Incluir arquivos carregados
        userId: selectedUserId || null, // Permitir atualizar ou remover vínculo
        ignoreGroups: document.getElementById('updateIgnoreGroups').checked ? 1 : 0
    };

    try {
        const response = await fetch(`/api/bots/${currentBotId}`, {
            method: 'PUT',
            headers: buildAuthHeaders({
                'x-user-id': adminId || '' // Enviar adminId no header
            }),
            body: JSON.stringify(formData)
        });

        if (response.ok) {
            showAlert('Bot atualizado com sucesso!', 'success');
            loadBots(); // Recarregar lista
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao atualizar bot:', error);
        showAlert('Erro ao atualizar bot', 'danger');
    }
}

// Deletar bot
async function deleteBot() {
    if (!confirm('Tem certeza que deseja deletar este bot? Esta ação não pode ser desfeita.')) {
        return;
    }

    try {
        const response = await fetch(`/api/bots/${currentBotId}`, {
            method: 'DELETE',
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            showAlert('Bot deletado com sucesso!', 'success');
            bootstrap.Modal.getInstance(document.getElementById('manageBotModal')).hide();
            loadBots(); // Recarregar lista
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao deletar bot:', error);
        showAlert('Erro ao deletar bot', 'danger');
    }
}

// Gerar QR Code
async function generateQR() {
    if (!currentBotId) {
        showAlert('Nenhum bot selecionado', 'warning');
        return;
    }

    const bot = bots.find(b => b.id === currentBotId);
    if (bot && bot.status === 'running') {
        console.log('⚠️ Bot está rodando. QR será exibido automaticamente se necessário.');
        return;
    }

    try {
        const qrRow = document.getElementById('qrCodeRow');
        const qrLoading = document.getElementById('qrCodeLoading');
        const qrImage = document.getElementById('qrCodeImage');

        // Limpar QR anterior
        if (qrImage) {
            qrImage.src = '';
            qrImage.style.display = 'none';
        }

        // Mostrar loading e seção
        if (qrLoading) qrLoading.style.display = 'block';
        if (qrRow) qrRow.style.display = 'block';

        lastQRCode = null; // Resetar para receber novo QR

        const response = await fetch(`/api/bots/${currentBotId}/qr`, {
            method: 'POST',
            headers: buildAuthHeaders()
        });

        if (!response.ok) {
            const error = await response.json();
            showAlert(error.error || 'Erro ao solicitar QR Code', 'danger');
            if (qrLoading) qrLoading.style.display = 'none';
        }
        // QR será recebido via WebSocket
    } catch (error) {
        console.error('Erro ao gerar QR Code:', error);
        showAlert('Erro ao gerar QR Code', 'danger');
    }
}

// Carregar Q&A do bot
async function loadQA() {
    try {
        const response = await fetch(`/api/bots/${currentBotId}/qa`, {
            headers: buildAuthHeaders()
        });
        if (response.ok) {
            const qa = await response.json();
            displayQA(qa);
        }
    } catch (error) {
        console.error('Erro ao carregar Q&A:', error);
    }
}

// Exibir Q&A
function displayQA(qa) {
    const container = document.getElementById('qaList');

    if (qa.length === 0) {
        container.innerHTML = '<p class="text-muted small">Nenhuma pergunta e resposta configurada</p>';
        return;
    }

    container.innerHTML = qa.map(item => `
        <div class="card mb-3">
            <div class="card-body">
                <div class="d-flex justify-content-between align-items-start">
                    <div class="flex-grow-1">
                        <h6 class="card-title">${item.question}</h6>
                        <p class="card-text small text-muted">${item.answer}</p>
                        <small class="text-muted">Criado em: ${new Date(item.createdAt).toLocaleString()}</small>
                    </div>
                    <div class="btn-group-vertical btn-group-sm">
                        <button class="btn btn-outline-primary" onclick="editQA('${item.id}')" title="Editar">
                            <i class="fas fa-edit"></i>
                        </button>
                        <button class="btn btn-outline-danger" onclick="deleteQA('${item.id}')" title="Deletar">
                            <i class="fas fa-trash"></i>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `).join('');
}

// Adicionar novo Q&A
async function addQA() {
    const question = document.getElementById('qaQuestion').value.trim();
    const answer = document.getElementById('qaAnswer').value.trim();

    if (!question || !answer) {
        showAlert('Pergunta e resposta são obrigatórias', 'warning');
        return;
    }

    try {
        const response = await fetch(`/api/bots/${currentBotId}/qa`, {
            method: 'POST',
            headers: buildAuthHeaders(),
            body: JSON.stringify({ question, answer })
        });

        if (response.ok) {
            showAlert('Q&A adicionado com sucesso!', 'success');
            document.getElementById('qaQuestion').value = '';
            document.getElementById('qaAnswer').value = '';
            loadQA();
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao adicionar Q&A:', error);
        showAlert('Erro ao adicionar Q&A', 'danger');
    }
}

// Variável global para armazenar o ID do QA sendo editado
let currentEditQAId = null;

// Editar Q&A
async function editQA(qaId) {
    const qa = await getQAById(qaId);
    if (!qa) {
        showAlert('Q&A não encontrado', 'danger');
        return;
    }

    // Armazenar o ID do QA sendo editado
    currentEditQAId = qaId;

    // Preencher o formulário do modal com os dados atuais
    document.getElementById('editQAQuestion').value = qa.question || '';
    document.getElementById('editQAAnswer').value = qa.answer || '';

    // Abrir o modal
    const editModal = new bootstrap.Modal(document.getElementById('editQAModal'));
    editModal.show();
}

// Salvar edição de Q&A
async function saveEditQA() {
    if (!currentEditQAId) {
        showAlert('Erro: ID do Q&A não encontrado', 'danger');
        return;
    }

    const question = document.getElementById('editQAQuestion').value.trim();
    const answer = document.getElementById('editQAAnswer').value.trim();

    if (!question || !answer) {
        showAlert('Pergunta e resposta são obrigatórias', 'warning');
        return;
    }

    try {
        const response = await fetch(`/api/bots/${currentBotId}/qa/${currentEditQAId}`, {
            method: 'PUT',
            headers: buildAuthHeaders(),
            body: JSON.stringify({ question, answer })
        });

        if (response.ok) {
            showAlert('Q&A atualizado com sucesso!', 'success');

            // Fechar o modal
            const editModal = bootstrap.Modal.getInstance(document.getElementById('editQAModal'));
            editModal.hide();

            // Limpar o formulário
            document.getElementById('editQAQuestion').value = '';
            document.getElementById('editQAAnswer').value = '';
            currentEditQAId = null;

            // Recarregar a lista de Q&A
            loadQA();
        } else {
            const error = await response.json();
            showAlert(error.error || 'Erro ao atualizar Q&A', 'danger');
        }
    } catch (error) {
        console.error('Erro ao atualizar Q&A:', error);
        showAlert('Erro ao atualizar Q&A', 'danger');
    }
}

// Deletar Q&A
async function deleteQA(qaId) {
    if (!confirm('Tem certeza que deseja deletar este Q&A?')) return;

    try {
        const response = await fetch(`/api/bots/${currentBotId}/qa/${qaId}`, {
            method: 'DELETE',
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            showAlert('Q&A deletado com sucesso!', 'success');
            loadQA();
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao deletar Q&A:', error);
        showAlert('Erro ao deletar Q&A', 'danger');
    }
}

// Obter Q&A por ID
async function getQAById(qaId) {
    try {
        const response = await fetch(`/api/bots/${currentBotId}/qa`, {
            headers: buildAuthHeaders()
        });
        if (response.ok) {
            const qa = await response.json();
            return qa.find(item => item.id === qaId);
        }
    } catch (error) {
        console.error('Erro ao obter Q&A:', error);
    }
    return null;
}

// Carregar arquivos carregados
function loadUploadedFiles(files) {
    const container = document.getElementById('uploadedFiles');

    if (files.length === 0) {
        container.innerHTML = '<p class="text-muted small">Nenhum arquivo carregado</p>';
        return;
    }

    container.innerHTML = files.map(file => `
        <div class="d-flex justify-content-between align-items-center border rounded p-2 mb-2">
            <div class="flex-grow-1">
                <div class="d-flex align-items-center">
                    <i class="fas fa-file-${file.mimetype === 'application/pdf' ? 'pdf' : 'alt'}"></i>
                    <span class="ms-2">${file.originalName}</span>
                </div>
                <small class="text-muted d-block">${(file.size / 1024).toFixed(1)} KB${file.pages ? ` • ${file.pages} pág.` : ''}${file.estimatedTokens ? ` • ~${file.estimatedTokens} tokens` : ''}${file.isTruncated ? ' • truncado' : ''}</small>
                ${file.textFileName ? `<small class="text-success d-block">📝 Texto extraído: ${file.textFileName}</small>` : ''}
                ${file.contentPreview ? `<small class="text-muted d-block" style="display:block; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">Prévia: ${file.contentPreview.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</small>` : ''}
            </div>
            <div class="d-flex gap-1">
                ${file.mimetype === 'application/pdf' && file.content && file.content.length > 2000 ?
            `<div class="btn-group" role="group">
                        <button class="btn btn-sm btn-outline-warning" onclick="optimizeText('${file.id}', 3000)" title="Otimização moderada (3000 chars)">
                            <i class="fas fa-compress"></i>
                        </button>
                        <button class="btn btn-sm btn-outline-danger" onclick="optimizeText('${file.id}', 1500)" title="Otimização agressiva (1500 chars)">
                            <i class="fas fa-compress-arrows-alt"></i>
                        </button>
                    </div>` : ''
        }
                <button class="btn btn-sm btn-outline-danger" onclick="removeFile('${file.id}')">
                    <i class="fas fa-trash"></i>
                </button>
            </div>
        </div>
    `).join('');
}

// Configurar event listeners
function setupEventListeners() {
    // Upload de arquivos
    const fileInput = document.getElementById('fileInput');
    const fileUploadArea = document.getElementById('fileUploadArea');

    if (fileInput) {
        fileInput.addEventListener('change', handleFileUpload);
    }

    // Drag and drop
    if (fileUploadArea) {
        fileUploadArea.addEventListener('dragover', (e) => {
            e.preventDefault();
            fileUploadArea.classList.add('dragover');
        });

        fileUploadArea.addEventListener('dragleave', () => {
            fileUploadArea.classList.remove('dragover');
        });

        fileUploadArea.addEventListener('drop', (e) => {
            e.preventDefault();
            fileUploadArea.classList.remove('dragover');
            const files = e.dataTransfer.files;
            if (files.length > 0) {
                handleFileUpload({ target: { files } });
            }
        });
    }
}

// Manipular upload de arquivos
async function handleFileUpload(event) {
    const files = event.target.files;
    const bot = bots.find(b => b.id === currentBotId);

    for (const file of files) {
        // Validação por tipo
        if (!file.type.includes('pdf') && !file.type.includes('text')) {
            showAlert(`Arquivo não suportado: ${file.name}. Apenas PDF e TXT.`, 'warning');
            continue;
        }

        // Limites locais por tipo
        const maxPdfSize = 25 * 1024 * 1024;
        const maxTxtSize = 5 * 1024 * 1024;
        if (file.type.includes('pdf') && file.size > maxPdfSize) {
            showAlert(`PDF muito grande (${(file.size / 1024 / 1024).toFixed(1)}MB). Limite 25MB.`, 'warning');
            continue;
        }
        if (file.type.includes('text') && file.size > maxTxtSize) {
            showAlert(`TXT muito grande (${(file.size / 1024 / 1024).toFixed(1)}MB). Limite 5MB.`, 'warning');
            continue;
        }

        // Dedupe simples por nome+tamanho antes do upload
        if (bot && bot.uploadedFiles && bot.uploadedFiles.some(f => f.originalName === file.name && f.size === file.size)) {
            showAlert(`Arquivo duplicado detectado: ${file.name}.`, 'info');
            continue;
        }

        try {
            const fileInfo = await uploadFileWithProgress(file, (percent) => {
                if (percent === 100) {
                    showAlert(`Upload concluído: ${file.name}`, 'success');
                }
            });

            // Dedupe pós-upload por hash
            if (bot && bot.uploadedFiles && fileInfo.hash && bot.uploadedFiles.some(f => f.hash === fileInfo.hash)) {
                showAlert(`Arquivo já existe (hash igual): ${file.name}.`, 'info');
                continue;
            }

            if (currentBotId) {
                await addFileToBot(fileInfo);
            }
        } catch (error) {
            console.error('Erro no upload:', error);
            showAlert(error.message || 'Erro ao carregar arquivo', 'danger');
        }
    }
}

// Upload com progresso via XMLHttpRequest
function uploadFileWithProgress(file, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/upload');

        const authToken = localStorage.getItem('authToken');
        const userId = localStorage.getItem('userId') || localStorage.getItem('adminId');

        if (authToken) {
            xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
        }
        if (userId) {
            xhr.setRequestHeader('x-user-id', userId);
        }

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable && typeof onProgress === 'function') {
                const percent = Math.round((e.loaded / e.total) * 100);
                onProgress(percent);
            }
        };

        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try {
                    const data = JSON.parse(xhr.responseText);
                    resolve(data);
                } catch (e) {
                    reject(new Error('Resposta inválida do servidor'));
                }
            } else {
                try {
                    const err = JSON.parse(xhr.responseText);
                    reject(new Error(err.error || 'Erro no upload'));
                } catch (e) {
                    reject(new Error(`Erro ${xhr.status} no upload`));
                }
            }
        };

        xhr.onerror = () => reject(new Error('Falha de rede no upload'));

        const formData = new FormData();
        formData.append('file', file);
        xhr.send(formData);
    });
}

// Adicionar arquivo ao bot
async function addFileToBot(fileInfo) {
    const bot = bots.find(b => b.id === currentBotId);
    if (!bot) return;

    console.log('📄 Arquivo recebido do servidor:', {
        nome: fileInfo.originalName,
        temConteudo: !!(fileInfo.openaiFileId || fileInfo.content || fileInfo.textFilePath),
        temOpenAIFile: !!fileInfo.openaiFileId,
        openaiFileId: fileInfo.openaiFileId || 'N/A',
        tamanhoConteudo: fileInfo.content ? fileInfo.content.length : (fileInfo.contentLength || 0),
        palavras: fileInfo.wordCount || 0,
        arquivoTexto: fileInfo.textFileName || 'N/A',
        textFilePath: fileInfo.textFilePath || 'N/A',
        contentLength: fileInfo.contentLength || 0,
        openaiFileSize: fileInfo.openaiFileSize || 0
    });

    if (!bot.uploadedFiles) {
        bot.uploadedFiles = [];
    }

    // Garantir que o conteúdo foi extraído ou arquivo foi enviado para OpenAI
    // Verificar se tem openaiFileId (arquivo na OpenAI) OU textFilePath (arquivo salvo) OU content (na resposta) OU contentLength > 0
    const hasContent = fileInfo.openaiFileId ||
        fileInfo.textFilePath ||
        (fileInfo.content && fileInfo.content.trim().length > 0) ||
        (fileInfo.contentLength && fileInfo.contentLength > 0);

    if (!hasContent) {
        console.error('⚠️ Arquivo sem conteúdo!', fileInfo);
        showAlert(`Erro: O arquivo ${fileInfo.originalName} foi enviado mas não contém texto extraído. Verifique se o PDF não é uma imagem escaneada.`, 'warning');
        return;
    }

    // Se tem openaiFileId, arquivo foi enviado para OpenAI com sucesso
    if (fileInfo.openaiFileId) {
        console.log(`✅ Arquivo enviado para OpenAI (ID: ${fileInfo.openaiFileId}), será processado pela API`);
    }
    // Se tem textFilePath mas não tem content na resposta, está OK (texto foi salvo no arquivo)
    else if (fileInfo.textFilePath && (!fileInfo.content || fileInfo.content.trim().length === 0)) {
        console.log('✅ Arquivo tem textFilePath, conteúdo foi salvo em extracted_texts');
    }

    // Remover content do objeto antes de salvar (para não ocupar espaço no JSON)
    // O texto real está salvo em extracted_texts OU arquivo foi enviado para OpenAI
    const fileToSave = {
        id: fileInfo.id,
        originalName: fileInfo.originalName,
        fileName: fileInfo.fileName,
        filePath: fileInfo.filePath,
        textFilePath: fileInfo.textFilePath,
        textFileName: fileInfo.textFileName,
        uploadedAt: fileInfo.uploadedAt,
        contentLength: fileInfo.contentLength,
        wordCount: fileInfo.wordCount,
        // Campos da OpenAI (se houver)
        openaiFileId: fileInfo.openaiFileId,
        openaiFileName: fileInfo.openaiFileName,
        openaiFileSize: fileInfo.openaiFileSize,
        openaiFileStatus: fileInfo.openaiFileStatus,
        purpose: fileInfo.purpose
        // NÃO incluir fileInfo.content - texto está em extracted_texts OU na OpenAI
    };

    bot.uploadedFiles.push(fileToSave);

    // Atualizar bot no servidor
    await updateBot();

    // Recarregar lista de arquivos
    loadUploadedFiles(bot.uploadedFiles);

    showAlert(`Arquivo ${fileInfo.originalName} adicionado com sucesso! Texto salvo em extracted_texts/${fileInfo.textFileName || 'N/A'} (${fileInfo.wordCount || 0} palavras)`, 'success');
}

// Remover arquivo do bot
async function removeFile(fileId) {
    const bot = bots.find(b => b.id === currentBotId);
    if (!bot || !bot.uploadedFiles) return;

    console.log(`🗑️ Tentando remover arquivo ID: ${fileId} do bot: ${bot.name}`);

    // Comparação frouxa (==) para ignorar tipos string vs number
    const originalCount = bot.uploadedFiles.length;
    bot.uploadedFiles = bot.uploadedFiles.filter(file => file.id != fileId);

    if (bot.uploadedFiles.length === originalCount) {
        console.warn('⚠️ Falha ao remover da lista: ID não compatível ou não encontrado');
    }

    // Atualizar bot no servidor
    await updateBot();

    // Recarregar lista de arquivos
    loadUploadedFiles(bot.uploadedFiles);
    showAlert('Arquivo removido com sucesso!', 'success');
}

// Otimizar texto de arquivo
async function optimizeText(fileId, maxLength = null) {
    if (!maxLength) {
        maxLength = prompt('Digite o número máximo de caracteres (padrão: 3000):', '3000');
        if (!maxLength || isNaN(maxLength)) {
            showAlert('Número inválido', 'warning');
            return;
        }
    }

    try {
        const response = await fetch(`/api/optimize-text/${fileId}`, {
            method: 'POST',
            headers: buildAuthHeaders(),
            body: JSON.stringify({ maxLength: parseInt(maxLength) })
        });

        if (response.ok) {
            const result = await response.json();
            const savedPercentage = ((result.savedChars / result.originalLength) * 100).toFixed(1);
            showAlert(`✅ Texto otimizado! Reduzido de ${result.originalLength} para ${result.optimizedLength} caracteres (${savedPercentage}% de economia). Tokens economizados: ~${result.savedTokens}`, 'success');

            // Recarregar lista de arquivos
            const bot = bots.find(b => b.id === currentBotId);
            if (bot) {
                loadUploadedFiles(bot.uploadedFiles);
            }
        } else {
            const error = await response.json();
            showAlert(error.error, 'danger');
        }
    } catch (error) {
        console.error('Erro ao otimizar texto:', error);
        showAlert('Erro ao otimizar texto', 'danger');
    }
}

// Configurar listeners do Socket.IO
function setupSocketListeners() {
    if (!socket) {
        console.log('Socket.IO não disponível, listeners não serão configurados');
        return;
    }

    // Listeners de conexão para melhorar estabilidade
    socket.on('connect', () => {
        console.log('✅ Socket.IO conectado');
    });

    socket.on('disconnect', (reason) => {
        console.log('⚠️ Socket.IO desconectado:', reason);
        if (reason === 'io server disconnect') {
            // Servidor desconectou, reconectar manualmente
            socket.connect();
        }
    });

    socket.on('reconnect', (attemptNumber) => {
        console.log('🔄 Socket.IO reconectado após', attemptNumber, 'tentativas');
    });

    socket.on('reconnect_attempt', (attemptNumber) => {
        console.log('🔄 Tentativa de reconexão', attemptNumber);
    });

    socket.on('reconnect_error', (error) => {
        console.error('❌ Erro ao reconectar Socket.IO:', error);
    });

    socket.on('reconnect_failed', () => {
        console.error('❌ Falha ao reconectar Socket.IO após múltiplas tentativas');
    });

    socket.on('bots-status', (botsData) => {
        bots = botsData;
        updateDashboard();
        renderBotsList();
    });

    socket.on('bot-status', (data) => {
        const bot = bots.find(b => b.id === data.botId);
        if (bot) {
            bot.status = data.status;
            updateDashboard();
            renderBotsList();

            // Atualizar botões no modal se o bot estiver aberto
            if (currentBotId === data.botId) {
                const startBtn = document.getElementById('startBotBtn');
                const stopBtn = document.getElementById('stopBotBtn');
                const statusBadge = document.getElementById('manageBotStatus');

                if (startBtn && stopBtn) {
                    if (data.status === 'running') {
                        startBtn.style.display = 'none';
                        stopBtn.style.display = 'inline-block';
                    } else {
                        startBtn.style.display = 'inline-block';
                        stopBtn.style.display = 'none';
                    }
                }

                if (statusBadge) {
                    statusBadge.textContent = data.status === 'running' ? 'Ativo' : 'Parado';
                    statusBadge.className = `badge ${data.status === 'running' ? 'bg-success' : 'bg-danger'}`;
                }
            }
        }
    });

    socket.on('qr-code', (data) => {
        if (data.botId !== currentBotId) {
            return;
        }

        // Validar QR
        if (!data.qrCode || !data.qrCode.startsWith('data:image/') || data.qrCode.length < 500) {
            return;
        }

        // Verificar duplicata
        if (lastQRCode === data.qrCode) {
            return;
        }

        const row = document.getElementById('qrCodeRow');
        const qrImage = document.getElementById('qrCodeImage');
        const qrLoading = document.getElementById('qrCodeLoading');

        if (!qrImage || !row) {
            return;
        }

        lastQRCode = data.qrCode;

        // Limpar e atualizar
        qrImage.src = '';
        if (qrLoading) qrLoading.style.display = 'block';
        row.style.display = 'block';

        setTimeout(() => {
            qrImage.src = data.qrCode;
            qrImage.style.display = 'block';
            if (qrLoading) qrLoading.style.display = 'none';

            // Animação na primeira vez
            if (!qrImage.classList.contains('qr-shown')) {
                qrImage.classList.add('qr-shown');
                showAlert('QR Code carregado! Escaneie com seu WhatsApp', 'success');

                setTimeout(() => {
                    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    qrImage.classList.add('qr-scrolled');
                }, 100);
            }
        }, 50);
    });

    socket.on('qr-clear', (data) => {
        if (data.botId !== currentBotId) {
            return;
        }

        lastQRCode = null;

        const row = document.getElementById('qrCodeRow');
        const qrImage = document.getElementById('qrCodeImage');
        const qrLoading = document.getElementById('qrCodeLoading');

        if (qrImage) {
            qrImage.src = '';
            qrImage.style.display = 'none';
            qrImage.removeAttribute('src');
            qrImage.classList.remove('qr-shown', 'qr-scrolled');
            qrImage.style.animation = '';
        }

        if (qrLoading) {
            qrLoading.style.display = 'none';
        }

        if (row) {
            row.style.display = 'none';
        }

        console.log('✅ QR Code limpo');
    });

    socket.on('bot-log', (data) => {
        if (data.botId === currentBotId) {
            addLogEntry(data.message);
        }
    });

    socket.on('bot-error', (data) => {
        if (data.botId === currentBotId) {
            addLogEntry(data.error, 'error');
        }
    });

    // Listeners para interface tipo WhatsApp
    socket.on('whatsapp-message-received', (data) => {
        if (data.botId === currentBotId) {
            addWhatsAppMessage(data.contactId, data.contactName, data.message, data.timestamp, false);
        }
    });

    socket.on('whatsapp-message-sent', (data) => {
        if (data.botId === currentBotId) {
            addWhatsAppMessage(data.contactId, data.contactName, data.message, data.timestamp, true);
        }
    });
}

// Adicionar entrada de log
function addLogEntry(message, type = 'info') {
    const logsContainer = document.getElementById('botLogs');
    if (!logsContainer) return; // Se não existe, não fazer nada (pode estar na aba WhatsApp)

    const timestamp = new Date().toLocaleTimeString();

    const logEntry = document.createElement('div');
    logEntry.className = `log-entry log-${type}`;
    logEntry.innerHTML = `[${timestamp}] ${message}`;

    logsContainer.appendChild(logEntry);
    logsContainer.scrollTop = logsContainer.scrollHeight;
}

// Variáveis para interface WhatsApp
let whatsappContacts = new Map(); // contactId -> { name, lastMessage, lastMessageTime, messages: [] }
let currentContactId = null;

// Adicionar mensagem na interface WhatsApp
function addWhatsAppMessage(contactId, contactName, message, timestamp, isSent) {
    // Atualizar ou criar contato
    if (!whatsappContacts.has(contactId)) {
        whatsappContacts.set(contactId, {
            name: contactName,
            lastMessage: message,
            lastMessageTime: timestamp,
            messages: []
        });
        updateContactsList();
    } else {
        const contact = whatsappContacts.get(contactId);
        contact.lastMessage = message;
        contact.lastMessageTime = timestamp;
        updateContactsList();
    }

    // Adicionar mensagem ao histórico do contato
    const contact = whatsappContacts.get(contactId);
    contact.messages.push({
        text: message,
        timestamp: timestamp,
        isSent: isSent
    });

    // Se este contato está selecionado, mostrar a mensagem
    if (currentContactId === contactId) {
        displayMessage(message, timestamp, isSent);
    }
}

// Atualizar lista de contatos
function updateContactsList() {
    const contactsList = document.getElementById('contactsList');
    if (!contactsList) return;

    if (whatsappContacts.size === 0) {
        contactsList.innerHTML = '<p class="text-muted text-center p-3">Nenhuma conversa ainda...</p>';
        return;
    }

    // Ordenar contatos por última mensagem (mais recente primeiro)
    const sortedContacts = Array.from(whatsappContacts.entries())
        .sort((a, b) => b[1].lastMessageTime - a[1].lastMessageTime);

    contactsList.innerHTML = sortedContacts.map(([contactId, contact]) => {
        const time = formatTime(contact.lastMessageTime);
        const preview = contact.lastMessage.length > 40
            ? contact.lastMessage.substring(0, 40) + '...'
            : contact.lastMessage;

        return `
            <div class="whatsapp-contact-item ${currentContactId === contactId ? 'active' : ''}" 
                 onclick="selectContact('${contactId}')">
                <div class="whatsapp-avatar">
                    <i class="fas fa-user"></i>
                </div>
                <div class="whatsapp-contact-info">
                    <div class="whatsapp-contact-name">${escapeHtml(contact.name)}</div>
                    <div class="whatsapp-contact-preview">${escapeHtml(preview)}</div>
                </div>
                <div class="whatsapp-contact-time">${time}</div>
            </div>
        `;
    }).join('');
}

// Selecionar contato
function selectContact(contactId) {
    currentContactId = contactId;
    const contact = whatsappContacts.get(contactId);
    if (!contact) return;

    // Atualizar header
    const messagesHeader = document.getElementById('messagesHeader');
    const currentContactName = document.getElementById('currentContactName');
    const currentContactIdEl = document.getElementById('currentContactId');

    if (messagesHeader) messagesHeader.style.display = 'flex';
    if (currentContactName) currentContactName.textContent = contact.name;
    if (currentContactIdEl) currentContactIdEl.textContent = contactId;

    // Limpar e exibir mensagens
    const messagesBody = document.getElementById('messagesBody');
    if (messagesBody) {
        messagesBody.innerHTML = '';
        contact.messages.forEach(msg => {
            displayMessage(msg.text, msg.timestamp, msg.isSent);
        });
        scrollToBottom();
    }

    // Atualizar lista de contatos (para destacar o selecionado)
    updateContactsList();
}

// Exibir mensagem
function displayMessage(text, timestamp, isSent) {
    const messagesBody = document.getElementById('messagesBody');
    if (!messagesBody) return;

    // Remover estado vazio se existir
    const emptyState = messagesBody.querySelector('.whatsapp-empty-state');
    if (emptyState) emptyState.remove();

    const messageDiv = document.createElement('div');
    messageDiv.className = `whatsapp-message ${isSent ? 'sent' : 'received'}`;

    const time = formatTime(timestamp);
    messageDiv.innerHTML = `
        <div class="whatsapp-message-content">
            <div class="whatsapp-message-text">${escapeHtml(text)}</div>
            <div class="whatsapp-message-time">${time}</div>
        </div>
    `;

    messagesBody.appendChild(messageDiv);
    scrollToBottom();
}

// Scroll para o final
function scrollToBottom() {
    const messagesBody = document.getElementById('messagesBody');
    if (messagesBody) {
        messagesBody.scrollTop = messagesBody.scrollHeight;
    }
}

// Formatar hora
function formatTime(timestamp) {
    const date = new Date(timestamp);
    const now = new Date();
    const diff = now - date;

    if (diff < 60000) return 'Agora';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}min`;
    if (diff < 86400000) return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

// Filtrar contatos
function filterContacts() {
    const search = document.getElementById('contactSearch')?.value.toLowerCase() || '';
    const contactItems = document.querySelectorAll('.whatsapp-contact-item');

    contactItems.forEach(item => {
        const name = item.querySelector('.whatsapp-contact-name')?.textContent.toLowerCase() || '';
        const preview = item.querySelector('.whatsapp-contact-preview')?.textContent.toLowerCase() || '';

        if (name.includes(search) || preview.includes(search)) {
            item.style.display = 'flex';
        } else {
            item.style.display = 'none';
        }
    });
}

// Escapar HTML
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Funções para Chat de Teste
async function sendTestMessage() {
    const input = document.getElementById('testChatInput');
    const message = input.value.trim();

    if (!message) {
        showAlert('Digite uma mensagem para testar', 'warning');
        return;
    }

    if (!currentBotId) {
        showAlert('Nenhum bot selecionado', 'warning');
        return;
    }

    const bot = bots.find(b => b.id === currentBotId);
    if (!bot) {
        showAlert('Bot não encontrado', 'danger');
        return;
    }

    // Adicionar mensagem do usuário no chat
    addTestMessage(message, 'user');
    input.value = '';

    // Simular envio para o bot e obter resposta
    try {
        // Verificar se o bot tem OpenAI configurado
        if (!bot.openaiApiKey || bot.openaiApiKey === 'sua_api_key_aqui') {
            addTestMessage('❌ Bot não tem API Key da OpenAI configurada. Configure a API Key nas configurações do bot.', 'bot');
            return;
        }

        // Mostrar indicador de digitação
        const typingId = addTypingIndicator();

        // Simular processamento (na prática, isso chamaria a API do bot)
        const response = await simulateBotResponse(message, bot);

        // Remover indicador de digitação
        removeTypingIndicator(typingId);

        // Adicionar resposta do bot
        addTestMessage(response, 'bot');

    } catch (error) {
        console.error('Erro ao processar mensagem de teste:', error);
        let errorMessage = '❌ Erro ao processar mensagem.';

        if (error.message) {
            errorMessage += `\n\n${error.message}`;
        }

        if (error.message && error.message.includes('404')) {
            errorMessage += '\n\n💡 Dica: Verifique se o servidor foi reiniciado após as alterações.';
        }

        addTestMessage(errorMessage, 'bot');
    }
}

function addTestMessage(message, type) {
    const container = document.getElementById('testChatMessages');

    // Remover alerta inicial se existir
    const initialAlert = container.querySelector('.alert-info');
    if (initialAlert) {
        initialAlert.remove();
    }

    const messageDiv = document.createElement('div');
    messageDiv.className = `d-flex mb-3 ${type === 'user' ? 'justify-content-end' : 'justify-content-start'}`;

    const messageContent = document.createElement('div');
    messageContent.className = `p-3 rounded ${type === 'user' ? 'bg-primary text-white' : 'bg-white border'}`;
    messageContent.style.maxWidth = '70%';
    messageContent.innerHTML = `
        <div class="d-flex align-items-start gap-2">
            ${type === 'bot' ? '<i class="fas fa-robot mt-1"></i>' : '<i class="fas fa-user mt-1"></i>'}
            <div class="flex-grow-1">
                <div style="white-space: pre-wrap; word-wrap: break-word;">${message}</div>
                <small class="d-block mt-2 opacity-75">${new Date().toLocaleTimeString('pt-BR')}</small>
            </div>
        </div>
    `;

    messageDiv.appendChild(messageContent);
    container.appendChild(messageDiv);

    // Scroll para baixo
    container.scrollTop = container.scrollHeight;
}

function addTypingIndicator() {
    const container = document.getElementById('testChatMessages');
    const typingId = 'typing-' + Date.now();

    const typingDiv = document.createElement('div');
    typingDiv.id = typingId;
    typingDiv.className = 'd-flex mb-3 justify-content-start';

    const typingContent = document.createElement('div');
    typingContent.className = 'p-3 rounded bg-white border';
    typingContent.innerHTML = `
        <div class="d-flex align-items-center gap-2">
            <i class="fas fa-robot"></i>
            <div class="typing-indicator">
                <span></span>
                <span></span>
                <span></span>
            </div>
        </div>
    `;

    typingDiv.appendChild(typingContent);
    container.appendChild(typingDiv);
    container.scrollTop = container.scrollHeight;

    return typingId;
}

function removeTypingIndicator(typingId) {
    const typingElement = document.getElementById(typingId);
    if (typingElement) {
        typingElement.remove();
    }
}

async function simulateBotResponse(message, bot) {
    // Usar o endpoint do backend que simula exatamente como o bot processaria
    try {
        console.log(`🚀 Enviando mensagem de teste para bot ${currentBotId}:`, message);

        const response = await fetch(`/api/bots/${currentBotId}/test`, {
            method: 'POST',
            headers: buildAuthHeaders(),
            body: JSON.stringify({ message: message })
        });

        console.log(`📡 Response status: ${response.status}`);
        console.log(`📡 Response ok: ${response.ok}`);

        // Ler resposta uma vez só
        const responseText = await response.text();
        console.log(`📄 Response text:`, responseText.substring(0, 200));

        if (!response.ok) {
            let errorData;
            try {
                errorData = JSON.parse(responseText);
            } catch (e) {
                console.error('❌ Erro ao parsear resposta JSON:', responseText.substring(0, 200));
                throw new Error(`Erro ${response.status}: ${responseText.substring(0, 100)}`);
            }
            throw new Error(errorData.error || `Erro ${response.status}: Erro ao processar mensagem`);
        }

        const data = JSON.parse(responseText);
        console.log(`✅ Resposta recebida:`, data);
        return data.response || data.message || 'Resposta vazia do servidor';

    } catch (error) {
        console.error('❌ Erro ao testar mensagem:', error);
        throw error;
    }
}

// Funções para Q&A
function showAddQAForm() {
    const form = document.getElementById('addQAForm');
    if (form) {
        form.style.display = 'block';
        form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function hideAddQAForm() {
    const form = document.getElementById('addQAForm');
    if (form) {
        form.style.display = 'none';
        // Limpar campos
        const questionInput = document.getElementById('qaQuestion');
        const answerInput = document.getElementById('qaAnswer');
        if (questionInput) questionInput.value = '';
        if (answerInput) answerInput.value = '';
    }
}

// Mostrar alerta
function showAlert(message, type = 'info') {
    const alertDiv = document.createElement('div');
    alertDiv.className = `alert alert-${type} alert-dismissible fade show position-fixed`;
    alertDiv.style.cssText = 'top: 20px; right: 20px; z-index: 9999; min-width: 300px;';
    alertDiv.innerHTML = `
        <i class="fas fa-${type === 'danger' ? 'exclamation-triangle' : type === 'success' ? 'check-circle' : 'info-circle'}"></i>
        ${message}
        <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
    `;

    document.body.appendChild(alertDiv);

    // Remover automaticamente após 5 segundos
    setTimeout(() => {
        if (alertDiv.parentNode) {
            alertDiv.parentNode.removeChild(alertDiv);
        }
    }, 5000);
}

// Carregar tema salvo
function loadTheme() {
    if (localStorage.getItem('darkTheme') === 'true') {
        document.body.classList.add('dark-theme');
        const themeIcon = document.getElementById('themeIcon');
        if (themeIcon) {
            themeIcon.className = 'fas fa-sun';
        }
        const themeToggleLink = document.getElementById('themeToggleLink');
        if (themeToggleLink) {
            themeToggleLink.innerHTML = '<i class="fas fa-sun"></i> Tema Claro';
        }
    }
}

// Toggle tema
function toggleTheme() {
    document.body.classList.toggle('dark-theme');
    const isDark = document.body.classList.contains('dark-theme');
    localStorage.setItem('darkTheme', isDark);

    const themeIcon = document.getElementById('themeIcon');
    if (themeIcon) {
        themeIcon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
    }

    const themeToggleLink = document.getElementById('themeToggleLink');
    if (themeToggleLink) {
        themeToggleLink.innerHTML = isDark ? '<i class="fas fa-sun"></i> Tema Claro' : '<i class="fas fa-moon"></i> Tema Escuro';
    }

    showAlert(`Tema ${isDark ? 'escuro' : 'claro'} ativado!`, 'success');
}

// Carregar informações do usuário
// Copiar número do bot para o campo de administrador
function copyBotNumberToAdmin() {
    if (!currentBotId) {
        showAlert('Nenhum bot selecionado', 'warning');
        return;
    }

    const bot = bots.find(b => b.id === currentBotId);
    if (!bot) {
        showAlert('Bot não encontrado', 'danger');
        return;
    }

    // Obter número do bot conectado
    const botNumber = bot.botNumber;
    if (!botNumber) {
        showAlert('Bot ainda não está conectado. Inicie o bot e aguarde a conexão.', 'warning');
        return;
    }

    // Preencher o campo de número do administrador
    const adminPhoneInput = document.getElementById('updateAdminPhoneNumber');
    if (adminPhoneInput) {
        adminPhoneInput.value = botNumber;
        showAlert(`Número do bot (${botNumber}) copiado para o campo de administrador!`, 'success');
    } else {
        showAlert('Campo de número do administrador não encontrado', 'danger');
    }
}

function loadUserInfo() {
    const username = localStorage.getItem('userName') || localStorage.getItem('username') || 'Admin';
    const userRole = localStorage.getItem('userRole') || 'admin';
    
    const userDisplay = document.getElementById('userDisplay');
    if (userDisplay) {
        userDisplay.textContent = username;
    }
    
    const sidebarUserName = document.getElementById('sidebarUserName');
    if (sidebarUserName) {
        sidebarUserName.textContent = username;
    }
    
    const sidebarUserRole = document.getElementById('sidebarUserRole');
    if (sidebarUserRole) {
        sidebarUserRole.textContent = userRole === 'admin' ? 'Administrador' : 'Operador';
    }
}

function toggleUserMenu() {
    const userMenu = document.getElementById('userMenu');
    if (userMenu) {
        userMenu.classList.toggle('show');
    }
}

document.addEventListener('click', function (e) {
    const userProfile = document.querySelector('.user-profile');
    const userMenu = document.getElementById('userMenu');
    if (userProfile && userMenu) {
        if (!userProfile.contains(e.target) && !userMenu.contains(e.target)) {
            userMenu.classList.remove('show');
        }
    }
});

// Logout
function logout() {
    if (confirm('Tem certeza que deseja sair?')) {
        localStorage.clear();
        showAlert('Logout realizado com sucesso!', 'success');

        setTimeout(() => {
            window.location.href = '/login';
        }, 1000);
    }
}


// Mostrar loading overlay
function showLoading(message = 'Carregando...') {
    const overlay = document.createElement('div');
    overlay.className = 'loading-overlay';
    overlay.id = 'loadingOverlay';
    overlay.innerHTML = `
        <div class="text-center text-white">
            <div class="loading-spinner mb-3"></div>
            <p>${message}</p>
        </div>
    `;
    document.body.appendChild(overlay);
}

// Esconder loading overlay
function hideLoading() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
        overlay.remove();
    }
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Utilitário: limpa backdrops e estado de modal do body
function cleanupModalBackdrops() {
    document.querySelectorAll('.modal-backdrop').forEach(b => b.remove());
    document.body.classList.remove('modal-open');
    document.body.style.removeProperty('padding-right');
}

// Adicionar animação de entrada aos cards
function animateCards() {
    const cards = document.querySelectorAll('.bot-card, .stats-card');
    cards.forEach((card, index) => {
        card.style.opacity = '0';
        card.style.transform = 'translateY(20px)';

        setTimeout(() => {
            card.style.transition = 'all 0.5s ease';
            card.style.opacity = '1';
            card.style.transform = 'translateY(0)';
        }, index * 100);
    });
}

// Inicializar animações quando a página carregar
document.addEventListener('DOMContentLoaded', function () {
    setTimeout(animateCards, 500);
    // Limpeza de backdrops órfãos ao fechar o modal
    const manageModal = document.getElementById('manageBotModal');
    if (manageModal) {
        manageModal.addEventListener('hidden.bs.modal', () => {
            cleanupModalBackdrops();
            // Limpar QR code quando fechar o modal para evitar resíduos
            const qrImage = document.getElementById('qrCodeImage');
            const qrLoading = document.getElementById('qrCodeLoading');
            const qrRow = document.getElementById('qrCodeRow');
            if (qrImage) {
                qrImage.src = '';
                qrImage.style.display = 'none';
                qrImage.removeAttribute('src');
            }
            if (qrLoading) {
                qrLoading.style.display = 'block';
            }
            if (qrRow) {
                qrRow.style.display = 'none';
            }
        });
    }
});

// Sidebar Functions

function toggleUserMenu() {
    const userMenu = document.getElementById('userMenu');
    userMenu.classList.toggle('show');
}

function showSection(section) {
    // Esconder todas as seções
    const sections = ['dashboardSection', 'notificacoesSection'];
    sections.forEach(s => {
        const el = document.getElementById(s);
        if (el) el.style.display = 'none';
    });

    // Remover active de todos os links
    document.querySelectorAll('.sidebar-menu .nav-link').forEach(link => {
        link.classList.remove('active');
    });

    // Adicionar active ao link clicado (se houver evento)
    if (event && event.target) {
        const link = event.target.closest('.nav-link');
        if (link) link.classList.add('active');
    }

    const titles = {
        'dashboard': 'Dashboard',
        'analytics': 'Analytics',
        'settings': 'Configurações',
        'help': 'Ajuda',
        'profile': 'Meu Perfil'
    };

    pageTitle.textContent = titles[section] || 'Dashboard';

    // Fechar menu do usuário se estiver aberto
    const userMenu = document.getElementById('userMenu');
    if (userMenu) userMenu.classList.remove('show');
}

// Carregar estado da sidebar

// Fechar menu do usuário ao clicar fora
document.addEventListener('click', function (event) {
    const userMenu = document.getElementById('userMenu');
    const userProfile = document.querySelector('.user-profile');

    if (!userProfile.contains(event.target)) {
        userMenu.classList.remove('show');
    }
});

// Sistema de filtros
let filteredBots = [];

// Filtrar bots
function filterBots() {
    const searchElement = document.getElementById('searchBots');
    const statusElement = document.getElementById('statusFilter');
    const modelElement = document.getElementById('modelFilter');

    // Se os elementos não existem, não fazer nada
    if (!searchElement || !statusElement || !modelElement) {
        return;
    }

    const searchTerm = searchElement.value.toLowerCase();
    const statusFilter = statusElement.value;
    const modelFilter = modelElement.value;

    console.log('🔍 Filtrando bots:', { searchTerm, statusFilter, modelFilter });

    filteredBots = bots.filter(bot => {
        const matchesSearch = bot.name && bot.name.toLowerCase().includes(searchTerm);
        const matchesStatus = !statusFilter || bot.status === statusFilter;
        const matchesModel = !modelFilter || bot.model === modelFilter;

        return matchesSearch && matchesStatus && matchesModel;
    });

    console.log('📊 Bots filtrados:', filteredBots.length, 'de', bots.length);
    renderBotsList();
}

// Limpar filtros
function clearFilters() {
    const searchElement = document.getElementById('searchBots');
    const statusElement = document.getElementById('statusFilter');
    const modelElement = document.getElementById('modelFilter');

    // Se os elementos não existem, não fazer nada
    if (!searchElement || !statusElement || !modelElement) {
        return;
    }

    searchElement.value = '';
    statusElement.value = '';
    modelElement.value = '';

    filteredBots = [...bots];
    renderBotsList();
    console.log('🧹 Filtros limpos');
}

// --- Funções de Notificações (Admin) ---

// --- Funções de Notificações (Admin Redesenhadas) ---

let notifEditor = null;
let currentNotifId = null;
let allNotifications = [];
let filteredNotificationsList = [];

// Inicializar Quill
function initNotifEditor() {
    if (notifEditor) return;

    notifEditor = new Quill('#notifEditor', {
        theme: 'snow',
        modules: {
            toolbar: [
                [{ 'header': [1, 2, 3, false] }],
                ['bold', 'italic', 'underline', 'strike'],
                [{ 'align': [] }],
                [{ 'list': 'ordered' }, { 'list': 'bullet' }],
                ['clean']
            ]
        }
    });

    // Auto-save feedback logic (simulated)
    notifEditor.on('text-change', function () {
        const saveStatus = document.getElementById('saveStatus');
        if (saveStatus) {
            saveStatus.style.display = 'inline';
            setTimeout(() => {
                saveStatus.style.display = 'none';
            }, 2000);
        }
    });
}

// Carregar bots para o select de notificações
function loadBotsForNotif() {
    const select = document.getElementById('notifBotSelect');
    if (!select) return;

    select.innerHTML = '<option value="">Selecione um bot para buscar regras e realizar o envio...</option>';

    // Adicionar todos os bots à lista para que o usuário possa selecionar de qual mandar
    bots.forEach(bot => {
        const option = document.createElement('option');
        option.value = bot.id;
        const statusText = bot.status === 'running' ? '🟢 Ativo' : '🔴 Parado';
        option.textContent = `${bot.name} (${bot.model}) - ${statusText}`;
        select.appendChild(option);
    });
}

// Abrir modal de criação
function openCreateNotifModal() {
    currentNotifId = null;
    document.getElementById('notifModalTitle').textContent = 'Criar notificação';
    document.getElementById('saveNotifBtn').textContent = 'Enviar Notificação';

    // Limpar campos
    document.getElementById('notifTitleInput').value = '';
    document.getElementById('aiInstructions').value = '';

    if (!notifEditor) initNotifEditor();
    notifEditor.setContents([]);

    // Conteúdo inicial (Cabeçalho oficial)
    const headerContent = `
        <div style="text-align: center;">
            <strong>Condômino Residencial Cecilia Nitz</strong><br>
            CNPJ: 24.303.965/0001-11<br>
            Av. Fioravanti Rossi - 2389 - MARTINELLI<br>
            Colatina - Espírito Santo (ES)
        </div>
        <hr>
    `;
    notifEditor.clipboard.dangerouslyPasteHTML(headerContent);

    const modal = new bootstrap.Modal(document.getElementById('notifModal'));
    loadBotsForNotif();
    if (currentBotId) {
        document.getElementById('notifBotSelect').value = currentBotId;
    }
    modal.show();
}

// Carregar usuários para o select de notificações
async function loadUsersForNotif() {
    try {
        const response = await fetch('/api/users', {
            headers: buildAuthHeaders()
        });
        if (response.ok) {
            const users = await response.json();
            const select = document.getElementById('notifUserSelect');
            if (!select) return;

            select.innerHTML = '<option value="">Selecione um morador...</option>';
            // Apenas usuários ativos e não admins
            const commonUsers = users.filter(u => u.role !== 'admin' && u.isActive);

            commonUsers.forEach(user => {
                const option = document.createElement('option');
                option.value = user.id;
                const aptoStr = user.apartmentNumber ? `Unidade: ${user.apartmentNumber}` : 'Sem Unidade';
                option.textContent = `${user.name} (${aptoStr})`;
                select.appendChild(option);
            });
        }
    } catch (error) {
        console.error('Erro ao carregar usuários:', error);
    }
}

// Listar todas as notificações
async function loadAllNotifications() {
    try {
        const response = await fetch('/api/notifications/all', {
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            allNotifications = await response.json();
            filteredNotificationsList = [...allNotifications];
            renderNotificationsList();
        }
    } catch (error) {
        console.error('Erro ao carregar histórico:', error);
    }
}

// Renderizar lista na tabela
function renderNotificationsList() {
    const tbody = document.getElementById('notificationsListTable');
    const noNotif = document.getElementById('noNotifications');

    if (!tbody) return;

    if (filteredNotificationsList.length === 0) {
        tbody.innerHTML = '';
        noNotif.classList.remove('d-none');
        return;
    }

    noNotif.classList.add('d-none');

    tbody.innerHTML = filteredNotificationsList.map(n => `
        <tr>
            <td class="ps-4"><input type="checkbox"></td>
            <td>
                <div class="fw-bold">${n.unit || '---'}</div>
                <small class="text-muted">${n.userName || 'Desconhecido'}</small>
            </td>
            <td>
                <span class="badge ${getNotifBadgeClass(n.type)}">${n.type || 'Informativo'}</span>
            </td>
            <td>
                <div>${new Date(n.updatedAt || n.createdAt).toLocaleDateString()}</div>
                <small class="text-muted">${new Date(n.updatedAt || n.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
            </td>
            <td class="notif-occurrence-cell">
                <div class="notif-occurrence-text" id="text-${n.id}">
                    <strong>${escapeHtml(n.title)}:</strong> ${stripHtml(n.message)}
                </div>
                <button class="btn-toggle-view" onclick="toggleNotifExpansion('${n.id}')">ver mais</button>
            </td>
            <td class="text-end pe-4">
                <div class="d-flex justify-content-end gap-2">
                    <button class="btn btn-sm btn-outline-primary" onclick="editNotification('${n.id}')" title="Editar">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-secondary" onclick="printNotificationDirectly('${btoa(unescape(encodeURIComponent(JSON.stringify(n))))}')" title="Imprimir">
                        <i class="fas fa-print"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger" onclick="deleteNotificationHistory('${n.id}')" title="Excluir">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
}

function getNotifBadgeClass(type) {
    switch (type) {
        case 'Advertência': return 'bg-warning text-dark';
        case 'Multa': return 'bg-danger';
        case 'Aviso': return 'bg-info text-dark';
        default: return 'bg-secondary';
    }
}

function stripHtml(html) {
    const tmp = document.createElement("DIV");
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || "";
}

function toggleNotifExpansion(id) {
    const el = document.getElementById(`text-${id}`);
    const btn = el.nextElementSibling;
    el.classList.toggle('expanded');
    btn.textContent = el.classList.contains('expanded') ? 'ver menos' : 'ver mais';
}

// Salvar/Enviar
async function saveNotification() {
    const userId = document.getElementById('notifUserSelect').value;
    const type = document.getElementById('notifTypeSelect').value;
    const title = document.getElementById('notifTitleInput').value.trim();
    const botId = document.getElementById('notifBotSelect').value;
    const message = notifEditor.root.innerHTML;

    if (!userId || !title || !message || !botId) {
        showAlert('Preencha os campos obrigatórios no formulário, incluindo o Bot de Envio.', 'warning');
        return;
    }

    const payload = { userId, type, title, message, botId };

    try {
        let response;
        if (currentNotifId) {
            response = await fetch(`/api/notifications/${currentNotifId}`, {
                method: 'PUT',
                headers: buildAuthHeaders(),
                body: JSON.stringify(payload)
            });
        } else {
            response = await fetch('/api/notifications', {
                method: 'POST',
                headers: buildAuthHeaders(),
                body: JSON.stringify(payload)
            });
        }

        if (response.ok) {
            showAlert(currentNotifId ? 'Notificação atualizada!' : 'Notificação enviada!', 'success');
            bootstrap.Modal.getInstance(document.getElementById('notifModal')).hide();
            loadAllNotifications();
        } else {
            const error = await response.json();
            showAlert(error.error || 'Erro ao salvar', 'danger');
        }
    } catch (error) {
        console.error('Erro ao salvar notificação:', error);
    }
}

// Gerar com IA
async function generateNotifWithAI() {
    const instructions = document.getElementById('aiInstructions').value.trim();
    if (!instructions) {
        showAlert('Digite algumas instruções para a IA.', 'warning');
        return;
    }

    const botId = document.getElementById('notifBotSelect').value;
    if (!botId) {
        showAlert('Por favor, selecione qual bot será usado como conhecimento e envio.', 'warning');
        return;
    }

    const select = document.getElementById('notifUserSelect');
    const unitInfo = select.options[select.selectedIndex]?.text || '';
    const previousContent = notifEditor.root.innerHTML;

    showLoading('IA trabalhando...');

    try {
        const response = await fetch('/api/notifications/generate', {
            method: 'POST',
            headers: buildAuthHeaders(),
            body: JSON.stringify({ instructions, unitInfo, previousContent, botId })
        });

        hideLoading();

        if (response.ok) {
            const data = await response.json();
            notifEditor.clipboard.dangerouslyPasteHTML(data.content);
            // Mudar para a aba de Notificação para mostrar o resultado
            const notifTab = new bootstrap.Tab(document.getElementById('notif-tab'));
            notifTab.show();
        } else {
            const error = await response.json();
            showAlert(error.error || 'Erro na IA', 'danger');
        }
    } catch (error) {
        hideLoading();
        console.error('Erro IA:', error);
    }
}

// Editar
function editNotification(id) {
    const n = allNotifications.find(x => x.id === id);
    if (!n) return;

    currentNotifId = id;
    document.getElementById('notifModalTitle').textContent = 'Editar notificação';
    document.getElementById('saveNotifBtn').textContent = 'Salvar Alterações';

    document.getElementById('notifUserSelect').value = n.userId;
    document.getElementById('notifTypeSelect').value = n.type || 'Informativo';
    document.getElementById('notifTitleInput').value = n.title;

    if (!notifEditor) initNotifEditor();
    notifEditor.clipboard.dangerouslyPasteHTML(n.message);

    const modal = new bootstrap.Modal(document.getElementById('notifModal'));
    loadBotsForNotif();
    modal.show();
}

// Filtrar
function filterNotifications() {
    const term = document.getElementById('searchNotif').value.toLowerCase();
    filteredNotificationsList = allNotifications.filter(n =>
        (n.userName && n.userName.toLowerCase().includes(term)) ||
        (n.unit && n.unit.toLowerCase().includes(term)) ||
        (n.title && n.title.toLowerCase().includes(term)) ||
        (n.message && n.message.toLowerCase().includes(term))
    );
    renderNotificationsList();
}

function toggleNotifFilters() {
    // Implementar filtros avançados se necessário
    showAlert('Filtros avançados em breve!', 'info');
}

// Deletar do histórico
async function deleteNotificationHistory(id) {
    if (!confirm('Excluir esta notificação definitivamente?')) return;

    try {
        const response = await fetch(`/api/notifications/${id}`, {
            method: 'DELETE',
            headers: buildAuthHeaders()
        });

        if (response.ok) {
            loadAllNotifications();
            showAlert('Notificação excluída', 'success');
        }
    } catch (error) {
        console.error('Erro ao excluir:', error);
    }
}

// Função de impressão unificada (Atualizada para HTML)
function printNotificationDirectly(encodedData) {
    try {
        const n = JSON.parse(decodeURIComponent(escape(atob(encodedData))));
        const printWindow = window.open('', '_blank');
        const date = new Date(n.createdAt).toLocaleDateString('pt-BR');

        printWindow.document.write(`
            <html>
            <head>
                <title>Notificação - ${n.title}</title>
                <style>
                    * { box-sizing: border-box; }
                    body { font-family: 'Times New Roman', Times, serif; padding: 30px; margin: 0; color: #000; line-height: 1.5; background: #f0f0f0; }
                    .page { 
                        background: white; 
                        width: 210mm; 
                        height: 297mm; /* Fixo para exatamente 1 folha */
                        padding: 20mm; 
                        margin: 0 auto; 
                        box-shadow: 0 0 10px rgba(0,0,0,0.1); 
                        display: flex;
                        flex-direction: column;
                        overflow: hidden; /* Corta o que passar de uma página */
                    }
                    .print-btn { position: fixed; top: 20px; right: 20px; background: #2563eb; color: white; padding: 10px 20px; border: none; border-radius: 5px; cursor: pointer; z-index: 100; }
                    
                    /* flex-grow para ocupar o espaço do meio (e encolher o texto se for longo) */
                    .content-area { 
                        flex-grow: 1; 
                        font-size: 15px; 
                        text-align: justify; 
                        overflow: hidden;
                    }
                    /* Ajustar os parágrafos dentro da notificação para ter menos espaçamento */
                    .content-area p {
                        margin-bottom: 6px; 
                        margin-top: 6px;
                        line-height: 1.25; 
                    }
                    /* Caso a advertência tenha listas ou quebras, tentar compactá-las também */
                    .content-area br {
                        content: "";
                        display: block;
                        margin-bottom: 4px;
                    }
                    .content-area ul, .content-area ol {
                        margin-top: 5px;
                        margin-bottom: 5px;
                    }
                    /* Redimensionar o texto dinâmico para garantir que caiba */
                    .content-area * {
                        max-width: 100%;
                    }

                    .footer { 
                        margin-top: 10px; /* Reduz espaço entre conteúdo e rodapé */
                        text-align: right; 
                        font-style: italic; 
                        flex-shrink: 0;
                    }
                    
                    @media print { 
                        @page { margin: 0; size: A4; }
                        .print-btn { display: none; } 
                        body { background: white; padding: 0; }
                        .page { 
                            margin: 0; 
                            padding: 20mm; 
                            box-shadow: none; 
                            width: 210mm; 
                            height: 297mm; 
                            border: none; 
                        }
                    }
                </style>
            </head>
            <body>
                <button class="print-btn" onclick="window.print()">Imprimir Notificação</button>
                <div class="page">
                    <div class="content-area">
                        ${n.message}
                    </div>
                    <div class="footer">
                        Colatina/ES, ${date}<br><br>
                        __________________________________________<br>
                        Administração / Portaria
                    </div>
                </div>
            </body>
            </html>
        `);
        printWindow.document.close();
    } catch (e) {
        console.error('Erro ao preparar impressão:', e);
        showAlert('Erro ao gerar visualização', 'danger');
    }
}


// Atualizar renderBotsList para usar filteredBots
function renderBotsList() {
    const container = document.getElementById('botsList');
    if (!container) return; // Se não existe o container, não fazer nada

    // Verificar se os elementos de filtro existem antes de acessá-los
    const searchElement = document.getElementById('searchBots');
    const statusElement = document.getElementById('statusFilter');
    const modelElement = document.getElementById('modelFilter');

    const hasFilters = (searchElement && searchElement.value) ||
        (statusElement && statusElement.value) ||
        (modelElement && modelElement.value);

    const botsToRender = hasFilters ? filteredBots : bots;

    if (botsToRender.length === 0) {
        container.innerHTML = `
            <div class="col-12">
                <div class="empty-state">
                    <i class="fas fa-robot"></i>
                    <h5>Nenhum bot encontrado</h5>
                    <p>Não há bots que correspondam aos filtros aplicados</p>
                </div>
            </div>
        `;
        return;
    }

    container.innerHTML = botsToRender.map(bot => `
        <div class="col-md-4 mb-3">
            <div class="card bot-card">
                <div class="card-body">
                    <div class="d-flex justify-content-between align-items-start mb-2">
                        <h6 class="card-title">${bot.name}</h6>
                        <span class="badge ${bot.status === 'running' ? 'bg-success' : 'bg-danger'}">
                            ${bot.status === 'running' ? 'Ativo' : 'Parado'}
                        </span>
                    </div>
                    <p class="card-text text-muted small">
                        <i class="fas fa-brain"></i> ${bot.model || 'gpt-3.5-turbo'}<br>
                        <i class="fas fa-key"></i> ${bot.openaiApiKey && bot.openaiApiKey !== 'sua_api_key_aqui' ? 'IA Configurada' : 'IA Não Configurada'}<br>
                        ${bot.botNumber ? `<i class="fas fa-phone"></i> ${bot.botNumber}<br>` : '<i class="fas fa-phone"></i> Não conectado<br>'}
                        <i class="fas fa-clock"></i> ${bot.lastActivity ? new Date(bot.lastActivity).toLocaleString() : 'Nunca'}
                        ${bot.createdBy ? `<br><i class="fas fa-user"></i> Criado por: ${bot.createdBy.name}` : ''}
                    </p>
                    <div class="d-flex gap-2">
                        <button class="btn btn-primary btn-sm" onclick="manageBot('${bot.id}')">
                            <i class="fas fa-cog"></i> Gerenciar
                        </button>
                        ${bot.status === 'running' ?
            `<button class="btn btn-danger btn-sm" onclick="stopBot('${bot.id}')">
                                <i class="fas fa-stop"></i> Parar
                            </button>` :
            `<button class="btn btn-success btn-sm" onclick="startBot('${bot.id}')">
                                <i class="fas fa-play"></i> Iniciar
                            </button>`
        }
                    </div>
                </div>
            </div>
        </div>
    `).join('');
}
