# 06 — Roadmap de Execução Paralela para Múltiplos Agentes de IA

Este plano de implementação foi desenhado especificamente para que **1 a 4 agentes de IA autônomos** (ou desenvolvedores humanos) trabalhem em paralelo sem conflitos de arquivos (`merge conflicts`), guiados por contratos explícitos em `packages/shared`.

---

## 1. Divisão em 4 Workstreams Independentes (Fronteiras de Arquivos)

| Workstream | Diretório Exclusivo (Ownership) | Responsabilidade |
|---|---|---|
| **`WS-A` — Core, Domínio & Dados** | `packages/shared/**` | Schema Drizzle D1, migrations SQL, batch helpers (<100 params), seeder `plano-pcpe-84d.json`, motor matemático isomórfico, validadores Valibot e testes de paridade. |
| **`WS-B` — Cloudflare Platform Worker** | `workers/platform/**` | `PomodoroTimerDO` (WebSockets + Alarms), `StudyCoachAgent` (Agents SDK + Workers AI + Vectorize), `ImportSpreadsheetWorkflow`, `WeeklyDigestWorkflow`, Queue Consumer, Cron Triggers e Email Routing. |
| **`WS-C` — SvelteKit Backend, Auth & Remote APIs** | `apps/web/cloudflare.config.ts`, `apps/web/src/hooks.server.ts`, `apps/web/src/lib/server/**`, `apps/web/src/lib/remote/**`, `apps/web/src/routes/api/**` | Integração Better Auth + Turnstile + KV + `SEND_EMAIL`, repositórios Drizzle/D1 Sessions API, Remote Functions (`*.remote.ts`), proxy WebSocket DO e feed `.ics`. |
| **`WS-D` — Svelte 5 UI, Gráficos & PWA** | `apps/web/src/lib/components/**`, `apps/web/src/lib/stores/**`, `apps/web/src/routes/(app)/**`, `apps/web/src/routes/(auth)/**`, `apps/web/src/service-worker.ts` | Design System (`#1B365D` + Dark Mode), Estação `/hoje`, Grid `/sessoes`, Dashboard LayerChart, Cronograma, Agenda, 12 Cadernos, Revisões e PWA Offline. |

```mermaid
flowchart TD
    F0["Fase 0: Bootstrap Monorepo & Contratos (T-01..T-03)\nBloqueante inicial — 1 agente"]
    F0 --> WSA["WS-A: Schema Drizzle D1, Seed & Motor de Fórmulas\n(T-04..T-07)"]
    F0 --> WSB["WS-B: Worker Nativo: DO Pomodoro, Queues & Crons\n(T-08..T-11)"]
    F0 --> WSD1["WS-D (Parte 1): Design System, Layout & Componentes Base\n(T-15..T-16)"]

    WSA --> WSC["WS-C: Better Auth, Repositórios D1 & Remote Functions\n(T-12..T-14)"]
    WSB --> WSC
    WSC --> WSD2["WS-D (Parte 2): Telas Integradas (/hoje, /, /sessoes, /cadernos)\n(T-17..T-20)"]
    WSD1 --> WSD2

    WSA --> F5["Fase 5: IA Semântica (Vectorize + Agents SDK) & Workflows .xlsx/.pdf\n(T-21..T-22)"]
    WSB --> F5
    WSD2 --> F6["Fase 6: Testes E2E, Auditoria Cloudflare & CI/CD Deploy\n(T-23..T-24)"]
    F5 --> F6
```

---

## 2. Backlog Detalhado de Tarefas Atômicas (`T-01` a `T-24`)

> **Como atualizar progresso:** Ao assumir ou concluir uma tarefa, o agente deve atualizar a coluna `Status` abaixo (`[ ] Pendente` → `[~] Em andamento (<agente/branch>)` → `[x] Concluído (<commit>)`).

### Fase 0 — Fundação do Monorepo e Contratos (`Sequencial`)

