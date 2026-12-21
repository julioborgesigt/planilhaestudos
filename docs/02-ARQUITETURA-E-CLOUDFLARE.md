# 02 — Arquitetura do Sistema e Ecossistema Nativo Cloudflare

Este documento define a arquitetura de referência para transformar a planilha **Plano de Estudos 84 Dias (PCPE / CEBRASPE)** em uma plataforma web SaaS multi-usuário e multi-plano, 100% hospedada na borda da **Cloudflare**, construída com **SvelteKit 3**, **Svelte 5**, **Drizzle ORM** e **Cloudflare CLI (`cf` v1.2+)**.

---

## 1. Decisão Arquitetural Central: Monorepo Dual-Worker (`apps/web` + `workers/platform`)

> [!IMPORTANT]
> **Por que dois Workers no mesmo monorepo em vez de um único Worker?**  
> O `@sveltejs/adapter-cloudflare@10` compila a aplicação SvelteKit 3 para **Cloudflare Workers + Static Assets** (Build Output v1), gerando automaticamente o entrypoint `fetch` do Worker. Como documentado oficialmente pelo SvelteKit, **classes exportadas customizadas (`DurableObject`, `Agent`, `WorkflowEntrypoint`) e handlers não-HTTP (`scheduled`, `queue`, `email`) não são exportados diretamente pelo entrypoint gerado pelo SvelteKit**.
>
> Em vez de usar scripts frágeis de pós-build para alterar `.cloudflare/output`, utilizamos o **padrão canônico da Cloudflare de Composição Multi-Worker com Service Bindings tipados (RPC)** via `cloudflare.config.ts`:
> - **`apps/web` (SvelteKit 3 Worker + Static Assets):** serve a UI, SSR, Remote Functions (`*.remote.ts`), rotas de autenticação e acessa diretamente `D1`, `KV`, `R2`, `Workers AI`, `Vectorize`, `Queues (producer)`, `Email (send_email)`, `Rate Limiting`, `Analytics Engine`, além de consumir os Durable Objects, Agents e Workflows exportados por `workers/platform` via **RPC nativo sem latência de rede pública**.
> - **`workers/platform` (Native Cloudflare Worker):** exporta `PomodoroTimerDO`, `StudyCoachAgent`, `ImportSpreadsheetWorkflow`, `WeeklyDigestWorkflow` e os handlers `scheduled()` (Cron), `queue()` (Consumer) e `email()` (Inbound Email Routing).
> - **`packages/shared`:** biblioteca TypeScript isomórfica compartilhada contendo o schema Drizzle (`drizzle-orm/sqlite-core`), o motor puro de cálculos/fórmulas da planilha, schemas de validação (`valibot`) e tipos compartilhados.

