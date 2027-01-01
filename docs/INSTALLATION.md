# Guia de Instalação — Tarsila by AuronForge

Este guia cobre a instalação completa da **Tarsila** (CLI/TUI, Web App Studio, API Gateway, Design RAG Python, MCP Server Python e integração opcional com o **Heimdall**).

---

## 1. Pré-requisitos

| Dependência | Versão Mínima | Observação |
| :--- | :--- | :--- |
| **Node.js** | `>= 22.0.0` | Necessário para Core, CLI/TUI, API Gateway e Web App |
| **Python** | `>= 3.11` | Necessário para `rag-service` e `mcp-server` (zero dependências externas) |
| **FigCraft / `figcraft-cli`** | Latest | Binário headless Rust que gera `.figcraft`, `.fig`, `.svg`, `.png` e `.pdf` |

### Instalando o `figcraft-cli`
- **Windows:** instale o ArtCraft / FigCraft (o binário fica em `C:\Program Files\ArtCraft\FigCraft\figcraft-cli.exe`, detectado automaticamente pela Tarsila).
- **macOS / Linux:** `brew install figcraft-cli` ou compile via Cargo.
- Caso o binário esteja em um caminho customizado, defina:
  ```powershell
  $env:FIGCRAFT_CLI_PATH = "C:\caminho\para\figcraft-cli.exe"
  $env:FIGCRAFT_APP_PATH = "C:\caminho\para\figcraft.exe"
  ```

---

## 2. Instalação do Monorepo

```powershell
cd C:\Users\dudu_\.gemini\antigravity\scratch\tarsila

# 1. Instalar dependências dos workspaces Node/React
npm install

# 2. Compilar todos os pacotes TypeScript
npm run build

# 3. Gerar o build de produção do Web App Studio (React + Vite)
npm run build:web

# 4. Validar o ambiente completo (Node + figcraft-cli mcp + LLM)
npm run tarsila -- doctor
```

---

## 3. Configuração de Provedor de IA (Opcional)

Sem nenhuma chave configurada, a Tarsila opera no modo **`offline-heuristic`** (útil para testes, CI e demos offline). Para ativar a inteligência completa de Product Designer, UX e UI, defina **uma** das variáveis abaixo:

```powershell
# Google Gemini (recomendado)
$env:GEMINI_API_KEY = "sua-chave-gemini"
# $env:TARSILA_MODEL = "gemini-2.5-flash"

# Ou Anthropic Claude
$env:ANTHROPIC_API_KEY = "sua-chave-anthropic"

# Ou OpenAI
$env:OPENAI_API_KEY = "sua-chave-openai"

# Opcional: forçar provedor específico (gemini | anthropic | openai | offline)
$env:TARSILA_PROVIDER = "gemini"
```

---

## 4. Integração com o Heimdall (Auth & Multi-Tenant)

Por padrão em desenvolvimento local, `HEIMDALL_AUTH_MODE` é `off`. Para ativar autenticação OIDC/JWT e isolamento por `org_id`:

1. Suba o `heimdall-infra` (`docker compose up -d`) e provisione o módulo `tarsila` já cadastrado em `heimdall-infra/zitadel/modules.config.json`:
   ```powershell
   cd C:\Users\dudu_\.gemini\antigravity\scratch\heimdall-infra
   node zitadel/bootstrap.mjs
   ```
2. Suba o Gateway da Tarsila apontando para o Heimdall:
   ```powershell
   $env:HEIMDALL_AUTH_MODE = "enforced"
   $env:HEIMDALL_ISSUER = "http://localhost:8080"
   npm run dev:api
   ```

---

## 5. Conectar o MCP Server em IDEs / Agentes

Copie a configuração de [mcp-config.example.json](../mcp-config.example.json) para a configuração de MCP do seu cliente (Antigravity, Claude Code, Cursor ou Ultron):

```json
{
  "mcpServers": {
    "tarsila": {
      "command": "python",
      "args": ["-m", "tarsila_mcp.server"],
      "env": {
        "PYTHONPATH": "C:\\Users\\dudu_\\.gemini\\antigravity\\scratch\\tarsila\\services\\mcp-server\\src;C:\\Users\\dudu_\\.gemini\\antigravity\\scratch\\tarsila\\services\\rag-service\\src",
        "TARSILA_API_URL": "http://127.0.0.1:4307"
      }
    }
  }
}
```

> **Dica:** mantenha o Gateway rodando (`npm run dev:api`) para que os projetos criados via MCP apareçam instantaneamente no Web App Studio!

---

## 6. Variáveis de Ambiente de Observabilidade

| Variável | Padrão | Descrição |
| :--- | :--- | :--- |
| `TARSILA_LOG_LEVEL` | `info` | Nível de log (`debug`, `info`, `warn`, `error`) |
| `TARSILA_LOG_FILE` | *(vazio)* | Caminho opcional para gravar logs NDJSON em disco |
| `TARSILA_LOG_SILENT` | `0` | Defina `1` para silenciar logs em stdout/stderr |
| `PORT` | `4307` | Porta HTTP do `@tarsila/api-gateway` e Web App Studio |
| `TARSILA_HUB_DIR` | `.tarsila-hub/projects` | Diretório de persistência dos projetos do Hub |
