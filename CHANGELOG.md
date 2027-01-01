# Changelog — Tarsila by AuronForge

Todas as mudanças relevantes deste projeto são documentadas neste arquivo seguindo [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [Conventional Commits](https://www.conventionalcommits.org/).

> Execute `npm run changelog` (ou `node scripts/generate-changelog.mjs --version X.Y.Z`) para gerar novas seções automaticamente a partir do Git log.

## [0.1.0] — 2027-01-01

### ✨ Novidades
- **Onda 1 (Fundação & Wireframe CLI):** monorepo TypeScript, `@tarsila/shared-schema`, `@tarsila/figcraft-adapter` sobre `figcraft-cli mcp --headless`, `IRCompiler` com Auto-Layout, `mermaid_to_board` e CLI + Preview Local com *hot-reload*.
- **Onda 2 (Alta Fidelidade, Estados & TUI):** lente `[UI]` com `ThemeComposer`, gerador de estados reais (`default`, `empty`, `loading`, `error`, `success`), versionamento com rollback não-destrutivo, exportação `.pdf`/`.fig` e TUI interativa.
- **Onda 3 (Web App Studio):** `@tarsila/api-gateway` (REST + SSE multi-projeto) e `@tarsila/web` em React + Vite com Zoom/Pan, Linha do Tempo e *Decision Log* no padrão visual *Atelier Nib / AuronForge*.
- **Onda 4 (Cocriação Visual):** *Pin-to-Prompt* com extração real de `absoluteBounds` via `inspect_document` + edição cirúrgica `ScopedDiffEngine` e entrada multimodal de esboços/prints.
- **Onda 5 (Motor de Design System & RAG):** parsers CSS/Tailwind e W3C JSON, biblioteca de presets AuronForge/usuário, modo *Criar Design System Primeiro* e `services/rag-service` em Python (SQLite FTS5 + BM25).
- **Onda 6 (Especialista):** `CritiqueEngine` com cálculo real de contraste WCAG 2.1 + 4 eixos + *Fix em 1 Clique*, Variações A/B lado a lado e `HandoffBundler` completo.
- **Onda 7 (Ecossistema MCP):** `services/mcp-server` em Python (`stdio` JSON-RPC com 8 tools) e comando `tarsila sync`.

### 🔐 Segurança & Observabilidade
- **Heimdall Auth:** integração OIDC/JWT (RS256/ES256 via JWKS do Zitadel + HS256 dev), `/.well-known/oauth-protected-resource`, enforcement de `module:tarsila` e isolamento multi-tenant por `org_id`.
- **Observabilidade & Resiliência:** `StructuredLogger` NDJSON com redação de segredos, `/metrics` (Prometheus), `/api/metrics`, `/api/ready`, `withRetry`, `CircuitBreaker`, `TokenBucketRateLimiter` e auto-recovery do worker `figcraft-cli`.