```mermaid
flowchart TB
    subgraph Client["Cliente (Browser / PWA Mobile & Desktop)"]
        UI["Svelte 5 Runes + Tailwind v4 + Bits UI + LayerChart"]
        SW["Service Worker (Offline Cache + Queue Local)"]
        TurnstileUI["Cloudflare Turnstile Widget"]
    end

    subgraph CF_Edge["Cloudflare Developer Platform (Edge Global)"]
        subgraph WebWorker["apps/web — SvelteKit 3 (@sveltejs/adapter-cloudflare v10)"]
            Assets["Workers Static Assets (CDN Global)"]
            SSR["SSR + SvelteKit Remote Functions (*.remote.ts)"]
            Auth["Better Auth + better-auth-cloudflare"]
            RL["Rate Limiting Binding"]
        end

        subgraph PlatformWorker["workers/platform — Worker Nativo (RPC + Stateful + Async)"]
            PomodoroDO["Durable Object (SQLite + WebSockets + Alarms): PomodoroTimerDO"]
            CoachAgent["Cloudflare Agents SDK (DO): StudyCoachAgent"]
            WF1["Cloudflare Workflow: ImportSpreadsheetWorkflow"]
            WF2["Cloudflare Workflow: WeeklyDigestWorkflow"]
            QueueConsumer["Queue Consumer: indexação IA, exports, notificações"]
            CronHandler["Cron Triggers: alertas de blocos, streaks, backup D1->R2"]
            InboundEmail["Email Routing Handler: captura de informativos STF/STJ"]
        end

        subgraph DataAI["Dados, Storage, IA e Observabilidade Nativos"]
            D1[("Cloudflare D1 (SQLite + Read Replication)\nDrizzle ORM")]
            KV[("Cloudflare KV\nSessões Auth + Cache KPIs")]
            R2[("Cloudflare R2\nAnexos Caderno + .xlsx + PDFs + Backups")]
            AI["Workers AI\nbge-m3 + Llama 3.3 70B + Whisper"]
            Vec[("Cloudflare Vectorize\nBusca Semântica nos Cadernos")]
            Q[["Cloudflare Queues\nJOBS_QUEUE + JOBS_DLQ"]]
            Mail["Cloudflare Email Service\nsend_email Binding"]
            Browser["Browser Rendering + Images\nPDF Edital/Caderno + Otimização"]
            Obs["Analytics Engine + Workers Logs + OpenTelemetry Traces"]
        end
    end

    UI <-->|"HTTPS / Remote Functions"| SSR
    UI <-->|"WebSocket Hibernation (via WebWorker)"| PomodoroDO
    UI <-->|"WebSocket / Streaming RPC"| CoachAgent
    TurnstileUI -->|"Validação Token"| Auth

    WebWorker --> Assets
    SSR --> RL
    SSR <--> D1
    SSR <--> KV
    SSR <--> R2
    SSR --> AI
    SSR --> Vec
    SSR -->|"Enfileira jobs"| Q
    SSR -->|"RPC / Bindings Tipados"| PlatformWorker
    Auth --> Mail

    Q --> QueueConsumer
    QueueConsumer --> AI
    QueueConsumer --> Vec
    QueueConsumer --> R2
    QueueConsumer --> Browser
    CronHandler --> D1
    CronHandler --> R2
    CronHandler --> WF2
    WF1 --> R2
    WF1 --> D1
    WF2 --> D1
    WF2 --> AI
    WF2 --> Mail
    InboundEmail --> D1
    InboundEmail --> Q
    PomodoroDO --> D1
    CoachAgent --> D1
    CoachAgent --> Vec
    CoachAgent --> AI
    WebWorker --> Obs
    PlatformWorker --> Obs
```

---

## 2. Matriz Completa de Integrações Nativas da Cloudflare (17 Serviços)

Todas as integrações abaixo utilizam **bindings nativos** em `cloudflare.config.ts` (zero chaves de API externas para banco, fila, cache, storage, IA, busca vetorial, e-mail transacional ou rate limit):

