# 05 — Arquitetura Frontend (Svelte 5 + SvelteKit 3), UX/UI e Contratos de API

Este documento especifica a experiência do usuário, o Design System, o mapa completo de rotas, os padrões obrigatórios de **Svelte 5 (Runes)** e **SvelteKit 3 (Remote Functions)** e os contratos de comunicação em tempo real.

---

## 1. Convenções Obrigatórias de Svelte 5 e SvelteKit 3

### 1.1 Svelte 5 Runes Puro (Proibido Sintaxe Legada Svelte 3/4)
- **Props:** `let { block, onSave }: Props = $props();` (proibido `export let`).
- **Estado local:** `let minutes = $state(0);`
- **Estado derivado:** `let accuracy = $derived(resolved > 0 ? correct / resolved : null);`
- **Snippets em vez de Slots:** `{#snippet header()}...{/snippet}` e `{@render children?.()}` (proibido `<slot>`).
- **Eventos:** callbacks tipados via props (`onclick`, `onsave`) — proibido `createEventDispatcher`.

### 1.2 SvelteKit 3 Remote Functions (`src/lib/remote/*.remote.ts`)
Com `experimental: { remoteFunctions: true }` e `compilerOptions: { experimental: { async: true } }` habilitados em `vite.config.ts`, toda leitura e mutação tipada entre UI e servidor usa **Remote Functions** validadas com **Valibot** (`@standard-schema/spec`), evitando boilerplate manual de `fetch('/api/...')`:

- **`query(schema, fn)`:** leituras tipadas com cache e invalidação granular (`getDashboardSummary`, `getDayWorkspace`, `searchNotebooksSemantic`).
- **`command(schema, fn)`:** mutações rápidas inline com UI otimista, como editar células da grade de sessões (`updateStudyBlockCell`, `toggleEditalTopicCheck`, `updateNotebookEntry`).
- **`form(schema, fn)`:** formulários progressivos com suporte sem JS (`createStudyPlanForm`, `loginOtpForm`).

```ts
// Exemplo de contrato: apps/web/src/lib/remote/blocks.remote.ts
import * as v from 'valibot';
import { command, getRequestEvent, query } from '$app/server';
import { env, waitUntil } from 'cloudflare:workers';
import { UpdateBlockSchema } from '@planilhaestudos/shared/validators';

export const updateStudyBlock = command(UpdateBlockSchema, async (input) => {
	const { locals } = getRequestEvent();
	if (!locals.user) throw new Error('Unauthorized');

	// 1. Atualiza study_blocks + sincroniza notebook_entries + revision_items (< 75%) via D1 batch
	const result = await locals.repos.blocks.updateAndSync(locals.user.id, input);

	// 2. Pós-processamento não bloqueante na borda (< 30ms de resposta!)
	waitUntil(
		Promise.all([
			env.CACHE_KV.delete(`dash:${result.planId}`),
			result.notebookChanged
				? env.JOBS_QUEUE.send({ type: 'INDEX_NOTEBOOK_VECTOR', entryId: result.notebookEntryId })
				: Promise.resolve(),
			Promise.resolve(
				env.ANALYTICS.writeDataPoint({
					blobs: ['block_updated', result.planId, result.disciplineSlug ?? 'none'],
					doubles: [input.minutesStudied ?? 0, input.questionsResolved ?? 0],
					indexes: [locals.user.id]
				})
			)
		])
	);

	return result;
});
```

### 1.3 Endpoints HTTP / WebSocket (`+server.ts`)
Usar `+server.ts` **apenas** onde protocolos externos exigem URL HTTP bruta ou upgrade WebSocket:
1. `/api/auth/[...all]/+server.ts` — handler do `Better Auth`.
2. `/api/pomodoro/[planId]/ws/+server.ts` — valida sessão do usuário e faz proxy de upgrade WebSocket direto para `env.POMODORO_DO.get(id).fetch(request)`.
3. `/api/coach/[planId]/ws/+server.ts` — canal streaming WebSocket/SSE para o `StudyCoachAgent` (Cloudflare Agents SDK).
4. `/api/files/[...key]/+server.ts` — upload/download autenticado de anexos no `FILES_R2` com headers de cache e transformação opcional via `IMAGES`.
5. `/api/calendar/[token].ics/+server.ts` — feed iCalendar dinâmico da Agenda (496 blocos) para assinatura no Google Calendar / Apple Calendar.

---

## 2. Design System — "Estação Tática de Estudos"

