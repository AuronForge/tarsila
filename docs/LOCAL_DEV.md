# Guia para Rodar Localmente — Tarsila by AuronForge

Guia rápido para subir e operar a **Tarsila** localmente no Windows (PowerShell), cobrindo **Web App Studio (`:4307`)**, **CLI/TUI**, **LLMs**, **Heimdall Auth**, **MCP Server Python** e **Testes**.

---

## 1. Preparação & Diagnóstico

```powershell
cd D:\workspace\git\projetos-auronforge\auronforge-ai-hub\tarsila

# Instalar e compilar (caso ainda não tenha rodado)
npm install
npm run build
npm run build:web

# Validar Node.js, figcraft-cli mcp (27 tools), FigCraft Desktop e LLM
npm run tarsila -- doctor
```

---

## 2. Rodar o Web App Studio + API Gateway (Porta `4307`)

```powershell
npm run dev:api
```

- **Web App Studio:** http://127.0.0.1:4307 *(Chat, Canvas Zoom/Pan, `📍 Pin-to-Prompt`, `📎 Esboço/Print`, aba `DS`, aba `Critique`, `A/B`, `📦 Handoff` e aba `📚 Docs`)*
- **Endpoints de Observabilidade & Descoberta:**
  - Liveness: `GET http://127.0.0.1:4307/api/health`
  - Readiness: `GET http://127.0.0.1:4307/api/ready`
  - Métricas JSON: `GET http://127.0.0.1:4307/api/metrics`
  - Métricas Prometheus: `GET http://127.0.0.1:4307/metrics`
  - OAuth 2.1 Discovery (Heimdall): `GET http://127.0.0.1:4307/.well-known/oauth-protected-resource`

### Modo Desenvolvimento com HMR (Vite)
Para editar o front-end React com recarregamento instantâneo:
- **Terminal 1 (API Gateway na porta `4310`):**
  ```powershell
  $env:PORT = "4310"
  npm run dev:api
  ```
- **Terminal 2 (Vite dev server na porta `4307` com proxy para `4310`):**
  ```powershell
  npm run dev:web
  ```

---

## 3. Rodar a CLI / TUI Interativa (Local-First)

```powershell
npm run tarsila
```

- Abre a TUI com preview local (*hot-reload*) e salva tudo em `.tarsila/`.
- **Atalhos dentro da TUI:** `/hifi [orientação]`, `/states`, `/history`, `/rollback <v>`, `/decisions`, `/export [svg|png|pdf|fig|figcraft]`, `/open`, `/clear`, `/exit`.
- **Sincronizar projeto local com o Hub (`:4307`):**
  ```powershell
  npm run tarsila -- sync
  ```

---

## 4. Ativar IA Real (Opcional)

Sem chave configurada, a Tarsila roda no modo **`offline-heuristic`** (totalmente funcional sobre o `figcraft-cli`). Para usar IA real, defina **uma** das variáveis abaixo antes de iniciar:

```powershell
$env:GEMINI_API_KEY = "<sua-chave-gemini>"       # padrão: gemini-2.5-flash
# ou $env:ANTHROPIC_API_KEY = "<sua-chave-claude>"
# ou $env:OPENAI_API_KEY = "<sua-chave-openai>"

# Opcional: escolher modelo específico
# $env:TARSILA_MODEL = "gemini-2.5-flash"
```

---

## 5. Ativar Autenticação Multi-Tenant com Heimdall (Opcional)

```powershell
$env:HEIMDALL_AUTH_MODE = "enforced"
$env:HEIMDALL_ISSUER = "http://localhost:8080"
npm run dev:api
```

---

## 6. Conectar o MCP Server Python em IDEs / Agentes

Adicione ao `mcp_config.json` da sua IDE/agente (mantendo `npm run dev:api` rodando na porta `4307`):

```json
{
  "mcpServers": {
    "tarsila": {
      "command": "python",
      "args": ["-m", "tarsila_mcp.server"],
      "env": {
        "PYTHONPATH": "D:\\workspace\\git\\projetos-auronforge\\auronforge-ai-hub\\tarsila\\services\\mcp-server\\src;D:\\workspace\\git\\projetos-auronforge\\auronforge-ai-hub\\tarsila\\services\\rag-service\\src",
        "TARSILA_API_URL": "http://127.0.0.1:4307",
        "TARSILA_RAG_DB": "D:\\workspace\\git\\projetos-auronforge\\auronforge-ai-hub\\tarsila\\.tarsila-hub\\tarsila_rag.db"
      }
    }
  }
}
```

---

## 7. Executar Toda a Suíte de Testes (Node/TS + Python)

```powershell
# Testes Node/TS (inclui integração real contra figcraft-cli.exe e Heimdall)
npm test

# Testes Python (Design RAG Service + E2E Poliglota do MCP Server)
$env:PYTHONPATH = "services\rag-service\src;services\mcp-server\src"
python -m unittest discover -s services\rag-service\tests -v
python -m unittest discover -s services\mcp-server\tests -v
```
