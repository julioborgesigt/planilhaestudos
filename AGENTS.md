# AGENTS.md — Guia Operacional para Agentes de IA

Bem-vindo ao repositório **PlanilhaEstudos (Operação PCPE 84 Dias)**. Este arquivo define as regras técnicas inegociáveis, a organização do monorepo e o protocolo de coordenação entre múltiplos agentes de IA.

---

## 1. Leitura Obrigatória Antes de Escrever Código

Antes de iniciar qualquer tarefa, leia os documentos correspondentes ao seu escopo:
1. [`docs/01-ANALISE-PLANILHA.md`](./docs/01-ANALISE-PLANILHA.md) — Engenharia reversa das 18 abas, fórmulas Excel, validações e baseline de paridade.
2. [`docs/02-ARQUITETURA-E-CLOUDFLARE.md`](./docs/02-ARQUITETURA-E-CLOUDFLARE.md) — Arquitetura Dual-Worker (`apps/web` + `workers/platform`), 17 integrações nativas da Cloudflare e configurações exatas.
3. [`docs/03-MODELAGEM-DADOS-DRIZZLE.md`](./docs/03-MODELAGEM-DADOS-DRIZZLE.md) — Schema Drizzle ORM + Cloudflare D1, ERD, migrations e seed.
4. [`docs/04-MOTOR-REGRAS-E-FORMULAS.md`](./docs/04-MOTOR-REGRAS-E-FORMULAS.md) — Fórmulas isomórficas em TypeScript, máquina de estados do Pomodoro e casos de teste `TP-01`..`TP-07`.
5. [`docs/05-FRONTEND-SVELTE5-UX-API.md`](./docs/05-FRONTEND-SVELTE5-UX-API.md) — Svelte 5 Runes, SvelteKit 3 Remote Functions, Design System `#1B365D` e mapa de telas.
6. [`docs/06-ROADMAP-MULTI-AGENTE.md`](./docs/06-ROADMAP-MULTI-AGENTE.md) — Backlog `T-01`..`T-24`, workstreams `WS-A`..`WS-D` e critérios de aceite.

---

## 2. Invariantes Técnicos Inegociáveis (Evite Armadilhas de Versões Antigas!)

1. **Cloudflare CLI (`cf` v1.2+), NÃO Wrangler legado:**
   - Ao interagir com a Cloudflare, use sempre a CLI **`cf`** e arquivos tipados **`cloudflare.config.ts`** (`import { bindings, defineConfig } from 'cf/config'`).
   - **Nunca** crie `wrangler.toml` ou `wrangler.jsonc`.
   - Para descobrir comandos da CLI `cf`, nunca encadeie `--help` às cegas; execute: `npx cf cli search "<ação e recurso em inglês>"`, inspecione com `npx cf schema <comando>` e valide mutações com `--dry-run`.
   - Nunca execute `cf` sob o runtime do Bun (exige Node.js `>= 22.19`).

2. **SvelteKit 3 (`@sveltejs/kit@^3.5`) + `@sveltejs/adapter-cloudflare@^10`:**
   - **Não crie `svelte.config.js`** — o SvelteKit 3 removeu suporte a `svelte.config.js`; toda configuração vai dentro de `sveltekit({ ... })` em `vite.config.ts`.
   - **Não passe `config` nem `platformProxy`** para `adapter()` — essas opções foram removidas no `@sveltejs/adapter-cloudflare@10` e quebram o build. Use `{ persistState: { path: '../../.cloudflare/state' }, remoteBindings: true, worker: true }`.
   - **Não use `event.platform?.env`** — importe bindings diretamente via **`import { env, waitUntil } from 'cloudflare:workers'`**.
   - Coloque `_headers` e `_redirects` na **raiz de `apps/web/`**, nunca dentro de `apps/web/static/`.