| # | Serviço Cloudflare | Binding em `env` | Caso de Uso Concreto no Produto |
|---|---|---|---|
| 1 | **Workers + Static Assets** | `ASSETS` (automático) | Hospedagem full-stack do SvelteKit 3 (`apps/web`), servindo assets estáticos direto da CDN sem invocar CPU do Worker. |
| 2 | **Cloudflare D1** (+ Read Replication) | `DB` (`bindings.d1`) | Banco SQLite relacional principal gerenciado com **Drizzle ORM**: planos, disciplinas, ciclos, 84+ dias, 496+ blocos, cadernos, tópicos do edital e revisões. Usa D1 Sessions API (`withSession`) para leitura consistente em réplicas globais. |
| 3 | **Cloudflare KV** | `CACHE_KV` (`bindings.kv`) | `secondaryStorage` do Better Auth (validação de sessão em `< 1ms`), cache invalidável de KPIs agregados do Dashboard e catálogo público de templates de editais. |
| 4 | **Cloudflare R2** | `FILES_R2` (`bindings.r2`) | Armazenamento sem custo de *egress* para: planilhas `.xlsx` importadas/exportadas, anexos dos cadernos (PDFs grifados, mapas mentais), PDFs gerados para impressão e snapshots diários de backup do D1. |
| 5 | **Durable Objects (SQLite + WebSockets + Alarms)** | `POMODORO_DO` (`bindings.durableObject`) | Cronômetro **Pomodoro 45/15 em tempo real** sincronizado via WebSocket Hibernation entre celular e computador. Usa `state.storage.setAlarm()` para virar de foco (45m) para pausa (15m) e gravar minutos estudados no D1 mesmo se o navegador fechar. |
| 6 | **Cloudflare Agents SDK** | `STUDY_COACH` (`bindings.durableObject`) | Agente de IA stateful (`StudyCoachAgent` sobre Durable Object) especialista em banca CEBRASPE: analisa tópicos com `< 75%` de acerto, gera baterias inéditas *Certo/Errado* baseadas no caderno do aluno e propõe ajustes no Ciclo A/B. |
| 7 | **Workers AI** | `AI` (`bindings.ai`) | `@cf/baai/bge-m3` para embeddings multilíngues (pt-BR) dos cadernos/lei seca; `@cf/meta/llama-3.3-70b-instruct-fp8-fast` para resumo jurídico e questões estilo CEBRASPE; `@cf/openai/whisper-large-v3-turbo` para ditado de resumos por voz. |
| 8 | **Cloudflare Vectorize** | `NOTES_VECTORIZE` (`bindings.vectorize`) | Índice vetorial (`1024` dimensões, `cosine`, filtros por `userId`, `planId`, `disciplineSlug`) para busca semântica instantânea em todos os 12 cadernos, artigos de Lei Seca e julgados STF/STJ. |
| 9 | **Cloudflare Queues (+ DLQ)** | `JOBS_QUEUE` (`bindings.queue`) | Processamento assíncrono resiliente fora do caminho crítico HTTP: geração de embeddings no Vectorize após salvar caderno, exportação `.xlsx`/`.pdf` e envio de lotes de lembretes. |
| 10 | **Cloudflare Workflows** | `IMPORT_WORKFLOW`, `DIGEST_WORKFLOW` (`bindings.workflow`) | Orquestração durável multi-etapas com checkpoint automático: (a) importação completa de planilhas `.xlsx` customizadas do R2 para o D1; (b) fechamento semanal com diagnóstico IA e envio de relatório por e-mail. |
| 11 | **Cron Triggers** | `triggers.scheduled` | `*/15 * * * *`: verifica blocos vencidos/próximos; `0 3 * * *` (`00:00 America/Recife`): recalcula ofensiva (streak), agenda revisões espaçadas e gera snapshot D1 → R2; `0 23 * * 0`: dispara `WeeklyDigestWorkflow`. |
| 12 | **Cloudflare Email Service (Outbound)** | `SEND_EMAIL` (`bindings.sendEmail`) | Envio transacional nativo sem SMTP externo: Magic Link / código OTP de login, resumo semanal de metas líquidas e alerta diário opcional de blocos atrasados. |
| 13 | **Cloudflare Email Routing (Inbound)** | `triggers.email` | Captura de e-mails enviados para `caderno+<disciplina>@<dominio>` (ex.: newsletters do Dizer o Direito / Informativos STF/STJ), extraindo e salvando automaticamente no caderno da disciplina. |
| 14 | **Cloudflare Turnstile** | `TURNSTILE_SECRET_KEY` (`bindings.secret`) + Sitekey | Proteção anti-bot invisível em cadastro, login, recuperação/OTP e endpoints públicos. |
| 15 | **Workers Rate Limiting API** | `AUTH_LIMITER`, `AI_LIMITER` (`bindings.rateLimit`) | Limitação nativa na borda por usuário/IP (`10 req/min` para auth, `30 req/min` para IA) sem consumir leituras/escritas de KV ou D1. |
| 16 | **Browser Rendering & Cloudflare Images** | `BROWSER` (`bindings.browser`), `IMAGES` (`bindings.images`) | Renderização headless de PDFs prontos para impressão (*Caderno de Revisão Final* e *Cronograma 84 Dias*) e redimensionamento/conversão AVIF/WebP de imagens anexadas aos cadernos. |
| 17 | **Analytics Engine + Workers Observability** | `ANALYTICS` (`bindings.analyticsEngineDataset`) + `observability` | Eventos de produto de alta cardinalidade via SQL API (`Analytics Engine`) + Logs estruturados e Traces OpenTelemetry integrados nativamente ao SvelteKit 3 (`@opentelemetry/api`). |

---

## 3. Stack Tecnológica Padronizada (Versões Verificadas — Dez/2026)

