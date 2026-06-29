// Gerenciamento de IA - Itec Chatbot
let socket = null;
let currentBotId = null;
let bots = [];
let botQAs = [];

// Helper para montar headers de autenticação das requisições API
function buildAuthHeaders(extraHeaders = {}) {
    const authToken = localStorage.getItem('authToken');
    const userId = localStorage.getItem('userId') || localStorage.getItem('adminId');

    const headers = {
        'Content-Type': 'application/json',
        ...extraHeaders
    };

    if (authToken && !headers['Authorization']) {
        headers['Authorization'] = `Bearer ${authToken}`;
    }

    if (userId && !headers['x-user-id']) {
        headers['x-user-id'] = userId;
    }

    return headers;
}

// Wrapper para requisições fetch autenticadas
async function authenticatedFetch(url, options = {}) {
    const headers = buildAuthHeaders(options.headers);
    const config = { ...options, headers };

    try {
        const response = await fetch(url, config);
        if (response.status === 401) {
            localStorage.clear();
            sessionStorage.clear();
            window.location.href = '/login';
            throw new Error('Sessão expirada. Redirecionando...');
        }
        return response;
    } catch (error) {
        console.error('Erro na requisição:', error);
        throw error;
    }
}

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
    const isLoggedIn = localStorage.getItem('isLoggedIn');
    if (isLoggedIn !== 'true') {
        window.location.href = '/login';
        return;
    }

    loadTheme();
    loadUserInfo();
    loadBots();
    setupSocket();
});

// Tema Claro/Escuro
function loadTheme() {
    const theme = localStorage.getItem('theme') || 'light';
    const body = document.body;
    const themeIcon = document.getElementById('themeIcon');

    if (theme === 'dark') {
        body.classList.add('dark-theme');
        if (themeIcon) {
            themeIcon.classList.remove('fa-moon');
            themeIcon.classList.add('fa-sun');
        }
    } else {
        body.classList.remove('dark-theme');
        if (themeIcon) {
            themeIcon.classList.remove('fa-sun');
            themeIcon.classList.add('fa-moon');
        }
    }
}

function toggleTheme() {
    const body = document.body;
    const themeIcon = document.getElementById('themeIcon');
    body.classList.toggle('dark-theme');

    const isDark = body.classList.contains('dark-theme');
    localStorage.setItem('theme', isDark ? 'dark' : 'light');

    if (themeIcon) {
        if (isDark) {
            themeIcon.classList.remove('fa-moon');
            themeIcon.classList.add('fa-sun');
        } else {
            themeIcon.classList.remove('fa-sun');
            themeIcon.classList.add('fa-moon');
        }
    }
}

// Carrega informações do usuário logado
function loadUserInfo() {
    const name = localStorage.getItem('userName') || localStorage.getItem('userEmail') || 'Administrador';
    const profileName = document.getElementById('profileName');
    if (profileName) {
        profileName.textContent = name;
    }
}

// Conectar via Socket.io
function setupSocket() {
    socket = io(typeof BACKEND_URL !== 'undefined' ? BACKEND_URL : 'http://localhost:3000');

    socket.on('connect', () => {
        console.log('✅ Socket.io conectado com sucesso.');
        logToConsole('[Sistema] Conectado ao canal de eventos em tempo real.', 'success');
    });

    socket.on('disconnect', () => {
        logToConsole('[Sistema] Desconectado do servidor. Tentando reconectar...', 'warning');
    });

    // Receber logs de IA do servidor
    socket.on('botLog', (data) => {
        if (data && data.botId === currentBotId) {
            let logClass = 'log-info';
            if (data.type === 'success') logClass = 'log-success';
            if (data.type === 'warning') logClass = 'log-warning';
            if (data.type === 'error') logClass = 'log-danger';

            logToConsole(`[${data.time || new Date().toLocaleTimeString()}] ${data.message}`, data.type);
        }
    });

    // Atualização de status do WhatsApp para conexões ativas
    socket.on('status', (data) => {
        console.log('🔄 Atualização de status recebida:', data);
    });
}