| ID | Workstream | Tarefa | Entregáveis Principais | Critério de Aceite (DoD) | Status |
|---|---|---|---|---|---|
| `T-01` | Infra | Inicializar monorepo `pnpm` (`package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`) com `packages/shared`, `workers/platform` e `apps/web` (SvelteKit 3 + Vite 8 + Tailwind v4 + `@sveltejs/adapter-cloudflare@10` + `cf@1.2`). | `pnpm-workspace.yaml`, `apps/web/vite.config.ts`, `cloudflare.config.ts` nos 2 workers | `pnpm install`, `pnpm check` e `cf build` nos dois workers rodam sem erros. | `[x] Concluído` |
| `T-02` | `WS-A` | Definir tipos compartilhados de RPC, Queue messages, WebSocket events do Pomodoro e schemas Valibot base em `packages/shared`. | `packages/shared/src/types/index.ts`, `packages/shared/src/validators/index.ts` | Tipos compilam e são importados por `apps/web` e `workers/platform` sem dependências circulares. | `[x] Concluído` |
| `T-03` | Infra | Configurar Vitest no workspace (`vitest` para domínio puro + `@cloudflare/vitest-plugin` para testes `workerd`) e scripts de geração de tipos (`cf workers types`). | `vitest.config.ts`, scripts `test` e `typecheck` na raiz | `pnpm test` e `pnpm typecheck` executam com código de saída `0`. | `[x] Concluído` |

### Fase 1 — Dados (Drizzle D1) e Motor Matemático da Planilha (`WS-A`)

| ID | Workstream | Tarefa | Entregáveis Principais | Critério de Aceite (DoD) | Status |
|---|---|---|---|---|---|
| `T-04` | `WS-A` | Implementar schema completo Drizzle SQLite/D1 conforme [`docs/03-MODELAGEM-DADOS-DRIZZLE.md`](./03-MODELAGEM-DADOS-DRIZZLE.md) e gerar a migration inicial `0000_init.sql`. | `packages/shared/src/db/schema.ts`, `relations.ts`, `packages/shared/drizzle/0000_*.sql` | `drizzle-kit generate` gera SQL limpo e `cf d1 migrations apply --local` aplica no SQLite local sem erro. | `[x] Concluído` |
| `T-05` | `WS-A` | Implementar utilitário de batching seguro para D1 (`<= 90` variáveis por `INSERT` + `db.batch()`) e o seeder `clonePcpeSeedPlan` lendo `data/seed/plano-pcpe-84d.json`. | `packages/shared/src/db/batch.ts`, `packages/shared/src/db/seed.ts` | Clona 1 plano, 12 disciplinas, 2 ciclos (17 slots), 205 tópicos, 84 dias e 496 blocos no D1 local em `< 500ms` sem erro de variáveis SQL. | `[x] Concluído` |
| `T-06` | `WS-A` | Implementar motor puro de fórmulas: Pomodoro 45/15, metas líquidas, status temporal da Agenda (`America/Recife`), status diário (`-0.01`), regra `disciplineId != null`, faixas de cor e recomendador dos Ciclos A/B. | `packages/shared/src/domain/{time,pomodoro,status,cycles,dashboard}.ts` | 100% tipado, zero dependências de runtime Node/DOM. | `[x] Concluído` |
| `T-07` | `WS-A` | Implementar suíte de testes de paridade (`TP-01` a `TP-07`) validando igualdade exata com os valores cacheados da planilha Excel v41. | `packages/shared/src/domain/__tests__/parity.test.ts` | Todos os casos `TP-01`..`TP-07` passam (`528h`, `496` blocos, `1.5h` estudadas, `60q/48c = 80%`, Criminologia `72%` alerta revisão). | `[x] Concluído` |

### Fase 2 — Worker Nativo da Plataforma Cloudflare (`WS-B` — Paralelo à Fase 1)