- **Identidade Visual:** inspirada na paleta extraída da planilha oficial (`#1B365D` Azul Marinho Institucional PCPE) combinada com neutros `Slate` de alto contraste e destaque Âmbar/Ouro (`#D97706`) para foco ativo.
- **Modo Escuro Nativo (Requisito Ergonômico Real):** o Bloco 1 da planilha começa às **`04:00` da manhã**. O tema escuro (`#0B1120` superfície base, `#111827` cards, bordas `#1E293B`) evita fadiga visual em sessões de madrugada e alterna sem flash no SSR via cookie/preferência.
- **Tipografia:** `Plus Jakarta Sans` ou `Inter` para interface + **`JetBrains Mono`** (ou `tabular-nums` obrigatório) para cronômetro Pomodoro, horários `04:00 – 06:00`, horas líquidas, saldos e percentuais.
- **Tokens Semânticos de Desempenho (100% fiéis à planilha):**
  - `status-concluido` / `band-good` (`>= 80%`): Emerald (`#10B981` / `#059669`).
  - `status-parcial` / `band-warning` (`65%–79,99%`): Amber (`#F59E0B` / `#D97706`).
  - `status-execucao` (bloco ativo agora): Blue pulsante (`#3B82F6`).
  - `status-atrasado` / `band-critical` (`< 65%` no Dashboard; `< 75%` alerta de revisão): Rose/Red (`#EF4444` / `#DC2626`).
  - `status-agendado`: Slate neutro (`#64748B`).

---

## 3. Mapa Completo de Rotas e Especificação de Telas

```mermaid
flowchart LR
    Auth["/login & /onboarding"] --> Hoje["/hoje\nEstação do Dia + Pomodoro"]
    Hoje --> Dash["/\nDashboard Executivo"]
    Hoje --> Sessoes["/sessoes\nGrid 496 Blocos"]
    Hoje --> Crono["/cronograma\n84 Dias"]
    Hoje --> Agenda["/agenda\nEspelho + .ics"]
    Hoje --> Cadernos["/cadernos/[slug]\n12 Cadernos + Busca IA"]
    Hoje --> Revisoes["/revisoes\nFila <75% + Coach CEBRASPE"]
    Dash --> Plano["/plano/*\nCiclos, Pesos, Edital, .xlsx"]
```

### 3.1 `/hoje` — Estação de Estudo Diária (Tela Principal de Uso Diário)
Une o melhor de `Registro de Sessões`, `Ciclo e Pesos` e `Cadernos` em uma única tela sem fricção:
- **Barra Superior Fixa do Pomodoro 45/15 (`PomodoroBar.svelte`):** conectada via WebSocket ao `PomodoroTimerDO`. Mostra o bloco selecionado, contagem regressiva `45:00` (Foco) / `15:00` (Pausa), indicador `1/2 Pomodoros` (para blocos de `90 min`), alerta sonoro discreto + Web Notification na transição e botão *"Concluir e Lançar 90 min"*.
- **Linha do Tempo dos Blocos de Hoje (5, 6 ou 9 cards):** destaca automaticamente o card cujo horário (`04:00 – 06:00`, etc.) contém o minuto atual em `America/Recife`.
- **Botão "Auto-Alocar pelo Ciclo A/B":** preenche com 1 clique `Ciclo`, `Disciplina` e `Tipo de Estudo` sugeridos pelo cursor dos Ciclos Paralelos.
- **Gaveta Lateral do Caderno (`NotebookDrawer.svelte`):** ao selecionar a disciplina e o tópico do edital no bloco atual, o candidato já abre ao lado os 4 campos do caderno (*Artigos de Lei Seca*, *Jurisprudência STF/STJ*, *Resumo* e *Dúvidas*) com salvamento automático (`debounce 600ms`).

### 3.2 `/` — Dashboard Executivo (Paridade Total com Aba 1 + Gráficos Interativos)
- **Cabeçalho do Plano:** título, banca, contagem regressiva de dias até a prova (`13/03/2027`), barra global de `528h` líquidas e seletor rápido de plano.
- **6 Cards de KPIs:** `Dias de Preparação (84)`, `Horas Líquidas Planejadas (528,0h)`, `Horas Líquidas Estudadas`, `% Concluído`, `Questões Resolvidas`, `% Acerto Geral`.
- **Tabela Resumo por Disciplina (12 linhas + Total/Média Geral):** `Questões Prova`, `Peso (%)`, `Horas/Ciclo`, `Meta Líquida`, `Horas Estudadas` (com mini barra de progresso), `Questões`, `Acertos` e badge colorido de `% Acerto` (`>=80%`, `65-79,9%`, `<65%`). Clicar na disciplina abre `/cadernos/[slug]`.
- **Gráficos LayerChart (Svelte 5 SVG responsivo):**
  1. **Barras Agrupadas/Sobrepostas:** *Meta de Horas Líquidas vs. Horas Estudadas* pelas 12 disciplinas.
  2. **Donut Interativo:** *Distribuição da Prova (100 Questões)* separado visualmente entre Núcleo Duro (`64%`) e Complementares (`36%`).
  3. **Card Regime Pomodoro 45/15 + Heatmap de Consistência (12 semanas × 7 dias):** visão estilo GitHub dos 84 dias.