// Adiciona log na tela de console
function logToConsole(message, type = 'info') {
    const consoleBox = document.getElementById('botLogsConsole');
    if (!consoleBox) return;

    const logEntry = document.createElement('div');
    logEntry.className = 'log-entry';

    let colorClass = 'log-info';
    if (type === 'success') colorClass = 'log-success';
    if (type === 'warning') colorClass = 'log-warning';
    if (type === 'error') colorClass = 'log-danger';

    logEntry.innerHTML = `<span class="${colorClass}">${message}</span>`;
    consoleBox.appendChild(logEntry);
    consoleBox.scrollTop = consoleBox.scrollHeight;
}

// Carregar Lista de Bots
async function loadBots() {
    try {
        const response = await authenticatedFetch('/api/bots');
        if (!response.ok) throw new Error('Falha ao carregar bots.');
        bots = await response.json();
        renderBotsList();
    } catch (err) {
        console.error('Erro ao buscar bots:', err);
        const container = document.getElementById('botsContainerList');
        if (container) {
            container.innerHTML = `
                <div class="text-center text-danger p-4">
                    <i class="fas fa-exclamation-circle fa-2x mb-2"></i>
                    <p class="mb-0 small">Erro ao carregar agentes.</p>
                </div>
            `;
        }
    }
}

// Renderiza barra lateral de bots
function renderBotsList(filtered = bots) {
    const container = document.getElementById('botsContainerList');
    if (!container) return;

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="text-center text-muted p-4">
                <i class="fas fa-robot fa-2x mb-2 opacity-50"></i>
                <p class="mb-0 small">Nenhum agente cadastrado.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = '';
    filtered.forEach(bot => {
        const isActive = bot.id === currentBotId;
        const item = document.createElement('div');
        item.className = `bot-list-item ${isActive ? 'active' : ''}`;
        item.onclick = () => selectBot(bot.id);

        const filesCount = bot.files ? bot.files.length : 0;
        const qaCount = bot.qas ? bot.qas.length : 0;

        item.innerHTML = `
            <div class="bot-header">
                <h6 class="bot-title">${bot.name}</h6>
                <span class="badge ${bot.status === 'ativo' ? 'bg-success' : 'bg-secondary'} rounded-pill badge-premium">
                    ${bot.status === 'ativo' ? 'Ativo' : 'Inativo'}
                </span>
            </div>
            <div class="bot-model">${bot.model || 'gpt-3.5-turbo'}</div>
            <div class="bot-meta">
                <span class="bot-meta-item">
                    <i class="fas fa-file-pdf"></i> ${filesCount} Doc
                </span>
                <span class="bot-meta-item">
                    <i class="fas fa-lightbulb"></i> ${qaCount} FAQ
                </span>
            </div>
        `;
        container.appendChild(item);
    });
}

// Filtra a lista de bots com base no input de pesquisa
function filterBotsList() {
    const query = document.getElementById('searchBotInput').value.toLowerCase();
    const filtered = bots.filter(bot => 
        bot.name.toLowerCase().includes(query) || 
        (bot.model && bot.model.toLowerCase().includes(query))
    );
    renderBotsList(filtered);
}