| ID | Workstream | Tarefa | Entregáveis Principais | Critério de Aceite (DoD) | Status |
|---|---|---|---|---|---|
| `T-08` | `WS-B` | Implementar `PomodoroTimerDO` com SQLite storage, WebSocket Hibernation API (`acceptWebSocket`) e Alarms API (`alarm()`) persistindo pomodoros concluídos no D1. | `workers/platform/src/durable-objects/pomodoro-timer.ts` | Duas conexões WebSocket simultâneas recebem o mesmo estado; `alarm()` transiciona `45m -> 15m` e atualiza `study_blocks` no D1. | `[~] Em andamento (main)` |
| `T-09` | `WS-B` | Implementar Queue Consumer (`JOBS_QUEUE`) com tratamento idempotente e DLQ para indexação vetorial (`AI` + `NOTES_VECTORIZE`), envio de e-mails (`SEND_EMAIL`) e auditoria no Analytics Engine. | `workers/platform/src/queues/consumer.ts` | Mensagens processadas com sucesso dão `msg.ack()`; falhas transitórias usam `msg.retry()`. | `[~] Em andamento (main)` |
| `T-10` | `WS-B` | Implementar Cron Triggers (`scheduled`): verificação de blocos atrasados (15m), virada diária às `00:00 America/Recife` (streaks + backup JSON comprimido do D1 no `FILES_R2`) e disparo do resumo semanal. | `workers/platform/src/crons/scheduler.ts` | Testes unitários do handler `scheduled` verificam criação do snapshot no bucket R2 emulado. | `[~] Em andamento (main)` |
| `T-11` | `WS-B` | Implementar Inbound Email Handler (`triggers.email`) para salvar informativos enviados para `caderno+<slug>@<dominio>` diretamente em `notebook_entries` + enfileirar indexação vetorial. | `workers/platform/src/email/inbound.ts` | Parse MIME extrai assunto/corpo texto limpo, localiza usuário pelo token/remetente autorizado e cria nota no caderno correto. | `[~] Em andamento (main)` |

### Fase 3 — Backend SvelteKit 3, Autenticação e Remote Functions (`WS-C`)

| ID | Workstream | Tarefa | Entregáveis Principais | Critério de Aceite (DoD) | Status |
|---|---|---|---|---|---|
| `T-12` | `WS-C` | Configurar `Better Auth` + `better-auth-cloudflare` com D1 (Drizzle adapter), `CACHE_KV` (`secondaryStorage`), Magic Link / OTP via `SEND_EMAIL`, validação Cloudflare Turnstile e `AUTH_LIMITER`. | `apps/web/src/lib/server/auth.ts`, `hooks.server.ts`, `routes/api/auth/[...all]/+server.ts` | Cadastro/login cria usuário, provisiona automaticamente o plano seed PCPE 84 Dias e mantém sessão em cookie seguro + KV. | `[ ] Pendente` |
| `T-13` | `WS-C` | Implementar camada de repositórios D1 (com `withSession` Read Replication) e Remote Functions (`dashboard.remote.ts`, `blocks.remote.ts`, `schedule.remote.ts`, `notebooks.remote.ts`, `plan.remote.ts`). | `apps/web/src/lib/server/repos/*.ts`, `apps/web/src/lib/remote/*.remote.ts` | Salvar um bloco sincroniza atomicamente `notebook_entries` (quando há disciplina + tópico), cria `revision_items` se acerto `< 75%` e invalida cache KV. | `[ ] Pendente` |
| `T-14` | `WS-C` | Implementar endpoints especiais: proxy WebSocket autenticado para `POMODORO_DO` e `STUDY_COACH`, upload/download seguro no `FILES_R2` (com otimização `IMAGES`) e feed de calendário `/api/calendar/[token].ics`. | `apps/web/src/routes/api/{pomodoro,coach,files,calendar}/**` | Feed `.ics` abre validado em clientes de calendário com os 496 blocos; upload salva e lê do R2 apenas para o dono do plano. | `[ ] Pendente` |