| Camada | Tecnologia | Versão Alvo | Notas de Compatibilidade Críticas |
|---|---|---|---|
| **Monorepo / Pacotes** | `pnpm` Workspaces | `pnpm >= 10` (`Node >= 22.19`) | Exigido pela CLI `cf` (`^22.19.0 \|\| ^24.11.0`). Nunca rodar `cf` via Bun runtime. |
| **CLI & Config Cloudflare** | **`cf` (Cloudflare CLI)** | `^1.2.0` | Substitui o `wrangler` e `wrangler.jsonc`. Config tipada em **`cloudflare.config.ts`**. |
| **Framework Full-Stack** | **SvelteKit 3** + **Vite 8** | `@sveltejs/kit@^3.5.3`, `vite@^8.4.5` | **Não existe `svelte.config.js` no SvelteKit 3** — toda config fica em `vite.config.ts`. |
| **UI Reativa** | **Svelte 5** (Runes) | `svelte@^5.63.0` | Uso exclusivo de Runes (`$state`, `$derived`, `$effect`, `$props`) e `{#snippet}`. |
| **Adapter Cloudflare** | `@sveltejs/adapter-cloudflare` | `^10.0.1` | Integrado ao `@cloudflare/vite-plugin@^2.2.0`. Acessar bindings via `import { env } from 'cloudflare:workers'`. |
| **ORM & Migrations** | **Drizzle ORM** + **Drizzle Kit** | `drizzle-orm@^0.45.4`, `drizzle-kit@^0.31.11` | Driver `drizzle-orm/d1`. SQL gerado em `packages/shared/drizzle/` e aplicado via `cf d1 migrations apply`. |
| **Autenticação** | **Better Auth** + `better-auth-cloudflare` | `better-auth@^1.7.31`, `better-auth-cloudflare@^0.4.1` | Sessões em D1 + cache secundário em KV, Email OTP/Magic Link via `SEND_EMAIL`, OAuth Google/GitHub opcional e Turnstile. |
| **Validação (Standard Schema)** | **Valibot** | `valibot@^1.6.0` | Bundle mínimo para Workers (`~1.5 kB`) e compatível nativamente com SvelteKit 3 Remote Functions (`@standard-schema/spec`). |
| **Estilização & Componentes** | **Tailwind CSS v4** + **Bits UI** | `tailwindcss@^4.3.5`, `@tailwindcss/vite@^4.3.5`, `bits-ui@^2.24.3` | Zero-config PostCSS via `@tailwindcss/vite`; primitivos acessíveis headless para Svelte 5 (`Combobox`, `Dialog`, `Select`, `Tabs`). |
| **Gráficos & Ícones** | **LayerChart** + **Lucide Svelte** | `layerchart@^2.17.0`, `@lucide/svelte` | Gráficos nativos Svelte 5 (barras Meta vs. Estudado, donut 100 Questões, heatmap diário e curva de acerto). |
| **Agentes Stateful** | **Cloudflare Agents SDK** | `agents@^0.37.1` | Baseado em Durable Objects SQLite com streaming WebSocket/SSE nativo para o Svelte 5. |
| **Import/Export Planilha** | **SheetJS / write-excel-file / read-excel-file** (ou parser ZIP/XML leve) | Compatível com `workerd` (`nodejs_compat`) | Evitar libs legadas que dependam de `fs` síncrono; operar exclusivamente sobre `ArrayBuffer` / `ReadableStream` do R2. |
| **Testes** | **Vitest** + `@cloudflare/vitest-pool-workers` + **Playwright** | `vitest`, `@playwright/test@^1.66.1` | Testes unitários de paridade das fórmulas, testes de integração no runtime `workerd` real e testes E2E das jornadas críticas. |

---

## 4. Estrutura de Diretórios do Repositório