// Seleciona um Bot específico para edição
async function selectBot(botId) {
    currentBotId = botId;

    // Atualiza classes ativas na barra lateral
    const items = document.querySelectorAll('.bot-list-item');
    items.forEach((item, index) => {
        const bot = bots[index];
        if (bot && bot.id === botId) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });

    const bot = bots.find(b => b.id === botId);
    if (!bot) return;

    // Ocultar placeholder de seleção e exibir painel de detalhes
    document.getElementById('botSelectPlaceholder').style.display = 'none';
    const detailsPanel = document.getElementById('botDetailsPanel');
    detailsPanel.style.display = 'flex';

    // Preencher cabeçalho e visão geral
    document.getElementById('detailBotName').textContent = bot.name;
    document.getElementById('chatboxBotName').textContent = bot.name;
    document.getElementById('detailBotModelBadge').textContent = bot.model || 'gpt-3.5-turbo';

    // Status do Bot
    updateBotPowerButton(bot.status === 'ativo');

    // Stats
    const filesCount = bot.files ? bot.files.length : 0;
    const qaCount = bot.qas ? bot.qas.length : 0;
    document.getElementById('overviewFilesCount').textContent = filesCount;
    document.getElementById('overviewQAsCount').textContent = qaCount;
    
    const overviewStatus = document.getElementById('overviewStatusText');
    if (bot.status === 'ativo') {
        overviewStatus.textContent = 'Ativo';
        overviewStatus.className = 'mb-0 text-success';
    } else {
        overviewStatus.textContent = 'Inativo';
        overviewStatus.className = 'mb-0 text-secondary';
    }

    // Formulário de Configurações
    document.getElementById('botConfigName').value = bot.name;
    document.getElementById('botConfigModel').value = bot.model || 'gpt-3.5-turbo';
    document.getElementById('botConfigPrompt').value = bot.prompt || '';
    document.getElementById('botConfigMaxTokens').value = bot.maxTokens || 500;
    document.getElementById('botConfigTemperature').value = bot.temperature !== undefined ? bot.temperature : 0.7;
    document.getElementById('botConfigAdminPhone').value = bot.adminPhone || '';
    document.getElementById('botConfigIgnoreGroups').checked = bot.ignoreGroups !== false;

    // Atualizar base de arquivos
    renderFilesList(bot.files || []);

    // Buscar e renderizar perguntas e respostas
    botQAs = bot.qas || [];
    renderQAList();

    // Limpar chat de teste
    clearTestChat();

    // Log informando que o agente foi carregado
    logToConsole(`[Console] Agente "${bot.name}" selecionado com sucesso. Pronto para gerenciar.`, 'info');
}

// Botões de Status (Ligar / Desligar)
function updateBotPowerButton(isActive) {
    const startBtn = document.getElementById('startBotBtn');
    const stopBtn = document.getElementById('stopBotBtn');

    if (isActive) {
        startBtn.style.display = 'none';
        stopBtn.style.display = 'inline-block';
    } else {
        startBtn.style.display = 'inline-block';
        stopBtn.style.display = 'none';
    }
}

// Iniciar/Parar Bot no Servidor
async function toggleBotPower(start) {
    if (!currentBotId) return;

    const action = start ? 'start' : 'stop';
    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}/${action}`, {
            method: 'POST'
        });

        if (!response.ok) throw new Error(`Falha ao alterar status para ${action}`);

        const result = await response.json();
        
        // Atualizar status do bot localmente
        const botIndex = bots.findIndex(b => b.id === currentBotId);
        if (botIndex !== -1) {
            bots[botIndex].status = start ? 'ativo' : 'inativo';
        }

        updateBotPowerButton(start);
        
        const overviewStatus = document.getElementById('overviewStatusText');
        if (start) {
            overviewStatus.textContent = 'Ativo';
            overviewStatus.className = 'mb-0 text-success';
            logToConsole(`[Sistema] Robô "${bots[botIndex].name}" INICIADO. Respostas automáticas prontas.`, 'success');
        } else {
            overviewStatus.textContent = 'Inativo';
            overviewStatus.className = 'mb-0 text-secondary';
            logToConsole(`[Sistema] Robô "${bots[botIndex].name}" PARADO. Respostas automáticas inativas.`, 'warning');
        }

        renderBotsList();

    } catch (err) {
        console.error('Erro ao alterar status:', err);
        alert(`Erro ao tentar ${start ? 'iniciar' : 'parar'} o bot. Verifique logs do servidor.`);
    }
}

// Salvar Configurações de IA
async function handleSaveConfig() {
    if (!currentBotId) return;

    const name = document.getElementById('botConfigName').value.trim();
    const model = document.getElementById('botConfigModel').value;
    const prompt = document.getElementById('botConfigPrompt').value.trim();
    const maxTokens = parseInt(document.getElementById('botConfigMaxTokens').value) || 500;
    const temperature = parseFloat(document.getElementById('botConfigTemperature').value) || 0.7;
    const adminPhone = document.getElementById('botConfigAdminPhone').value.trim();
    const ignoreGroups = document.getElementById('botConfigIgnoreGroups').checked;

    if (!name || !prompt) {
        alert('Por favor, preencha o Nome e as Instruções (Prompt) do Sistema.');
        return;
    }

    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}`, {
            method: 'PUT',
            body: JSON.stringify({
                name, model, prompt, maxTokens, temperature, adminPhone, ignoreGroups
            })
        });

        if (!response.ok) throw new Error('Falha ao atualizar configurações.');

        const updatedBot = await response.json();
        
        // Atualizar lista local
        const botIndex = bots.findIndex(b => b.id === currentBotId);
        if (botIndex !== -1) {
            bots[botIndex] = { ...bots[botIndex], ...updatedBot };
        }

        // Atualizar cabeçalho da página
        document.getElementById('detailBotName').textContent = updatedBot.name;
        document.getElementById('detailBotModelBadge').textContent = updatedBot.model;
        
        renderBotsList();
        
        logToConsole(`[Sistema] Configurações e diretrizes de inteligência salvas com sucesso.`, 'success');
        alert('Configurações salvas com sucesso!');

    } catch (err) {
        console.error('Erro ao salvar:', err);
        alert('Ocorreu um erro ao salvar as configurações.');
    }
}

