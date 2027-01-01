# Troubleshooting — Tarsila by AuronForge

Antes de tudo, rode o diagnóstico automático:

```powershell
npm run tarsila -- doctor
```

Ele valida **Node.js**, handshake real com **`figcraft-cli mcp`** (27 tools), **FigCraft Desktop** e **provedor de LLM**.

---

## 1. `figcraft-cli` não encontrado ou falha no handshake MCP

**Sintoma:** `tarsila doctor` retorna `FigCraft MCP: ✕ FALHOU` ou `ENOENT`.
- **Causa:** o binário `figcraft-cli` não está no `PATH` nem no caminho padrão do Windows (`C:\Program Files\ArtCraft\FigCraft\figcraft-cli.exe`).
- **Solução:**
  ```powershell
  $env:FIGCRAFT_CLI_PATH = "C:\caminho\completo\para\figcraft-cli.exe"
  npm run tarsila -- doctor
  ```

---

## 2. Erro `mcp requires both --automation-read-root and --automation-write-root`

**Sintoma:** ao rodar `figcraft-cli mcp` manualmente no terminal.
- **Causa:** o FigCraft exige confinamento explícito de diretório no modo headless.
- **Solução:** a Tarsila já passa ambas as flags automaticamente apontando para `.tarsila/`. Se for rodar manualmente, passe `--headless --automation-read-root <dir> --automation-write-root <dir>`.

---

## 3. Erro `current is already open in another tab`

**Sintoma:** falha ao salvar `.figcraft` com o mesmo nome na mesma sessão headless.
- **Causa:** o motor do FigCraft mantém abas abertas por documento na mesma sessão.
- **Solução:** já resolvido no `@tarsila/core` salvando cada snapshot em um arquivo versionado único (`v001.figcraft`, `v002.figcraft`...) e copiando para `current.figcraft`. Caso ocorra após edição manual, reinicie a sessão do Gateway.

---

## 4. `401 Unauthorized` ou `403 Forbidden` ao chamar o API Gateway

**Sintoma:** requisições para `/api/projects` retornam `401` ou `403`.
- **Causas comuns:**
  1. `HEIMDALL_AUTH_MODE=enforced` (ou `HEIMDALL_ISSUER` definido) sem enviar `Authorization: Bearer <token>`.
  2. Token válido, mas o workspace no Zitadel não possui o entitlement **`module:tarsila`** (`403`).
  3. Usuário possui apenas **`tarsila:viewer`** e tentou executar uma mutação `POST` (`403` — requer `tarsila:operator` ou `tarsila:admin`).
- **Solução:**
  - Em desenvolvimento local sem Zitadel, defina `$env:HEIMDALL_AUTH_MODE = "off"`.
  - Com Heimdall ativo, verifique se o bootstrap provisionou o módulo `tarsila` (`node zitadel/bootstrap.mjs` em `heimdall-infra`) e se o usuário tem `module:tarsila` + `tarsila:operator`.

---

## 5. `429 Too Many Requests` no API Gateway

**Sintoma:** chamadas rápidas em rajada retornam `429`.
- **Causa:** `TokenBucketRateLimiter` ativo para proteger o Gateway e os workers do FigCraft.
- **Solução:** aguarde alguns segundos ou ajuste `rateLimitCapacity` ao instanciar `TarsilaApiGateway`.

---

## 6. `CircuitBreaker 'tarsila-llm' is OPEN`

**Sintoma:** chamadas ao provedor de IA falham imediatamente sem esperar rede.
- **Causa:** ocorreram 4 falhas consecutivas no provedor de LLM (ex.: cota 429, chave inválida ou API fora do ar).
- **Solução:**
  - O circuit breaker tenta reabrir automaticamente (`HALF_OPEN`) após **20 segundos**.
  - Verifique a chave (`GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY`) ou alterne temporariamente para `$env:TARSILA_PROVIDER = "offline"`.

---

## 7. MCP Server Python não encontra `tarsila_rag` ou `tarsila_mcp`

**Sintoma:** `ModuleNotFoundError: No module named 'tarsila_mcp'`.
- **Causa:** `PYTHONPATH` não inclui as pastas `src` dos dois serviços Python.
- **Solução:**
  ```powershell
  $env:PYTHONPATH = "C:\Users\dudu_\.gemini\antigravity\scratch\tarsila\services\mcp-server\src;C:\Users\dudu_\.gemini\antigravity\scratch\tarsila\services\rag-service\src"
  python -m tarsila_mcp.server
  ```

---

## 8. Web App mostra tela em branco ou erro de conexão com a API

**Sintoma:** `apps/web` não carrega projetos.
- **Solução:**
  - Em produção local, rode `npm run build:web` e depois `npm run dev:api`, acessando `http://127.0.0.1:4307`.
  - Em modo dev com HMR (`npm run dev:web` na porta `4307`), suba o Gateway em outra porta (ex.: `$env:PORT=4310; npm run dev:api`) e aponte `VITE_API_URL=http://127.0.0.1:4310`.