```text
planilhaestudos/
├── AGENTS.md                         # Regras operacionais obrigatórias para Agentes de IA
├── README.md                         # Visão geral, quickstart e índice da documentação
├── package.json                      # Scripts raiz do monorepo (dev, build, check, test, deploy)
├── pnpm-workspace.yaml               # packages: ['apps/*', 'workers/*', 'packages/*']
├── reference/
│   └── Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx
├── tools/
│   └── extract_spreadsheet.py        # Extrator auditável da planilha -> JSON canônico
├── data/
│   └── seed/
│       └── plano-pcpe-84d.json       # Seed oficial (12 disciplinas, 205 tópicos, 84 dias, 496 blocos)
├── docs/
│   ├── 01-ANALISE-PLANILHA.md
│   ├── 02-ARQUITETURA-E-CLOUDFLARE.md
│   ├── 03-MODELAGEM-DADOS-DRIZZLE.md
│   ├── 04-MOTOR-REGRAS-E-FORMULAS.md
│   ├── 05-FRONTEND-SVELTE5-UX-API.md
│   └── 06-ROADMAP-MULTI-AGENTE.md
├── packages/
│   └── shared/                       # @planilhaestudos/shared
│       ├── drizzle.config.ts
│       ├── drizzle/                  # Migrations SQL versionadas para Cloudflare D1
│       └── src/
│           ├── db/
│           │   ├── schema.ts         # Schema completo Drizzle SQLite/D1
│           │   ├── relations.ts
│           │   └── seed.ts           # Seeder idempotente consumindo plano-pcpe-84d.json
│           ├── domain/
│           │   ├── pomodoro.ts       # Fórmulas 45/15, metas líquidas e saldos
│           │   ├── status.ts         # Máquinas de estado de Agenda e Cronograma Diário
│           │   ├── cycles.ts         # Motor de recomendação dos Ciclos Paralelos A e B
│           │   ├── dashboard.ts      # Agregações de KPIs e faixas de cor (>=80%, 65-79%, <65%)
│           │   └── __tests__/        # Testes de paridade 100% contra a planilha v41
│           ├── validators/           # Schemas Valibot (Standard Schema) para Remote Functions e Filas
│           └── types/                # Tipos de mensagens de Queue, RPC e WebSocket Pomodoro
├── workers/
│   └── platform/                     # @planilhaestudos/platform-worker
│       ├── cloudflare.config.ts      # Exporta `platformWorker` (defineWorker) para cross-worker typing
│       ├── vite.config.ts
│       └── src/
│           ├── index.ts              # WorkerEntrypoint (RPC) + scheduled + queue + email + exports
│           ├── durable-objects/
│           │   └── pomodoro-timer.ts # PomodoroTimerDO (SQLite + WebSocket Hibernation + Alarms)
│           ├── agents/
│           │   └── study-coach.ts    # StudyCoachAgent (Cloudflare Agents SDK + Workers AI + Vectorize)
│           ├── workflows/
│           │   ├── import-xlsx.ts    # ImportSpreadsheetWorkflow
│           │   └── weekly-digest.ts  # WeeklyDigestWorkflow
│           ├── queues/
│           │   └── consumer.ts       # Indexação Vectorize, geração XLSX/PDF e e-mails em lote
│           └── crons/
│               └── scheduler.ts      # Alertas 15m, virada diária + backup R2, fechamento semanal
└── apps/
    └── web/                          # @planilhaestudos/web (SvelteKit 3 + Svelte 5)
        ├── cloudflare.config.ts      # Config tipada com bindings D1/KV/R2/AI/Vectorize/DO/Workflow/Email
        ├── vite.config.ts            # Config SvelteKit 3 + adapter-cloudflare v10 + Tailwind v4
        ├── _headers                  # Headers de segurança e cache para Static Assets (na raiz de apps/web!)
        └── src/
            ├── hooks.server.ts       # Sessão Better Auth, D1 Read Replication session, OpenTelemetry
            ├── app.d.ts              # Locals tipados (user, session, db)
            ├── lib/
            │   ├── server/           # Clientes D1/Drizzle, Auth, R2, AI, Vectorize, Turnstile
            │   ├── remote/           # SvelteKit Remote Functions (*.remote.ts: query, form, command)
            │   ├── components/       # Design System (#1B365D), PomodoroBar, Grids, Charts, Caderno
            │   └── stores/           # Estado reativo Svelte 5 ($state/$derived) + cliente WebSocket DO
            └── routes/               # Rotas da aplicação (ver docs/05-FRONTEND-SVELTE5-UX-API.md)
```

---

## 5. Configurações de Referência Prontas para Implementação

### 5.1 `workers/platform/cloudflare.config.ts` (Worker Nativo Stateful & Background)