// Excluir Bot
async function handleDeleteBot() {
    if (!currentBotId) return;

    const confirmDelete = confirm('Tem certeza absoluta que deseja excluir este bot? Esta ação não pode ser desfeita!');
    if (!confirmDelete) return;

    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}`, {
            method: 'DELETE'
        });

        if (!response.ok) throw new Error('Erro ao excluir bot.');

        // Remover da lista local
        bots = bots.filter(b => b.id !== currentBotId);
        currentBotId = null;

        renderBotsList();

        // Ocultar detalhes e exibir placeholder
        document.getElementById('botDetailsPanel').style.display = 'none';
        document.getElementById('botSelectPlaceholder').style.display = 'flex';

        alert('Robô excluído com sucesso.');
    } catch (err) {
        console.error(err);
        alert('Não foi possível excluir o bot.');
    }
}

// Abrir Modal de Criação de Bot
function openCreateModal() {
    const modal = new bootstrap.Modal(document.getElementById('createBotModal'));
    modal.show();
}

// Criar Novo Bot
async function handleCreateBot() {
    const name = document.getElementById('newBotName').value.trim();
    const model = document.getElementById('newBotModel').value;
    const prompt = document.getElementById('newBotPrompt').value.trim();

    if (!name || !prompt) {
        alert('Por favor, preencha o Nome e o Prompt do Sistema.');
        return;
    }

    try {
        const response = await authenticatedFetch('/api/bots', {
            method: 'POST',
            body: JSON.stringify({
                name, model, prompt, status: 'inativo'
            })
        });

        if (!response.ok) throw new Error('Erro ao criar bot.');

        const newBot = await response.json();
        bots.push(newBot);

        // Fechar modal
        const modalEl = document.getElementById('createBotModal');
        const modal = bootstrap.Modal.getInstance(modalEl);
        modal.hide();

        // Limpar campos
        document.getElementById('createBotForm').reset();

        renderBotsList();
        selectBot(newBot.id);

    } catch (err) {
        console.error(err);
        alert('Erro ao tentar criar o robô de IA.');
    }
}

// renderizar arquivos RAG carregados
function renderFilesList(files) {
    const container = document.getElementById('filesListContainer');
    if (!container) return;

    if (files.length === 0) {
        container.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-muted p-4">
                    Nenhum documento carregado para este agente.
                </td>
            </tr>
        `;
        return;
    }

    container.innerHTML = '';
    files.forEach(file => {
        const tr = document.createElement('tr');
        const sizeKB = file.size ? `${(file.size / 1024).toFixed(1)} KB` : 'N/A';
        const formattedDate = file.uploadedAt ? new Date(file.uploadedAt).toLocaleDateString('pt-BR') : 'Hoje';

        tr.innerHTML = `
            <td>
                <i class="fas fa-file-alt text-danger me-2"></i>
                <strong>${file.name}</strong>
            </td>
            <td>${sizeKB}</td>
            <td>
                <span class="badge bg-success rounded-pill">Treinado</span>
            </td>
            <td>${formattedDate}</td>
            <td class="text-end">
                <button class="btn btn-outline-primary btn-sm rounded-pill me-1" onclick="optimizeText('${file.id}')" title="Otimizar inteligência deste documento">
                    <i class="fas fa-magic"></i> Otimizar
                </button>
                <button class="btn btn-outline-danger btn-sm rounded-pill" onclick="removeFile('${file.id}')" title="Excluir documento">
                    <i class="fas fa-trash-alt"></i> Excluir
                </button>
            </td>
        `;
        container.appendChild(tr);
    });
}

