<<<<<<< HEAD
# 🤖 Chatbot WhatsApp com Baileys + OpenAI

Um chatbot inteligente para **WhatsApp** desenvolvido usando a biblioteca **Baileys** e integrado com a **API da OpenAI** para gerar respostas automáticas inteligentes.

---

## ✨ Funcionalidades

* 🔐 Autenticação automática via **QR Code**
* 💬 Sistema de **comandos interativos**
* 🧠 Integração com **OpenAI GPT**
* 👥 Suporte a **conversas privadas e grupos**
* 📱 Interface simples e responsiva
* 🔄 Reconexão automática do bot
* 💾 Persistência de sessão
* 📊 Sistema de logs detalhados
* 🎯 Respostas automáticas com IA

---

# 🚀 Comandos Disponíveis

## ⚙️ Comandos Básicos

| Comando  | Descrição                  |
| -------- | -------------------------- |
| `!ping`  | Testa se o bot está online |
| `!help`  | Mostra lista de comandos   |
| `!info`  | Informações sobre o bot    |
| `!hora`  | Mostra a hora atual        |
| `!dados` | Mostra dados do usuário    |
| `!grupo` | Informações do grupo       |

---

## 🧠 Comandos de IA

| Comando      | Descrição                          |
| ------------ | ---------------------------------- |
| `!ai`        | Verifica status da IA              |
| `!toggle-ai` | Liga/desliga respostas automáticas |

---

# 💬 Respostas Automáticas

O bot também responde automaticamente quando detectar algumas frases:

| Mensagem         | Resposta            |
| ---------------- | ------------------- |
| `oi` / `olá`     | Saudação automática |
| `como você está` | Resposta amigável   |
| `obrigado`       | Resposta educada    |
| `tchau`          | Despedida           |

Além disso, **qualquer pergunta pode ser respondida pela IA**.

---

# 📦 Instalação

## 1️⃣ Clone o projeto

```bash
git clone https://github.com/seu-repositorio/chatbot-baileys.git
cd chatbot-baileys
```

---

## 2️⃣ Instale as dependências

```bash
npm install
```

---

## 3️⃣ Configure a API da OpenAI

Crie ou edite o arquivo `config.js`:

```javascript
module.exports = {
  openai: {
    apiKey: "SUA_API_KEY_AQUI",
    model: "gpt-3.5-turbo",
    maxTokens: 500,
    temperature: 0.7
  }
}
```

Ou use variável de ambiente:

```bash
OPENAI_API_KEY=sua_api_key_aqui
```

---

## 4️⃣ Execute o bot

```bash
npm start
```

Modo desenvolvimento:

```bash
npm run dev
```

---

# 📱 Primeira Execução

1. Execute o bot
2. Um **QR Code aparecerá no terminal**
3. Abra o WhatsApp
4. Vá em **Dispositivos conectados**
5. Escaneie o QR Code
6. Bot conectado ✅

---

# 📁 Estrutura do Projeto

```
chatbot-baileys/
│
├── index.js
├── package.json
├── README.md
│
├── auth_info_baileys/
│
└── baileys_store.json
```

| Arquivo              | Função                     |
| -------------------- | -------------------------- |
| `index.js`           | Código principal           |
| `package.json`       | Dependências               |
| `auth_info_baileys`  | Sessão do WhatsApp         |
| `baileys_store.json` | Armazenamento de mensagens |

---

# 🛠 Dependências

* **@whiskeysockets/baileys** → conexão com WhatsApp
* **openai** → integração com GPT
* **qrcode-terminal** → gerar QR no terminal
* **pino** → logs do sistema
* **nodemon** → auto reload

Instalação manual:

```bash
npm install @whiskeysockets/baileys openai qrcode-terminal pino
```

---

# 🎯 Personalização

## Alterar comportamento da IA

Edite `config.js`:

```javascript
temperature: 0.7
```

| Valor | Resultado                |
| ----- | ------------------------ |
| 0.2   | respostas mais objetivas |
| 0.7   | equilíbrio               |
| 1.0   | respostas criativas      |

---

## Criar novos comandos

No arquivo `index.js`:

```javascript
case '!meucomando':
return 'Meu comando personalizado funcionando!'
```

---

## Criar respostas automáticas

```javascript
if (message.includes("minha palavra")) {
   return "Minha resposta automática"
}
```

---

# 🔒 Segurança

⚠️ Não compartilhe os arquivos:

```
auth_info_baileys/
```

Eles contêm **sessão do WhatsApp**.

---

# 🐛 Solução de Problemas

## Bot não conecta

* Escaneie novamente o QR Code
* Delete a pasta:

```
auth_info_baileys
```

e execute novamente.

---

## Comandos não funcionam

* Verifique se está usando `!`
* Teste:

```
!ping
```

---

## Problemas com OpenAI

* Verifique sua **API Key**
* Confirme créditos na conta
* Teste no playground da OpenAI

---

# 📄 Licença

MIT License

Você pode usar livremente para **projetos pessoais ou comerciais**.

---

# 🤝 Contribuições

Contribuições são bem-vindas!

Você pode:

* Reportar bugs
* Sugerir funcionalidades
* Enviar pull requests
* Melhorar a documentação

---

# 📞 Suporte

Caso tenha dúvidas:

1. Leia a seção **Solução de Problemas**
2. Consulte a documentação do **Baileys**
3. Abra uma **Issue** no repositório
=======
# ItecChatbot
>>>>>>> be04f393966696c43ea30edcd31b74508d9bed93