3. **Svelte 5 Runes Puro (`svelte@^5.63`) + Remote Functions (`*.remote.ts`):**
   - **Proibido** usar sintaxe Svelte 3/4 (`export let`, `$:`, `<slot>`, `createEventDispatcher`, `svelte/store` para estado local de componentes).
   - Use exclusivamente `$props()`, `$state()`, `$derived()`, `$derived.by()`, `$effect()` e `{#snippet}` / `{@render}`.
   - Prefira **SvelteKit Remote Functions** (`query`, `command`, `form` de `$app/server` com schemas `valibot`) em `apps/web/src/lib/remote/*.remote.ts` em vez de criar rotas REST manuais para CRUD interno.

4. **Arquitetura Dual-Worker (Separação Limpa de Responsabilidades):**
   - Classes `DurableObject` (`PomodoroTimerDO`), `Agent` (`StudyCoachAgent`), `WorkflowEntrypoint` (`ImportSpreadsheetWorkflow`, `WeeklyDigestWorkflow`) e handlers `scheduled`, `queue` e `email` **devem residir em `workers/platform`**, nunca no entrypoint do SvelteKit (`apps/web`).
   - `apps/web` consome `workers/platform` via bindings tipados (`PLATFORM`, `POMODORO_DO`, `STUDY_COACH`, `IMPORT_WORKFLOW`, `DIGEST_WORKFLOW`) definidos em `cloudflare.config.ts`.

5. **Cloudflare D1 + Drizzle ORM (`drizzle-orm@^0.45`):**
   - Respeite o limite máximo de **100 parâmetros SQL por statement no D1**: todo `INSERT` em lote deve fatiar os registros (`chunkSize = Math.floor(90 / colunas)`) e executar via `db.batch([...])`.
   - Nunca use `fs` no runtime do Worker. O seed [`data/seed/plano-pcpe-84d.json`](./data/seed/plano-pcpe-84d.json) deve ser importado estaticamente pelo bundler.
   - Preserve 100% das regras matemáticas da planilha documentadas em [`docs/04-MOTOR-REGRAS-E-FORMULAS.md`](./docs/04-MOTOR-REGRAS-E-FORMULAS.md) (incluindo a regra de só somar `minutesStudied` nas horas líquidas realizadas quando `disciplineId` estiver preenchido, e o fuso `America/Recife`).

---

## 3. Protocolo de Coordenação Multi-Agente

Para permitir trabalho simultâneo sem conflitos:

1. **Respeite as fronteiras de Workstream (`docs/06-ROADMAP-MULTI-AGENTE.md`):**
   - `WS-A`: apenas `packages/shared/**`
   - `WS-B`: apenas `workers/platform/**`
   - `WS-C`: apenas `apps/web/src/lib/{server,remote}/**`, `apps/web/src/hooks.server.ts`, `apps/web/src/routes/api/**`
   - `WS-D`: apenas `apps/web/src/lib/{components,stores}/**`, `apps/web/src/routes/(app)/**`, `apps/web/src/routes/(auth)/**`, `apps/web/src/service-worker.ts`
   - Se precisar alterar um contrato compartilhado em `packages/shared/src/types` ou `validators`, faça um commit atômico isolado antes de alterar consumidores.

2. **Branches e Commits Semânticos:**
   - Nomeie branches por tarefa: `feat/T-04-drizzle-schema`, `feat/T-08-pomodoro-do`, `feat/T-17-station-hoje`.
   - Mensagens de commit no padrão Conventional Commits referenciando o ID da tarefa: `feat(T-06): implement isomorphic pomodoro and agenda status formulas`.

3. **Atualização de Status no Roadmap:**
   - Ao iniciar uma tarefa, marque `[~] Em andamento (<branch>)` na tabela de [`docs/06-ROADMAP-MULTI-AGENTE.md`](./docs/06-ROADMAP-MULTI-AGENTE.md).
   - Antes de concluir uma tarefa (Definition of Done):
     1. Regenerar tipos dos Workers (`cf workers types`).
     2. Rodar verificação estática (`pnpm typecheck` / `svelte-check`).
     3. Rodar testes (`pnpm test`), garantindo que `parity.test.ts` continue 100% verde.
     4. Validar empacotamento (`cf build`) do Worker afetado.
     5. Marcar `[x] Concluído` na tabela do roadmap.