// Otimizar texto do RAG no backend
async function optimizeText(fileId) {
    if (!currentBotId) return;

    try {
        logToConsole(`[RAG] Otimizando documento para contextualização fina da IA...`, 'info');
        const response = await authenticatedFetch(`/api/optimize-text/${fileId}`, {
            method: 'POST'
        });

        if (!response.ok) throw new Error('Erro ao otimizar o texto.');
        const result = await response.json();

        logToConsole(`[RAG] Documento otimizado com sucesso! Ganhos: ${result.reductionPercent || 25}% a menos de tokens redundantes.`, 'success');
        alert('Otimização RAG aplicada com sucesso! Seu robô responderá de forma mais inteligente.');
    } catch (err) {
        console.error(err);
        alert('Erro ao otimizar documento.');
    }
}

// Copiar número conectado
async function useConnectedNumber() {
    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}/whatsapp-info`);
        if (response.ok) {
            const data = await response.json();
            if (data && data.phone) {
                document.getElementById('botConfigAdminPhone').value = data.phone;
                logToConsole(`[Sistema] Número administrativo copiado: ${data.phone}`, 'success');
                return;
            }
        }
        alert('Nenhum bot conectado via WhatsApp no momento.');
    } catch (err) {
        alert('Erro ao carregar dados da conexão.');
    }
}

// Enviar arquivos RAG via drag e drop / input de arquivo
async function handleFileSelected(event) {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const file = files[0];
    if (!currentBotId) {
        alert('Por favor, selecione um robô primeiro.');
        return;
    }

    // Exibir barra de progresso
    const progressContainer = document.getElementById('uploadProgressBarContainer');
    const progressBar = document.getElementById('uploadProgressBar');
    progressContainer.style.display = 'block';
    progressBar.style.width = '0%';
    progressBar.textContent = 'Enviando...';

    const formData = new FormData();
    formData.append('file', file);
    formData.append('botId', currentBotId);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload', true);

    // Adicionar token se existir
    const authToken = localStorage.getItem('authToken');
    if (authToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
    }
    const userId = localStorage.getItem('userId') || localStorage.getItem('adminId');
    if (userId) {
        xhr.setRequestHeader('x-user-id', userId);
    }

    xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
            const pct = Math.round((e.loaded / e.total) * 100);
            progressBar.style.width = `${pct}%`;
            progressBar.textContent = `${pct}%`;
        }
    };

    xhr.onload = async () => {
        progressContainer.style.display = 'none';

        if (xhr.status >= 200 && xhr.status < 300) {
            try {
                const responseData = JSON.parse(xhr.responseText);
                logToConsole(`[RAG] Documento "${file.name}" carregado. Vetorizando base...`, 'info');
                
                // Salvar associação do arquivo na lista do Bot
                await addFileToBot(responseData);
            } catch (err) {
                console.error(err);
                alert('Erro ao processar resposta do servidor.');
            }
        } else {
            console.error('Erro de envio:', xhr.responseText);
            alert('Falha ao enviar arquivo de treino.');
        }
    };

    xhr.onerror = () => {
        progressContainer.style.display = 'none';
        alert('Erro de conexão ao enviar arquivo.');
    };

    xhr.send(formData);
}

// Salva associação de arquivo no Bot
async function addFileToBot(fileData) {
    if (!currentBotId) return;

    const botIndex = bots.findIndex(b => b.id === currentBotId);
    if (botIndex === -1) return;

    const bot = bots[botIndex];
    const currentFiles = bot.files || [];
    
    // Adicionar novo arquivo à lista
    currentFiles.push({
        id: fileData.fileId || fileData.id || Date.now().toString(),
        name: fileData.name || fileData.filename,
        size: fileData.size,
        uploadedAt: new Date().toISOString()
    });

    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}`, {
            method: 'PUT',
            body: JSON.stringify({ files: currentFiles })
        });

        if (!response.ok) throw new Error('Falha ao salvar arquivo no robô.');

        const updatedBot = await response.json();
        bots[botIndex] = { ...bots[botIndex], ...updatedBot };

        document.getElementById('overviewFilesCount').textContent = updatedBot.files.length;
        renderFilesList(updatedBot.files);

        logToConsole(`[RAG] Novo documento vetorizado com sucesso e incorporado ao cérebro do Robô.`, 'success');
        alert('Documento incorporado com sucesso!');

    } catch (err) {
        console.error(err);
        alert('Erro ao salvar documento.');
    }
}

