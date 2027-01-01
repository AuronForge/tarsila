<p align="center">
  <img src="./brand/logos/tarsila-horizontal-dark.svg" alt="Tarsila by AuronForge" width="320" />
</p>

<h3 align="center">Onde ideias ganham forma.</h3>
<p align="center">
  Estúdio conversacional de cocriação de protótipos com IA do <strong>Hub AuronForge</strong> — atuando como <strong>Product Designer ([PD])</strong>, <strong>UX Specialist ([UX])</strong>, <strong>UI Specialist ([UI])</strong> e <strong>Design Critique ([CRITIQUE])</strong> sobre o <code>figcraft-cli mcp</code>.
</p>

---

## Documentação Completa

| Documento | Conteúdo |
| :--- | :--- |
| **[Rodar Localmente (Quickstart)](./docs/LOCAL_DEV.md)** | Passo a passo rápido para subir Web (`:4307`), CLI/TUI, LLM, Heimdall, MCP e testes |
| **[Guia de Instalação](./docs/INSTALLATION.md)** | Pré-requisitos, `figcraft-cli`, chaves de LLM, Heimdall/Zitadel e configuração MCP em IDEs |
| **[Guia de Uso](./docs/USAGE.md)** | Fluxo progressivo, comandos CLI/TUI, Web App Studio (*Pin-to-Prompt*, *DS*, *Critique*, *Handoff*) e MCP |
| **[Dúvidas Frequentes (FAQ)](./docs/FAQ.md)** | Modo offline, `.figcraft` vs. `.fig`, rollback não-destrutivo, Heimdall e integração com Ultron/Minerva |
| **[Troubleshooting](./docs/TROUBLESHOOTING.md)** | Diagnóstico com `tarsila doctor` e solução de erros comuns (FigCraft, Heimdall 401/403, Circuit Breaker, Python) |
| **[Contribuindo](./CONTRIBUTING.md)** | Estrutura do monorepo, Conventional Commits, checklist de PR e diretrizes de marca |
| **[Changelog](./CHANGELOG.md)** | Histórico de releases (automatizado via `npm run changelog`) |
| **[Licença](./LICENSE)** | MIT License — AuronForge Consultoria e Serviços Ltda. |

---

## Arquitetura & Capacidades Entregues

- **Core-First em 3 Canais:** **CLI/TUI Interativa** (Local-First + Preview *hot-reload*), **Web App Studio** (React + Vite) e **MCP Server Python** (`stdio`, 8 tools).
- **Motor de Design Real (`figcraft-cli mcp --headless`):** `batch` atômico com `$ref`, `mermaid_to_board` para User Flows, `inspect_document` com `absoluteBounds` para *Pin-to-Prompt* e exportação `.figcraft`, `.fig`, `.svg`, `.png` e `.pdf`.
- **Design System & RAG Python:** parsers CSS/Tailwind e W3C JSON, presets AuronForge/usuário, modo *Criar Design System Primeiro* e busca FTS5/BM25 (`services/rag-service`).
- **Design Critique, A/B & Handoff:** auditoria WCAG 2.1 real + 4 eixos com **Fix em 1 Clique**, Variações A/B lado a lado e `HandoffBundler` (`tokens.css`, `tokens.json`, `design-ir.json`, `HANDOFF.md`).
- **Segurança, Observabilidade & Resiliência:** integração oficial com **Heimdall** (OIDC/JWT RS256 via JWKS, `module:tarsila`, isolamento multi-tenant `org_id`, `/.well-known/oauth-protected-resource`), logs NDJSON com redação de segredos, `/metrics` Prometheus, `/api/ready`, Retry com *jitter*, *Circuit Breaker* e *Rate Limiting*.

---

## Quickstart

```powershell
# 1. Instalar, compilar e validar ambiente
npm install
npm run build
npm run build:web
npm run tarsila -- doctor

# 2. Usar via CLI / TUI (Local-First + Preview ao vivo)
npm run tarsila

# 3. Ou abrir o Web App Studio + API Gateway (http://127.0.0.1:4307)
npm run dev:api
```

### Rodar Toda a Suíte de Testes (Node/TS + Python)
```powershell
npm test
$env:PYTHONPATH = "services\rag-service\src;services\mcp-server\src"
python -m unittest discover -s services\rag-service\tests -v
python -m unittest discover -s services\mcp-server\tests -v
```