### Fase 4 — Interface Svelte 5, Gráficos e Experiência Offline (`WS-D`)

| ID | Workstream | Tarefa | Entregáveis Principais | Critério de Aceite (DoD) | Status |
|---|---|---|---|---|---|
| `T-15` | `WS-D` | Criar Design System com Tailwind CSS v4 + Bits UI: tokens `#1B365D` + Dark Mode (`04:00 AM` friendly), badges semânticos de status/acerto, `Combobox` de tópicos e shell responsivo com sidebar/bottom-nav. | `apps/web/src/app.css`, `apps/web/src/lib/components/ui/**`, `routes/(app)/+layout.svelte` | Navegação acessível por teclado, contraste WCAG AA em Light e Dark mode, zero flash de tema no SSR. | `[ ] Pendente` |
| `T-16` | `WS-D` | Construir `PomodoroBar.svelte` e cliente WebSocket reativo (`pomodoro.svelte.ts` com Runes `$state`) com reconexão exponencial, alerta sonoro e Web Notifications. | `apps/web/src/lib/stores/pomodoro.svelte.ts`, `components/pomodoro/PomodoroBar.svelte` | Cronômetro permanece sincronizado entre 2 abas abertas e permite lançar os minutos estudados no bloco com 1 clique. | `[ ] Pendente` |
| `T-17` | `WS-D` | Construir tela `/hoje` (Estação de Estudo Diária): timeline dos blocos do dia com destaque do bloco ativo agora, botão *"Auto-Alocar pelo Ciclo A/B"*, registro rápido de questões e `NotebookDrawer` lateral. | `apps/web/src/routes/(app)/hoje/+page.svelte` | Fluxo completo do dia (iniciar bloco -> anotar lei seca/jurisprudência -> lançar questões) funciona sem sair da tela `/hoje`. | `[ ] Pendente` |
| `T-18` | `WS-D` | Construir tela `/` (Dashboard Executivo): 6 KPIs, tabela das 12 disciplinas + linha Total/Média Geral, gráficos LayerChart (Barras Meta vs. Estudado, Donut 100 Questões e Heatmap 84 dias). | `apps/web/src/routes/(app)/+page.svelte`, `components/charts/**` | Exibe exatamente os mesmos números da aba `Dashboard` da planilha para o dataset de referência. | `[ ] Pendente` |
| `T-19` | `WS-D` | Construir `/sessoes` (Grid estilo planilha com navegação por teclado e validação em cascata `Ciclo -> Disciplina -> Tipo -> Tópico`), `/cronograma` (84 dias) e `/agenda` (5 KPIs + espelho temporal + link `.ics`). | `apps/web/src/routes/(app)/{sessoes,cronograma,agenda}/+page.svelte` | Cascata bloqueia Disciplina/Tipo antes do Ciclo, aceita tópico do edital ou texto livre e exibe alerta vermelho `< 75%`. | `[ ] Pendente` |
| `T-20` | `WS-D` | Construir `/cadernos` e `/cadernos/[slug]` (12 cadernos estruturados em Lei Seca, Jurisprudência STF/STJ, Resumo Markdown, Dúvidas, status `Sim/Não/Em revisão`, anexos R2, ditado Whisper e busca `Ctrl+K`) + Service Worker PWA offline. | `apps/web/src/routes/(app)/cadernos/**`, `apps/web/src/service-worker.ts` | Anotações sincronizadas a partir dos blocos aparecem imediatamente; edições offline sincronizam ao reconectar. | `[ ] Pendente` |

### Fase 5 — Inteligência Artificial (Agents SDK + Vectorize) e Workflows Duráveis (`WS-B` + `WS-D`)