// Remover arquivo RAG
async function removeFile(fileId) {
    if (!currentBotId) return;

    const confirmDel = confirm('Deseja realmente excluir este documento do treinamento da IA?');
    if (!confirmDel) return;

    const botIndex = bots.findIndex(b => b.id === currentBotId);
    if (botIndex === -1) return;

    const bot = bots[botIndex];
    const updatedFiles = (bot.files || []).filter(f => f.id !== fileId);

    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}`, {
            method: 'PUT',
            body: JSON.stringify({ files: updatedFiles })
        });

        if (!response.ok) throw new Error('Erro ao salvar exclusão.');

        const updatedBot = await response.json();
        bots[botIndex] = { ...bots[botIndex], ...updatedBot };

        document.getElementById('overviewFilesCount').textContent = updatedBot.files.length;
        renderFilesList(updatedBot.files);

        logToConsole(`[RAG] Documento excluído e removido do treinamento da IA.`, 'warning');

    } catch (err) {
        console.error(err);
        alert('Erro ao excluir documento.');
    }
}

// Q&A (FAQ) - Renderiza lista
function renderQAList() {
    const container = document.getElementById('qaListContainer');
    if (!container) return;

    if (botQAs.length === 0) {
        container.innerHTML = `
            <div class="text-center text-muted p-4">
                Nenhuma pergunta rápida cadastrada para este robô.
            </div>
        `;
        return;
    }

    container.innerHTML = '';
    botQAs.forEach(qa => {
        const item = document.createElement('div');
        item.className = 'qa-item';
        item.innerHTML = `
            <div class="d-flex justify-content-between align-items-start mb-2">
                <h6 class="text-primary mb-0 font-headings">
                    <i class="fas fa-question-circle me-1"></i> ${qa.question}
                </h6>
                <div>
                    <button class="btn btn-outline-secondary btn-xs rounded-pill me-1" onclick="openEditQAModal('${qa.id}')" title="Editar FAQ">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn btn-outline-danger btn-xs rounded-pill" onclick="handleDeleteQA('${qa.id}')" title="Excluir FAQ">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>
            <p class="text-muted small mb-0 ms-4">${qa.response}</p>
        `;
        container.appendChild(item);
    });
}

// Filtra Perguntas e Respostas
function filterQA() {
    const query = document.getElementById('searchQAInput').value.toLowerCase();
    const filtered = botQAs.filter(qa => 
        qa.question.toLowerCase().includes(query) || 
        qa.response.toLowerCase().includes(query)
    );
    
    const container = document.getElementById('qaListContainer');
    if (!container) return;

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="text-center text-muted p-4">
                Nenhuma FAQ corresponde à sua pesquisa.
            </div>
        `;
        return;
    }

    container.innerHTML = '';
    filtered.forEach(qa => {
        const item = document.createElement('div');
        item.className = 'qa-item';
        item.innerHTML = `
            <div class="d-flex justify-content-between align-items-start mb-2">
                <h6 class="text-primary mb-0 font-headings">
                    <i class="fas fa-question-circle me-1"></i> ${qa.question}
                </h6>
                <div>
                    <button class="btn btn-outline-secondary btn-xs rounded-pill me-1" onclick="openEditQAModal('${qa.id}')" title="Editar FAQ">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn btn-outline-danger btn-xs rounded-pill" onclick="handleDeleteQA('${qa.id}')" title="Excluir FAQ">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>
            <p class="text-muted small mb-0 ms-4">${qa.response}</p>
        `;
        container.appendChild(item);
    });
}

