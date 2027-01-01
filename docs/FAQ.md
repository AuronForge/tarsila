# Dúvidas Frequentes (FAQ) — Tarsila by AuronForge

### 1. Preciso de uma chave de API de LLM para testar a Tarsila?
**Não.** Sem `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` ou `OPENAI_API_KEY`, a Tarsila entra automaticamente no modo **`offline-heuristic`**, que ainda executa todo o pipeline real sobre o `figcraft-cli` (User Flow, Wireframes, Estados Reais, Alta Fidelidade, *Pin-to-Prompt*, Design System, *Design Critique* WCAG e Handoff). Para criatividade completa com IA e leitura visual avançada de esboços, configure uma das chaves de LLM.

### 2. Qual a diferença entre `.figcraft` e `.fig`?
- **`.figcraft`** é o formato nativo e completo do **FigCraft** (sem perdas, preservando Auto-Layout, estilos, variáveis e histórico).
- **`.fig`** é uma exportação experimental gerada pelo `figcraft-cli` para compatibilidade com o Figma. A Tarsila sempre salva `.figcraft` como fonte da verdade e inclui `.fig` como extra no `export` e no pacote de **Handoff**.

### 3. O que acontece quando eu faço rollback de uma versão?
O rollback da Tarsila é **não-destrutivo** (estilo Git revert/checkout seguro): ao voltar de `v4` para `v1`, ela restaura o `.figcraft`, o IR e os previews de `v1` e grava isso como um novo snapshot `v5`. Você nunca perde `v2`, `v3` ou `v4`.

### 4. Como o *Pin-to-Prompt* evita estragar o resto da tela?
Ao renderizar cada versão, o `IRCompiler` consulta o `inspect_document` real do `figcraft-cli` e extrai os `absoluteBounds` de cada camada. Quando você clica no preview, o `VisualMappingEngine` resolve o `ref` exato daquele elemento e o `ScopedDiffEngine` restringe a mutação **apenas à subárvore daquele nó**, deixando o resto da tela intacto.

### 5. Como funciona a integração com o Heimdall?
- Em desenvolvimento local (`HEIMDALL_AUTH_MODE=off`), não exige login.
- Com `HEIMDALL_AUTH_MODE=enforced`, o Gateway valida o JWT RS256/ES256 via **JWKS do Zitadel** (`HEIMDALL_ISSUER`), exige o entitlement `module:tarsila`, aplica RBAC (`tarsila:viewer` para leitura, `tarsila:operator`/`tarsila:admin` para mutação) e **isola os diretórios de projetos por `org_id`** (Workspace Pessoal vs. Empresas sem vazamento).

### 6. Como a Tarsila se conecta com Ultron, Minerva e Alexandria?
- **Via MCP (`services/mcp-server`):** o Ultron ou qualquer agente do Hub pode chamar `create_prototype`, `critique_prototype` e `export_handoff` diretamente.
- **Com Minerva:** os arquivos `HANDOFF.md`, `preview.svg` e `tokens.css` gerados pelo Handoff Bundler podem ser publicados diretamente como artefatos compartilháveis na Minerva.
- **Com Alexandria:** decisões de design e playbooks podem ser consultados/registrados na base de conhecimento do Hub.

### 7. Meus tokens e chaves de API podem vazar nos logs?
**Não.** O `StructuredLogger` (`@tarsila/core`) aplica redação recursiva automática (`redactSensitive`) em campos como `apiKey`, `token`, `secret`, `password`, `authorization`, `cookie` e `pat`, substituindo os valores por `[REDACTED]`.