| ID | Workstream | Tarefa | Entregáveis Principais | Critério de Aceite (DoD) | Status |
|---|---|---|---|---|---|
| `T-21` | `WS-B` + `WS-D` | Implementar `StudyCoachAgent` (Cloudflare Agents SDK) e tela `/revisoes`: fila espaçada `< 75%` + gerador interativo de baterias *Certo/Errado* estilo CEBRASPE fundamentadas no caderno do aluno (RAG via Vectorize). | `workers/platform/src/agents/study-coach.ts`, `apps/web/src/routes/(app)/revisoes/+page.svelte` | Aluno responde 5 itens Certo/Errado sobre tópico com `< 75%`, recebe correção comentada e atualiza estágio de revisão. | `[ ] Pendente` |
| `T-22` | `WS-B` + `WS-D` | Implementar `ImportSpreadsheetWorkflow` & exportador `.xlsx` / `.pdf` (Browser Rendering) + telas `/plano/{disciplinas,ciclos,edital,importar-exportar}`. | `workers/platform/src/workflows/*.ts`, `apps/web/src/routes/(app)/plano/**` | Importar `Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx` via upload R2 recria plano + sessões preenchidas com 100% de fidelidade. | `[ ] Pendente` |

### Fase 6 — Qualidade End-to-End, Segurança e Deploy Cloudflare (`Todos`)

| ID | Workstream | Tarefa | Entregáveis Principais | Critério de Aceite (DoD) | Status |
|---|---|---|---|---|---|
| `T-23` | QA | Criar suíte E2E Playwright cobrindo: onboarding com template PCPE, execução de Pomodoro, lançamento de sessão `< 75%`, verificação no Dashboard, edição no Caderno e exportação. | `apps/web/e2e/*.spec.ts`, `playwright.config.ts` | Todos os testes E2E verdes contra `vite preview` (runtime `workerd` local). | `[ ] Pendente` |
| `T-24` | Infra | Configurar pipeline GitHub Actions (`.github/workflows/ci-deploy.yml`) usando `cf build`, `cf d1 migrations apply`, `cf deploy --prebuilt` (primeiro `workers/platform`, depois `apps/web`) e previews por Pull Request. | `.github/workflows/ci-deploy.yml`, `apps/web/_headers` | Pipeline valida lint, tipos, testes de paridade, build dos 2 workers e`cf deploy --dry-run` sem erros. | `[ ] Pendente` |

---

## 3. Ordem Exata de Provisionamento e Deploy na Cloudflare (`cf` CLI v1.2+)

No primeiro deploy em uma conta Cloudflare (ou via GitHub Actions com `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`):

```bash
# 1. Criar índice Vectorize (1024 dimensões para @cf/baai/bge-m3, métrica cosine)
npx cf vectorize create --name pcpe-notes-idx --dimensions 1024 --metric cosine

# 2. Build e deploy do Worker de Plataforma (provisiona automaticamente D1, KV, R2 e Queues declarados!)
pnpm --filter @planilhaestudos/platform-worker exec cf build
pnpm --filter @planilhaestudos/platform-worker exec cf deploy --prebuilt

# 3. Aplicar migrations Drizzle no banco D1 remoto criado
DB_ID=$(npx cf d1 list | jq -r '.[] | select(.name=="pcpe-estudos-db") | .uuid')
npx cf d1 migrations apply "$DB_ID" --dir packages/shared/drizzle

# 4. Configurar segredos obrigatórios do Worker Web
echo "$BETTER_AUTH_SECRET" | pnpm --filter @planilhaestudos/web exec cf workers secrets update BETTER_AUTH_SECRET --type secret_text
echo "$TURNSTILE_SECRET_KEY" | pnpm --filter @planilhaestudos/web exec cf workers secrets update TURNSTILE_SECRET_KEY --type secret_text

# 5. Build e deploy do SvelteKit 3 Worker + Static Assets
pnpm --filter @planilhaestudos/web exec cf build
pnpm --filter @planilhaestudos/web exec cf deploy --prebuilt
```