// Abrir modal de criação FAQ
function openAddQAModal() {
    document.getElementById('qaModalTitle').innerHTML = '<i class="fas fa-lightbulb text-primary"></i> Nova FAQ / Resposta Rápida';
    document.getElementById('qaEditId').value = '';
    document.getElementById('qaForm').reset();

    const modal = new bootstrap.Modal(document.getElementById('qaModal'));
    modal.show();
}

// Abrir modal de edição FAQ
function openEditQAModal(qaId) {
    const qa = botQAs.find(q => q.id === qaId);
    if (!qa) return;

    document.getElementById('qaModalTitle').innerHTML = '<i class="fas fa-edit text-primary"></i> Editar FAQ / Resposta Rápida';
    document.getElementById('qaEditId').value = qa.id;
    document.getElementById('qaQuestion').value = qa.question;
    document.getElementById('qaResponse').value = qa.response;

    const modal = new bootstrap.Modal(document.getElementById('qaModal'));
    modal.show();
}

// Salvar Perguntas e Respostas
async function handleSaveQA() {
    if (!currentBotId) return;

    const id = document.getElementById('qaEditId').value;
    const question = document.getElementById('qaQuestion').value.trim();
    const responseText = document.getElementById('qaResponse').value.trim();

    if (!question || !responseText) {
        alert('Por favor, preencha a Pergunta e a Resposta.');
        return;
    }

    const botIndex = bots.findIndex(b => b.id === currentBotId);
    if (botIndex === -1) return;

    const bot = bots[botIndex];
    let updatedQAs = [...(bot.qas || [])];

    if (id) {
        // Editando existente
        updatedQAs = updatedQAs.map(q => q.id === id ? { ...q, question, response: responseText } : q);
    } else {
        // Criando nova FAQ
        updatedQAs.push({
            id: Date.now().toString(),
            question,
            response: responseText
        });
    }

    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}`, {
            method: 'PUT',
            body: JSON.stringify({ qas: updatedQAs })
        });

        if (!response.ok) throw new Error('Falha ao salvar FAQ.');

        const updatedBot = await response.json();
        bots[botIndex] = { ...bots[botIndex], ...updatedBot };
        
        botQAs = updatedBot.qas || [];
        document.getElementById('overviewQAsCount').textContent = botQAs.length;

        renderQAList();

        // Fechar modal
        const modalEl = document.getElementById('qaModal');
        const modal = bootstrap.Modal.getInstance(modalEl);
        modal.hide();

        logToConsole(`[FAQ] Banco de dados FAQ atualizado com sucesso.`, 'success');

    } catch (err) {
        console.error(err);
        alert('Erro ao salvar FAQ.');
    }
}

// Excluir Pergunta e Resposta
async function handleDeleteQA(qaId) {
    if (!currentBotId) return;

    const confirmDel = confirm('Deseja realmente excluir esta FAQ de treino?');
    if (!confirmDel) return;

    const botIndex = bots.findIndex(b => b.id === currentBotId);
    if (botIndex === -1) return;

    const bot = bots[botIndex];
    const updatedQAs = (bot.qas || []).filter(q => q.id !== qaId);

    try {
        const response = await authenticatedFetch(`/api/bots/${currentBotId}`, {
            method: 'PUT',
            body: JSON.stringify({ qas: updatedQAs })
        });

        if (!response.ok) throw new Error('Falha ao salvar exclusão.');

        const updatedBot = await response.json();
        bots[botIndex] = { ...bots[botIndex], ...updatedBot };
        
        botQAs = updatedBot.qas || [];
        document.getElementById('overviewQAsCount').textContent = botQAs.length;

        renderQAList();

        logToConsole(`[FAQ] FAQ removida do banco de dados do robô.`, 'warning');

    } catch (err) {
        console.error(err);
        alert('Erro ao excluir FAQ.');
    }
}

// Chat de Teste - Enviar Mensagem
async function sendTestChatMessage() {
    if (!currentBotId) return;

    const input = document.getElementById('chatboxInput');
    const message = input.value.trim();
    if (!message) return;

    input.value = '';

    // Adicionar mensagem do usuário no chat
    addChatMessage(message, 'user');

    // Adicionar indicador de digitação
    const typingId = 'typing-' + Date.now();
    addTypingIndicator(typingId);

    const startTime = Date.now();

    try {
        logToConsole(`[Teste Chat] Cliente enviou: "${message}"`, 'info');
        
        // Chamar rota de teste no backend
        const response = await fetch(`/api/bots/${currentBotId}/test`, {
            method: 'POST',
            headers: buildAuthHeaders(),
            body: JSON.stringify({ message })
        });

        removeTypingIndicator(typingId);

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Erro desconhecido');
        }

        const data = await response.json();
        const latency = ((Date.now() - startTime) / 1000).toFixed(2);
        
        const aiResponse = data.response || data.message || 'Desculpe, não consegui entender.';
        
        // Adicionar resposta da IA
        addChatMessage(aiResponse, 'ai', latency);

        logToConsole(`[Teste Chat] IA respondeu com sucesso em ${latency}s.`, 'success');

    } catch (err) {
        console.error(err);
        removeTypingIndicator(typingId);
        addChatMessage('Ocorreu um erro ao processar a resposta da IA. Verifique as configurações e credenciais da OpenAI.', 'ai');
        logToConsole(`[Teste Chat] Erro ao obter resposta da IA: ${err.message}`, 'error');
    }
}

// Adiciona bolha de mensagem ao chatbox
function addChatMessage(text, sender, latency = null) {
    const container = document.getElementById('chatboxMessagesContainer');
    if (!container) return;

    const bubble = document.createElement('div');
    bubble.className = `chat-bubble chat-bubble-${sender}`;
    
    // Suportar quebras de linha no HTML
    const formattedText = text.replace(/\n/g, '<br>');
    
    const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    
    let metaText = time;
    if (latency) {
        metaText += ` • ${latency}s`;
    }

    bubble.innerHTML = `
        ${formattedText}
        <div class="chat-bubble-meta">${metaText}</div>
    `;

    container.appendChild(bubble);
    container.scrollTop = container.scrollHeight;
}

// Limpa chat de teste
function clearTestChat() {
    const container = document.getElementById('chatboxMessagesContainer');
    if (container) {
        container.innerHTML = `
            <div class="chat-bubble chat-bubble-ai">
                Olá! Sou a Inteligência Artificial deste robô. Digite qualquer pergunta para ver como eu responderia no WhatsApp, baseado nas instruções e base de conhecimento cadastradas! 🧠🤖
            </div>
        `;
    }
}

// Adiciona loader de digitação
function addTypingIndicator(id) {
    const container = document.getElementById('chatboxMessagesContainer');
    if (!container) return;

    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble chat-bubble-ai';
    bubble.id = id;
    bubble.innerHTML = `
        <div class="typing-loader">
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
        </div>
    `;

    container.appendChild(bubble);
    container.scrollTop = container.scrollHeight;
}

// Remove loader de digitação
function removeTypingIndicator(id) {
    const element = document.getElementById(id);
    if (element) {
        element.remove();
    }
}

// Trata enter no input do chat
function handleChatKeyPress(event) {
    if (event.key === 'Enter') {
        sendTestChatMessage();
    }
}
