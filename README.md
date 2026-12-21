# Plataforma de Estudos 84 Dias — Operação Delegado PCPE (Cloudflare Edge + SvelteKit 3)

Transformação completa da planilha **`Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx`** (18 abas, regime Pomodoro 45/15, dois ciclos paralelos, 84 dias, 496 blocos, 12 disciplinas e 205 tópicos do edital CEBRASPE) em uma **aplicação web moderna, colaborativa, offline-capable e 100% nativa na borda da Cloudflare**.

---

## Destaques do Produto

- **Paridade Matemática de 100% com a Planilha Oficial:** 704h brutas → **528,00h líquidas** (fator Pomodoro `45/60 = 0,75`), dois ciclos paralelos (**Ciclo A Núcleo Duro 13h** + **Ciclo B Complementares 7h**), máquina de estados temporal da Agenda em `America/Recife`, semáforos de desempenho e gatilho automático `< 75%` de acerto.
- **Superpoderes além do Excel:**
  - **Estação Diária (`/hoje`) com Pomodoro 45/15 em Tempo Real:** sincronizado entre celular e computador via **Cloudflare Durable Objects + WebSockets + Alarms** (continua contando mesmo se fechar a aba).
  - **12 Cadernos Jurídicos Relacionais + Busca Semântica IA:** vínculo por chave estrangeira real (eliminando o risco de desalinhamento do `INDEX/MATCH` da coluna oculta `Chave_Sync`), anexos PDF/imagens no **Cloudflare R2**, ditado por voz (**Workers AI Whisper**) e busca conceitual instantânea em Lei Seca e Jurisprudência STF/STJ via **Cloudflare Vectorize**.
  - **Fila de Revisão `< 75%` & Mentor Banca CEBRASPE:** agente stateful (**Cloudflare Agents SDK**) que gera baterias *Certo/Errado* inéditas a partir das próprias anotações e pontos fracos do aluno.
  - **Importação/Exportação `.xlsx` e Apostilas `.pdf`:** migração fiel da planilha preenchida via **Cloudflare Workflows** e geração de PDFs de revisão via **Cloudflare Browser Rendering**.

---

## Stack Tecnológica (Dez/2026)

- **Frontend & Full-Stack:** [Svelte 5](https://svelte.dev) (Runes) + [SvelteKit 3](https://svelte.dev/docs/kit) (Remote Functions `*.remote.ts` + OpenTelemetry) + [Vite 8](https://vite.dev) + [Tailwind CSS v4](https://tailwindcss.com) + [Bits UI](https://bits-ui.com) + [LayerChart](https://www.layerchart.com)
- **Banco de Dados & ORM:** [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite Edge + Read Replication) + [Drizzle ORM](https://orm.drizzle.team) (`drizzle-orm/d1`)
- **Autenticação & Segurança:** [Better Auth](https://www.better-auth.com) (`better-auth-cloudflare`) + **Cloudflare Turnstile** + **Workers Rate Limiting**
- **Infraestrutura 100% Nativa Cloudflare (`cf` CLI v1.2 + `cloudflare.config.ts`):**
  Workers + Static Assets · Service Bindings (RPC) · D1 · KV · R2 · Durable Objects (SQLite + WebSockets + Alarms) · Cloudflare Agents SDK · Workers AI · Vectorize · Queues (+ DLQ) · Workflows · Cron Triggers · Email Service (`send_email` + Inbound Email Routing) · Browser Rendering · Images · Analytics Engine · Workers Observability.

---

## Mapa da Documentação e Artefatos do Repositório

| Arquivo | Descrição |
|---|---|
| [`AGENTS.md`](./AGENTS.md) | **Leitura obrigatória para Agentes de IA:** invariantes técnicos, regras SvelteKit 3 / `cf` CLI / D1 e protocolo de branches/locks. |
| [`docs/01-ANALISE-PLANILHA.md`](./docs/01-ANALISE-PLANILHA.md) | Engenharia reversa completa das 18 abas, fórmulas, validações `x14:dataValidation`, paleta `#1B365D` e valores de teste de paridade. |
| [`docs/02-ARQUITETURA-E-CLOUDFLARE.md`](./docs/02-ARQUITETURA-E-CLOUDFLARE.md) | Arquitetura Monorepo Dual-Worker (`apps/web` + `workers/platform`), matriz de 17 serviços Cloudflare e `cloudflare.config.ts` / `vite.config.ts`. |
| [`docs/03-MODELAGEM-DADOS-DRIZZLE.md`](./docs/03-MODELAGEM-DADOS-DRIZZLE.md) | Schema completo Drizzle ORM para D1, diagrama ER, chunking `< 100` variáveis SQL, migrations e algoritmo de seed. |
| [`docs/04-MOTOR-REGRAS-E-FORMULAS.md`](./docs/04-MOTOR-REGRAS-E-FORMULAS.md) | Especificação em TypeScript puro de todas as fórmulas, recomendador dos Ciclos A/B, `PomodoroTimerDO` e suíte de paridade `TP-01`..`TP-07`. |
| [`docs/05-FRONTEND-SVELTE5-UX-API.md`](./docs/05-FRONTEND-SVELTE5-UX-API.md) | Padrões Svelte 5 Runes + Remote Functions, Design System (Light/Dark `04:00 AM`), especificação de todas as rotas e PWA offline. |
| [`docs/06-ROADMAP-MULTI-AGENTE.md`](./docs/06-ROADMAP-MULTI-AGENTE.md) | Plano de execução em 4 workstreams paralelos (`WS-A`..`WS-D`), 24 tarefas atômicas (`T-01`..`T-24`) e pipeline CI/CD com `cf deploy`. |
| [`reference/Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx`](./reference/Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx) | Planilha original de referência preservada intacta para auditoria e testes E2E de importação. |
| [`tools/extract_spreadsheet.py`](./tools/extract_spreadsheet.py) | Script determinístico em Python (`openpyxl`) que extrai os dados estáticos e exemplos da planilha para JSON. |
| [`data/seed/plano-pcpe-84d.json`](./data/seed/plano-pcpe-84d.json) | Seed canônico gerado (12 disciplinas, 2 ciclos, 205 tópicos do edital, 4 feriados, 3 templates de blocos, 84 dias e 3 sessões exemplo). |

---

## Como Regenerar e Verificar o Seed da Planilha

```bash
python3 tools/extract_spreadsheet.py \
  reference/Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx \
  data/seed/plano-pcpe-84d.json
```

## Como Agentes de IA Devem Iniciar a Implementação

1. Leia [`AGENTS.md`](./AGENTS.md) e [`docs/06-ROADMAP-MULTI-AGENTE.md`](./docs/06-ROADMAP-MULTI-AGENTE.md).
2. Comece pela **Fase 0 (`T-01` a `T-03`)** para inicializar o workspace `pnpm`.
3. Uma vez concluída a Fase 0, até **4 agentes** podem executar simultaneamente os workstreams `WS-A`, `WS-B`, `WS-C` e `WS-D`.
