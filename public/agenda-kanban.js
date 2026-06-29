// Array de tickets (atendimentos)
let tickets = [];
let ticketIdCounter = 1;

// Função para abrir modal de novo atendimento
function openNewTicketModal() {
    const modal = new bootstrap.Modal(document.getElementById('newTicketModal'));
    modal.show();
}

// Salvar novo ticket
function saveTicket() {
    const clientName = document.getElementById('ticketClientName').value.trim();
    const clientPhone = document.getElementById('ticketClientPhone').value.trim();
    const title = document.getElementById('ticketTitle').value.trim();
    const description = document.getElementById('ticketDescription').value.trim();
    const priority = document.getElementById('ticketPriority').value;
    const status = document.getElementById('ticketStatus').value;

    if (!clientName || !title || !description) {
        showAlert('Por favor, preencha todos os campos obrigatórios.', 'warning');
        return;
    }

    const newTicket = {
        id: ticketIdCounter++,
        clientName,
        clientPhone,
        title,
        description,
        priority,
        status,
        createdAt: new Date().toISOString()
    };

    tickets.push(newTicket);
    renderKanban();
    updateStats();

    // Fechar modal e limpar formulário
    const modal = bootstrap.Modal.getInstance(document.getElementById('newTicketModal'));
    modal.hide();
    document.getElementById('newTicketForm').reset();

    showAlert('Atendimento criado com sucesso!', 'success');
}

// Editar ticket
function editTicket(id) {
    const ticket = tickets.find(t => t.id === id);
    if (!ticket) return;

    document.getElementById('editTicketId').value = ticket.id;
    document.getElementById('editTicketClientName').value = ticket.clientName;
    document.getElementById('editTicketClientPhone').value = ticket.clientPhone || '';
    document.getElementById('editTicketTitle').value = ticket.title;
    document.getElementById('editTicketDescription').value = ticket.description;
    document.getElementById('editTicketPriority').value = ticket.priority;
    document.getElementById('editTicketStatus').value = ticket.status;

    const modal = new bootstrap.Modal(document.getElementById('editTicketModal'));
    modal.show();
}

// Atualizar ticket
function updateTicket() {
    const id = parseInt(document.getElementById('editTicketId').value);
    const clientName = document.getElementById('editTicketClientName').value.trim();
    const clientPhone = document.getElementById('editTicketClientPhone').value.trim();
    const title = document.getElementById('editTicketTitle').value.trim();
    const description = document.getElementById('editTicketDescription').value.trim();
    const priority = document.getElementById('editTicketPriority').value;
    const status = document.getElementById('editTicketStatus').value;

    if (!clientName || !title || !description) {
        showAlert('Por favor, preencha todos os campos obrigatórios.', 'warning');
        return;
    }

    const ticketIndex = tickets.findIndex(t => t.id === id);
    if (ticketIndex !== -1) {
        tickets[ticketIndex] = {
            ...tickets[ticketIndex],
            clientName,
            clientPhone,
            title,
            description,
            priority,
            status
        };

        renderKanban();
        updateStats();

        const modal = bootstrap.Modal.getInstance(document.getElementById('editTicketModal'));
        modal.hide();

        showAlert('Atendimento atualizado com sucesso!', 'success');
    }
}

// Deletar ticket
function deleteTicket(id) {
    if (confirm('Tem certeza que deseja deletar este atendimento?')) {
        tickets = tickets.filter(t => t.id !== id);
        renderKanban();
        updateStats();
        showAlert('Atendimento deletado com sucesso!', 'success');
    }
}

// Renderizar kanban
function renderKanban() {
    const statuses = ['pendente', 'em-andamento', 'em-analise', 'resolvido', 'cancelado'];
    
    statuses.forEach(status => {
        const columnBody = document.querySelector(`[data-status="${status}"] .kanban-column-body`);
        if (!columnBody) return;
        
        columnBody.innerHTML = '';
        
        const statusTickets = tickets.filter(t => t.status === status);
        
        statusTickets.forEach(ticket => {
            const card = createTicketCard(ticket);
            columnBody.appendChild(card);
        });
        
        // Atualizar contador
        const countBadge = document.getElementById(`count-${status}`);
        if (countBadge) {
            countBadge.textContent = statusTickets.length;
        }
    });
}

// Criar card de ticket
function createTicketCard(ticket) {
    const card = document.createElement('div');
    card.className = 'kanban-card';
    card.draggable = true;
    card.dataset.ticketId = ticket.id;
    card.setAttribute('ondragstart', 'drag(event)');
    
    const priorityClass = `priority-${ticket.priority}`;
    const priorityText = ticket.priority === 'alta' ? 'Alta' : ticket.priority === 'media' ? 'Média' : 'Baixa';
    
    card.innerHTML = `
        <div class="kanban-card-header">
            <span class="kanban-card-id">#${ticket.id}</span>
            <div class="kanban-card-actions">
                <button onclick="editTicket(${ticket.id})" title="Editar">
                    <i class="fas fa-edit text-primary"></i>
                </button>
                <button onclick="deleteTicket(${ticket.id})" title="Deletar">
                    <i class="fas fa-trash text-danger"></i>
                </button>
            </div>
        </div>
        <div class="kanban-card-title">${escapeHtml(ticket.title)}</div>
        <div class="kanban-card-description">${escapeHtml(ticket.description)}</div>
        <span class="kanban-card-priority ${priorityClass}">${priorityText}</span>
        <div class="kanban-card-footer">
            <div class="kanban-card-client">
                <i class="fas fa-user"></i>
                <span>${escapeHtml(ticket.clientName)}</span>
            </div>
            <div class="kanban-card-date">
                <i class="fas fa-calendar"></i>
                <span>${formatDate(ticket.createdAt)}</span>
            </div>
        </div>
    `;
    
    return card;
}

