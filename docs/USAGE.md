# Guia de Uso — Tarsila by AuronForge

A Tarsila opera com arquitetura **Core-First** em **3 canais integrados** (CLI/TUI, Web App Studio e MCP Server). Este guia mostra como extrair o máximo de cada canal.

---

## 1. Fluxo Progressivo de Cocriação

A jornada recomendada pela Tarsila evita "telas bonitas porém erradas":

1. **Descoberta & User Flow (`[PD]`):** se o pedido for vago, a Tarsila faz 2–3 perguntas cirúrgicas; se já for detalhado (ou um PRD), gera diretamente o **Mapa de Fluxo** editável via `mermaid_to_board`.
2. **Wireframe & Estados Reais (`[UX]`):** gera telas em baixa/média fidelidade com Auto-Layout e cobre estados reais (`default`, `empty`, `loading`, `error`, `success`).
3. **Design System & Alta Fidelidade (`[UI]`):** aplica presets, tokens CSS/JSON importados, orientações textuais ou cria a prancha de **Design System Primeiro**.
4. **Critique, Variações A/B & Handoff (`[CRITIQUE]`):** audita contraste WCAG 2.1, estados e consistência (com **Fix em 1 clique**), gera variantes A/B lado a lado e empacota o **Handoff** completo.

---

## 2. Canal 1 — CLI / TUI Interativa (Local-First)

Inicie uma sessão em qualquer pasta de projeto:

```powershell
npm run tarsila
```

A CLI abre automaticamente um **Preview Local com *hot-reload*** no navegador (exibido no banner) e grava tudo em `.tarsila/`.

### Comandos de Linha de Comando
| Comando | Função |
| :--- | :--- |
| `tarsila` / `tarsila chat` | Abre a TUI interativa + Preview Server local |
| `tarsila init [nome]` | Inicializa `.tarsila/` na pasta atual |
| `tarsila doctor` | Valida Node, `figcraft-cli mcp`, FigCraft desktop e LLM |
| `tarsila history` | Lista todos os snapshots salvos (`v1`, `v2`, ...) |
| `tarsila rollback <v>` | Restaura qualquer versão anterior sem apagar o histórico |
| `tarsila open` | Abre `.tarsila/current.figcraft` no FigCraft desktop |
| `tarsila export --format <fmt>` | Exporta `svg`, `png`, `pdf`, `fig` ou `figcraft` |
| `tarsila sync [--hub URL]` | Sincroniza o projeto local com o Hub AuronForge |

### Atalhos Dentro da TUI
- `/hifi [orientação]` — eleva para Alta Fidelidade (ex.: `/hifi dark mode fintech esmeralda`)
- `/states` — gera estados reais faltantes (`loading`, `error`, `success`)
- `/history` e `/rollback <v>` — navega e restaura snapshots
- `/decisions` — exibe o *Design Decision Log*
- `/export [svg|png|pdf|fig|figcraft]` — exportação rápida
- `/open` — abre no FigCraft desktop

---

## 3. Canal 2 — Web App Studio (Hub AuronForge)

Suba o servidor unificado (API Gateway + Web App buildado):

```powershell
npm run dev:api
# Acesse http://127.0.0.1:4307
```

*(Para desenvolvimento com HMR do Vite, rode `PORT=4310 npm run dev:api` em um terminal e `npm run dev:web` em outro na porta `4307`.)*

### Recursos do Studio Web
- **Projetos Multi-Sessão:** crie ou alterne projetos no seletor superior (isolados por `org_id` quando o Heimdall está ativo).
- **Canvas Interativo:** alterne entre **Telas & Estados** e **User Flow**, use **Zoom (`-`, `100%`, `+`)** e **Pan** (arraste com o mouse).
- **📍 Pin-to-Prompt:** ative o botão `📍 Pin-to-Prompt`, passe o mouse sobre qualquer elemento do preview para ver o destaque em **Ouro Forja (`#FFC400`)**, clique e digite o ajuste cirúrgico (*"destaca esse CTA em ouro"*, *"muda o texto para Começar Agora"*). Apenas aquele elemento é alterado.
- **📎 Esboço / Print:** anexe uma foto de rabisco à mão (*Esboço UX*) ou print de inspiração (*Referência UI*) direto no chat.
- **Aba `DS` (Design System):** escolha presets AuronForge, clique em **Criar Design System Primeiro** para validar tokens e componentes antes das telas, ou cole tokens **CSS/Tailwind** / **JSON W3C**.
- **Aba `Critique`:** rode o *Design Critique* (score `0–100` com contraste WCAG real) e clique em **Aplicar Fix (1 clique)** para corrigir automaticamente.
- **Variações `A/B` e `📦 Handoff`:** gere 2 variantes lado a lado ou empacote `prototype.figcraft`, `prototype.fig`, `preview.svg`, `preview.png`, `tokens.css`, `tokens.json`, `design-ir.json` e `HANDOFF.md`.

---

## 4. Canal 3 — MCP Server (IDEs & Agentes do Hub)

Com o MCP configurado (veja [docs/INSTALLATION.md](./INSTALLATION.md)), outros agentes podem chamar:

- `create_prototype(projectName, prompt)` — cria projeto + User Flow + Wireframes
- `iterate_screen(projectId, prompt, targetRef?)` — itera tela ou aplica *Pin-to-Prompt*
- `promote_hifi(projectId, direction?)` — eleva para Alta Fidelidade
- `manage_design_system(mode, ...)` — lista presets, cria DS primeiro ou importa CSS/JSON
- `critique_prototype(projectId, applyIssueId?)` — audita e aplica fix em 1 clique
- `export_handoff(projectId)` — gera pacote completo para agentes de código
- `search_design_knowledge(query, kind?)` — consulta a base RAG Python (AuronForge DS, Nielsen, WCAG)

---

## 5. Observabilidade & Monitoramento

- **Liveness:** `GET http://127.0.0.1:4307/api/health`
- **Readiness:** `GET http://127.0.0.1:4307/api/ready`
- **Métricas JSON:** `GET http://127.0.0.1:4307/api/metrics`
- **Métricas Prometheus:** `GET http://127.0.0.1:4307/metrics`
- **Descoberta OAuth 2.1 (Heimdall):** `GET http://127.0.0.1:4307/.well-known/oauth-protected-resource`