```ts
import { bindings, defineConfig, defineWorker, exports, triggers } from 'cf/config';
import type { PlatformQueueMessage } from '@planilhaestudos/shared/types';
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' };

export const createPlatformWorker = (mode: string) => {
	const suffix = mode === 'staging' ? '-staging' : '';
	return defineWorker({
		name: `pcpe-platform${suffix}`,
		compatibilityDate: '2026-12-01',
		compatibilityFlags: ['nodejs_compat'],
		entrypoint,
		observability: { enabled: true },
		exports: {
			default: exports.worker(),
			PomodoroTimerDO: exports.durableObject({ storage: 'sqlite' }),
			StudyCoachAgent: exports.durableObject({ storage: 'sqlite' }),
			ImportSpreadsheetWorkflow: exports.workflow(),
			WeeklyDigestWorkflow: exports.workflow()
		},
		triggers: [
			triggers.scheduled({ schedule: '*/15 * * * *' }), // Alertas de blocos
			triggers.scheduled({ schedule: '0 3 * * *' }), // Virada diária (00:00 Recife) + Backup D1->R2
			triggers.scheduled({ schedule: '0 23 * * 0' }), // Digest semanal (Dom 20:00 Recife)
			triggers.queue({
				name: `pcpe-jobs${suffix}`,
				maxBatchSize: 10,
				maxBatchTimeout: 5,
				maxRetries: 3,
				deadLetterQueue: `pcpe-jobs-dlq${suffix}`
			}),
			triggers.email() // Inbound Email Routing para captura de informativos nos cadernos
		],
		env: {
			APP_ENV: bindings.text(mode),
			DEFAULT_TIMEZONE: bindings.text('America/Recife'),
			DB: bindings.d1({ name: `pcpe-estudos-db${suffix}` }),
			CACHE_KV: bindings.kv(),
			FILES_R2: bindings.r2({ name: `pcpe-estudos-files${suffix}` }),
			AI: bindings.ai(),
			NOTES_VECTORIZE: bindings.vectorize({ indexName: `pcpe-notes-idx${suffix}` }),
			JOBS_QUEUE: bindings.queue<PlatformQueueMessage>({ name: `pcpe-jobs${suffix}` }),
			SEND_EMAIL: bindings.sendEmail(),
			BROWSER: bindings.browser(),
			ANALYTICS: bindings.analyticsEngineDataset({ dataset: `pcpe_events${suffix}` })
		}
	});
};

export const platformWorker = createPlatformWorker('production');

export default defineConfig(({ mode }) => ({
	worker: createPlatformWorker(mode ?? 'production')
}));
```

### 5.2 `apps/web/cloudflare.config.ts` (SvelteKit 3 Worker + Static Assets)

```ts
import { bindings, defineConfig } from 'cf/config';
import type { PlatformQueueMessage } from '@planilhaestudos/shared/types';
import { createPlatformWorker } from '../../workers/platform/cloudflare.config.ts';

export default defineConfig(({ mode }) => {
	const currentMode = mode ?? 'production';
	const suffix = currentMode === 'staging' ? '-staging' : '';
	const targetPlatform = createPlatformWorker(currentMode);

	return {
		worker: {
			name: `pcpe-web${suffix}`,
			compatibilityDate: '2026-12-01',
			compatibilityFlags: ['nodejs_compat'],
			observability: { enabled: true },
			env: {
				APP_ENV: bindings.text(currentMode),
				DEFAULT_TIMEZONE: bindings.text('America/Recife'),
				PUBLIC_TURNSTILE_SITE_KEY: bindings.text('1x00000000000000000000AA'), // Substituir em prod

				// Dados, Cache e Storage
				DB: bindings.d1({ name: `pcpe-estudos-db${suffix}` }),
				CACHE_KV: bindings.kv(),
				FILES_R2: bindings.r2({ name: `pcpe-estudos-files${suffix}` }),

				// IA e Busca Semântica
				AI: bindings.ai(),
				NOTES_VECTORIZE: bindings.vectorize({ indexName: `pcpe-notes-idx${suffix}` }),
				IMAGES: bindings.images(),

				// Mensageria e E-mail Transacional Nativo
				JOBS_QUEUE: bindings.queue<PlatformQueueMessage>({ name: `pcpe-jobs${suffix}` }),
				SEND_EMAIL: bindings.sendEmail(),

				// Composição Multi-Worker Tipada (RPC, Durable Objects, Agents e Workflows)
				PLATFORM: bindings.worker({ worker: targetPlatform }),
				POMODORO_DO: bindings.durableObject({
					worker: targetPlatform,
					exportName: 'PomodoroTimerDO'
				}),
				STUDY_COACH: bindings.durableObject({
					worker: targetPlatform,
					exportName: 'StudyCoachAgent'
				}),
				IMPORT_WORKFLOW: bindings.workflow({
					worker: targetPlatform,
					exportName: 'ImportSpreadsheetWorkflow'
				}),
				DIGEST_WORKFLOW: bindings.workflow({
					worker: targetPlatform,
					exportName: 'WeeklyDigestWorkflow'
				}),

				// Segurança, Rate Limiting e Telemetria na Borda
				AUTH_LIMITER: bindings.rateLimit({ namespaceId: '1001', limit: 10, period: 60 }),
				AI_LIMITER: bindings.rateLimit({ namespaceId: '1002', limit: 30, period: 60 }),
				ANALYTICS: bindings.analyticsEngineDataset({ dataset: `pcpe_events${suffix}` }),

				// Segredos gerenciados via `cf workers secrets update`
				BETTER_AUTH_SECRET: bindings.secret(),
				TURNSTILE_SECRET_KEY: bindings.secret()
			}
		}
	};
});
```