// Drag and Drop
function allowDrop(ev) {
    ev.preventDefault();
    ev.currentTarget.classList.add('drag-over');
}

function drag(ev) {
    ev.dataTransfer.setData("text", ev.currentTarget.dataset.ticketId);
    ev.currentTarget.classList.add('dragging');
}

function drop(ev) {
    ev.preventDefault();
    ev.currentTarget.classList.remove('drag-over');
    
    const ticketId = parseInt(ev.dataTransfer.getData("text"));
    const newStatus = ev.currentTarget.closest('.kanban-column').dataset.status;
    
    const ticket = tickets.find(t => t.id === ticketId);
    if (ticket && ticket.status !== newStatus) {
        ticket.status = newStatus;
        renderKanban();
        updateStats();
        showAlert(`Atendimento movido para "${getStatusText(newStatus)}"`, 'success');
    }
    
    // Remover classe dragging de todos os cards
    document.querySelectorAll('.kanban-card').forEach(card => {
        card.classList.remove('dragging');
    });
}

// Atualizar estatísticas
function updateStats() {
    const total = tickets.length;
    const pending = tickets.filter(t => t.status === 'pendente').length;
    const inProgress = tickets.filter(t => t.status === 'em-andamento').length;
    const resolved = tickets.filter(t => t.status === 'resolvido').length;

    const totalEl = document.getElementById('totalTickets');
    const pendingEl = document.getElementById('pendingTickets');
    const inProgressEl = document.getElementById('inProgressTickets');
    const resolvedEl = document.getElementById('resolvedTickets');

    if (totalEl) totalEl.textContent = total;
    if (pendingEl) pendingEl.textContent = pending;
    if (inProgressEl) inProgressEl.textContent = inProgress;
    if (resolvedEl) resolvedEl.textContent = resolved;
}

// Funções auxiliares
function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function getStatusText(status) {
    const texts = {
        'pendente': 'Pendente',
        'em-andamento': 'Em Andamento',
        'em-analise': 'Em Análise',
        'resolvido': 'Resolvido',
        'cancelado': 'Cancelado'
    };
    return texts[status] || status;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showAlert(message, type = 'info') {
    const alertDiv = document.createElement('div');
    alertDiv.className = `alert alert-${type} alert-dismissible fade show position-fixed`;
    alertDiv.style.cssText = 'top: 20px; right: 20px; z-index: 9999; min-width: 300px;';
    alertDiv.innerHTML = `
        ${message}
        <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
    `;
    document.body.appendChild(alertDiv);

    setTimeout(() => {
        if (alertDiv.parentNode) {
            alertDiv.parentNode.removeChild(alertDiv);
        }
    }, 5000);
}

// Remover classe drag-over quando sair da área
document.addEventListener('dragleave', function(e) {
    if (e.target.classList.contains('kanban-column-body')) {
        e.target.classList.remove('drag-over');
    }
});

// Exportar para PDF
function exportToPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();

    // Título
    doc.setFontSize(20);
    doc.text('Relatório de Atendimentos', 20, 20);

    // Data de geração
    doc.setFontSize(10);
    doc.text(`Gerado em: ${new Date().toLocaleDateString('pt-BR')}`, 20, 30);

    // Dados da tabela
    const tableData = tickets.map(ticket => [
        ticket.id,
        ticket.clientName,
        ticket.title,
        getStatusText(ticket.status),
        ticket.priority === 'alta' ? 'Alta' : ticket.priority === 'media' ? 'Média' : 'Baixa',
        formatDate(ticket.createdAt)
    ]);

    // Cabeçalhos da tabela
    const headers = ['ID', 'Cliente', 'Título', 'Status', 'Prioridade', 'Criado em'];

    // Gerar tabela
    doc.autoTable({
        head: [headers],
        body: tableData,
        startY: 40,
        styles: {
            fontSize: 8,
            cellPadding: 3
        },
        headStyles: {
            fillColor: [102, 126, 234],
            textColor: 255
        }
    });

    // Estatísticas
    const finalY = doc.lastAutoTable.finalY + 20;
    doc.setFontSize(12);
    doc.text('Estatísticas:', 20, finalY);
    
    doc.setFontSize(10);
    doc.text(`Total de atendimentos: ${tickets.length}`, 20, finalY + 10);
    doc.text(`Pendentes: ${tickets.filter(t => t.status === 'pendente').length}`, 20, finalY + 20);
    doc.text(`Em Andamento: ${tickets.filter(t => t.status === 'em-andamento').length}`, 20, finalY + 30);
    doc.text(`Resolvidos: ${tickets.filter(t => t.status === 'resolvido').length}`, 20, finalY + 40);

    // Salvar PDF
    doc.save(`atendimentos_${new Date().toISOString().split('T')[0]}.pdf`);
}

// Inicializar página
document.addEventListener('DOMContentLoaded', function() {
    console.log('Página carregada, inicializando kanban...');
    
    // Carregar tema salvo
    const savedTheme = localStorage.getItem('darkTheme');
    if (savedTheme === 'true') {
        document.body.classList.add('dark-theme');
        const themeIcon = document.getElementById('themeIcon');
        if (themeIcon) themeIcon.className = 'fas fa-sun';
    }

    // Verificar acesso de admin para mostrar link de usuários
    const userRole = localStorage.getItem('userRole');
    const usersMenuLink = document.getElementById('usersMenuLink');
    if (usersMenuLink) {
        if (userRole === 'admin') {
            usersMenuLink.style.display = 'block';
        } else {
            usersMenuLink.style.display = 'none';
        }
    }

    // Renderizar kanban inicial
    renderKanban();
    updateStats();
});