### 3.3 `/sessoes` — Registro de Sessões (Modo Planilha de Alta Velocidade)
Para quem gosta da produtividade de planilha no desktop:
- Grade editável por teclado (`Setas`, `Tab`, `Enter`, `Esc`) para os 496 blocos, agrupada por semana (`Semana 1` … `Semana 12`) ou filtrável por data/disciplina/status.
- **Cascata de validação fiel à planilha (e aprimorada):**
  1. Escolher `Ciclo` (`Núcleo Duro`, `Complementares`, `Simulado`) habilita `Disciplina` e `Tipo de Estudo`.
  2. `Disciplina` filtra pelo grupo do Ciclo selecionado (`Simulado` exibe todas).
  3. `Assunto / Tópico` abre um `Combobox` (Bits UI) com os tópicos do edital daquela disciplina, permitindo busca fuzzy **ou** digitação de texto livre.
- Exibe instantaneamente `% Acerto`, semáforo de tempo (`verde / amarelo / vermelho`) e o alerta vermelho `"Realizar mais questões do referido tema"` quando `< 75%`.

### 3.4 `/cronograma` — Cronograma Diário (84 Dias)
- Tabela completa dos 84 dias (`Dia #1` a `Dia #84`) + linha fixa de `TOTAL` (`704h` brutas / `528h` líquidas).
- Permite alternar o `Tipo de Dia` (ex.: transformar uma sexta em feriado de `12h` brutas ou um dia de imprevisto em meta reduzida), recalculando automaticamente as metas líquidas das 12 disciplinas!

### 3.5 `/agenda` — Agenda Geral e Sincronização Externa
- 5 KPIs no topo: `Total de Blocos`, `Concluídos`, `Parciais`, `Em Execução`, `% Cumprimento`.
- Visão Lista ou Semana com atualização automática a cada 60 segundos do status temporal (`Em execução` / `Pendente (Atrasado)`).
- Botão **"Sincronizar com Google Calendar / Apple Calendar"** gerando URL privada `/api/calendar/[token].ics`.

### 3.6 `/cadernos` e `/cadernos/[slug]` — Os 12 Cadernos Jurídicos + IA
- Navegação lateral pelas 12 disciplinas com contador de notas e filtro por status de revisão (`Sim`, `Não`, `Em revisão`).
- **Busca Semântica Global (`Ctrl+K`):** consulta o **Cloudflare Vectorize** (`@cf/baai/bge-m3`) para achar anotações por conceito jurídico em milissegundos, mesmo sem palavras exatas.
- **Ditado por Voz:** grava áudio curto no navegador → transcreve via **Workers AI Whisper** → insere no campo *Resumo do Dia*.
- **Anexos R2:** upload drag-and-drop de imagens/PDFs por anotação.
- **Exportar Caderno PDF:** gera apostila limpa de revisão pré-prova via **Cloudflare Browser Rendering**.

### 3.7 `/revisoes` — Fila de Revisão `< 75%` & Mentor IA CEBRASPE (`StudyCoachAgent`)
- Lista priorizada de revisões pendentes geradas automaticamente quando uma bateria teve `< 75%` de acerto ou quando uma nota foi marcada `"Em revisão"`.
- **Simulador Rápido Certo/Errado CEBRASPE:** o `StudyCoachAgent` lê os artigos de Lei Seca, Jurisprudência e Dúvidas anotados pelo próprio aluno naquele tópico e gera 5 assertivas inéditas estilo CEBRASPE (*uma errada anula uma certa* opcional!) com gabarito comentado.

### 3.8 `/plano/*` — Configurador, Edital Verticalizado e Import/Export `.xlsx`
- `/plano/disciplinas` e `/plano/ciclos`: edição de pesos, questões na prova, horas por ciclo e reordenação drag-and-drop dos slots dos Ciclos A e B.
- `/plano/edital`: os 205 tópicos verticalizados com barra de cobertura por disciplina (`Teoria`, `Lei Seca`, `Jurisprudência`, `Questões` + % de acerto acumulado em cada tópico!).
- `/plano/importar-exportar`:
  - **Importar `.xlsx`:** faz upload da planilha v41 preenchida para o R2 e dispara o `ImportSpreadsheetWorkflow` para migrar sessões e anotações existentes sem perder nada.
  - **Exportar `.xlsx`:** gera planilha Excel compatível com a estrutura de 18 abas no R2 para backup offline do usuário.

---

## 4. Resiliência Offline / PWA

- Manifesto PWA + Service Worker nativo do SvelteKit (`src/service-worker.ts`): faz precache do shell da aplicação, fontes e do snapshot JSON do dia atual (`/hoje`) e catálogo de tópicos do edital.
- Se a conexão cair durante uma sessão de estudo, lançamentos de minutos/questões e edições de caderno são guardados em fila `IndexedDB` local e sincronizados automaticamente via Remote `command` assim que a rede retornar.