### 5.3 `apps/web/vite.config.ts` (SvelteKit 3 + Adapter Cloudflare v10 + Tailwind v4)

> [!WARNING]
> **Atenção Agentes de IA:** No SvelteKit 3 (`@sveltejs/kit@^3.5`), `svelte.config.js` **não é mais suportado**, e as opções antigas `config` e `platformProxy` do `@sveltejs/adapter-cloudflare` **foram removidas na v10** (lançam exceção em tempo de build). Use exatamente o formato abaixo:

```ts
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter({
				persistState: { path: '../../.cloudflare/state' }, // Compartilha estado local D1/KV/R2 no monorepo!
				remoteBindings: true,
				worker: true
			}),
			compilerOptions: {
				runes: true,
				experimental: {
					async: true
				}
			},
			experimental: {
				remoteFunctions: true,
				tracing: {
					server: true
				}
			}
		})
	]
});
```

> [!TIP]
> **Estado Local Compartilhado no Monorepo:** Ao configurar `persistState: { path: '../../.cloudflare/state' }` tanto em `apps/web` quanto em `workers/platform`, ambos os Workers enxergam **o mesmo banco D1 SQLite, KV, R2 e Queues locais** durante o desenvolvimento (`pnpm dev`)!

---

## 6. Padrão de Acesso aos Bindings no SvelteKit 3 (`cloudflare:workers`)

Nunca utilize o legado `event.platform?.env`. Com `@sveltejs/adapter-cloudflare@10`, importe `env` diretamente de `cloudflare:workers`, com tipos gerados automaticamente em `.cloudflare/types/index.d.ts`:

```ts
// apps/web/src/lib/server/db.ts
import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from '@planilhaestudos/shared/db/schema';

/**
 * Cria instância Drizzle sobre D1 com suporte opcional a D1 Sessions API (Read Replication).
 * Passe o bookmark vindo do cookie `x-d1-bookmark` para garantir consistência Read-Your-Own-Writes.
 */
export function getDb(bookmark?: string) {
	const session = bookmark
		? env.DB.withSession(bookmark)
		: env.DB.withSession('first-unconstrained');

	return {
		// O session do D1 é compatível com a interface D1Database aceita pelo Drizzle
		db: drizzle(session as unknown as D1Database, { schema }),
		getBookmark: () => session.getBookmark()
	};
}
```

---

## 7. Segurança, Performance e Limites da Borda

1. **Headers de Segurança (`apps/web/_headers` na raiz do pacote, nunca em `static/`):**
   - `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` restritiva e `Cache-Control: public, max-age=31536000, immutable` para `/_app/immutable/*`.
   - Para respostas SSR dinâmicas, `hooks.server.ts` injeta CSP com nonce e cookies `HttpOnly; Secure; SameSite=Lax`.
2. **Orçamento de Tamanho do Worker (`< 3 MB` comprimido):**
   - Validação com `valibot` em vez de bibliotecas pesadas no bundle SSR.
   - Processamento pesado de geração de PDF (`BROWSER`) e planilhas grandes (`.xlsx`) isolado em `workers/platform`.
3. **Orçamento de Latência:**
   - Validação de sessão via `CACHE_KV`: `< 2 ms`.
   - Leitura do Dashboard via cache KV invalidado por tag/chave `dash:{planId}` ou query indexada em réplica D1: `< 15 ms`.
   - Registro de bloco (`study_blocks` update + `waitUntil()` para enfileirar indexação IA e telemetria no Analytics Engine): `< 30 ms` p95.
