# Contribuindo para a Tarsila (by AuronForge)

Obrigado pelo interesse em evoluir a **Tarsila**! Este guia descreve o padrão de arquitetura, commits, testes e documentação do repositório.

---

## 1. Estrutura do Monorepo

```text
tarsila/
├── packages/
│   ├── shared-schema/     # Tipos TS compartilhados (Design IR, Tokens, Session, Critique)
│   ├── figcraft-adapter/  # MCP Client Node/TS sobre `figcraft-cli mcp --headless`
│   ├── core/              # Orchestrator, IRCompiler, Design System, Critique, Heimdall, Logs/Metrics
│   └── cli/               # CLI / TUI interativa + Local Preview Server
├── apps/
│   ├── api-gateway/       # REST + SSE + Prometheus + Heimdall Multi-Tenant Guard
│   └── web/               # Studio Web em React + Vite (Brand Kit Atelier Nib)
├── services/
│   ├── rag-service/       # Python: SQLite FTS5 + BM25 (DS, UX Heuristics, WCAG)
│   └── mcp-server/        # Python: MCP Server stdio (8 tools)
├── brand/                 # Brand Kit oficial (SVGs Atelier Nib, tokens CSS/Tailwind, CLI banner)
├── docs/                  # Instalação, Uso, FAQ e Troubleshooting
└── scripts/               # Automação (geração de CHANGELOG)
```

---

## 2. Pré-requisitos & Setup Local

1. **Node.js `>= 22.0.0`** e **Python `>= 3.11`**
2. **`figcraft-cli`** instalado (veja [docs/INSTALLATION.md](./docs/INSTALLATION.md))
3. Instale e compile o projeto:

```powershell
npm install
npm run build
npm run build:web
```

---

## 3. Padrão de Commits (*Conventional Commits*)

O `CHANGELOG.md` é gerado automaticamente a partir do histórico Git. Use sempre o formato:

```text
<tipo>(<escopo>): <descrição curta no imperativo>
```

| Tipo | Quando usar | Seção no Changelog |
| :--- | :--- | :--- |
| `feat` | Nova funcionalidade (ex.: `feat(web): adicionar zoom por scroll`) | ✨ Novidades |
| `fix` | Correção de bug (ex.: `fix(critique): calibrar contraste WCAG AA`) | 🐛 Correções |
| `perf` | Otimização de desempenho | ⚡ Performance |
| `security` | Melhoria de segurança / Heimdall | 🔐 Segurança |
| `docs` | Alterações de documentação | 📚 Documentação |
| `refactor` | Refatoração sem mudança de comportamento | ♻️ Refatorações |
| `test` | Adição ou ajuste de testes | *(não entra no changelog público)* |
| `chore` | Manutenção, CI, dependências | *(não entra no changelog público)* |

---

## 4. Checklist Antes de Abrir um PR

1. **Build TypeScript + Web limpo:**
   ```powershell
   npm run build
   npm run build:web
   ```
2. **Todos os testes Node/TS passando (incluindo integração real com `figcraft-cli`):**
   ```powershell
   npm test
   ```
3. **Todos os testes Python (RAG + MCP Server E2E) passando:**
   ```powershell
   $env:PYTHONPATH = "services\rag-service\src;services\mcp-server\src"
   python -m unittest discover -s services\rag-service\tests -v
   python -m unittest discover -s services\mcp-server\tests -v
   ```
4. **Atualize o Changelog (quando preparar release):**
   ```powershell
   npm run changelog
   ```

---

## 5. Diretrizes de Design & Voz

- Todo componente visual da interface da Tarsila deve respeitar os tokens de `brand/tokens/tarsila-tokens.css` (paleta oficial **AuronForge** + símbolo **Atelier Nib**).
- Nunca escreva segredos ou tokens em logs — use sempre `StructuredLogger` (`@tarsila/core`).
- Novas rotas de API no `@tarsila/api-gateway` devem respeitar o `HeimdallAuthGuard` (`tarsila:viewer` para leitura, `tarsila:operator` para mutação) e o isolamento por `orgId`.
