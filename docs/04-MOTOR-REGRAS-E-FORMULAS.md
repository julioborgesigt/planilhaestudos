# 04 — Motor de Regras de Negócio, Fórmulas e Cronômetro Pomodoro

Todo o comportamento analítico e operacional da planilha deve residir em **funções TypeScript puras, determinísticas e isomórficas** dentro de `packages/shared/src/domain/`. Dessa forma, **o mesmo código** roda no servidor (`apps/web` e `workers/platform`), no cliente Svelte 5 (feedback instantâneo otimista) e na suíte Vitest.

---

## 1. Conversor Temporal Consciente de Fuso Horário (`America/Recife`)

Workers na Cloudflare executam com relógio `UTC` (`Date.now()`). Como as janelas da planilha (`04:00 – 06:00`, `18:00 – 20:00`) estão no horário local do candidato (`America/Recife`), **nunca** compare `new Date().getHours()` diretamente no servidor.

```ts
// packages/shared/src/domain/time.ts
export interface LocalClock {
	todayIso: string; // "2026-12-21"
	minutesSinceMidnight: number; // 0..1439 (ex: 06:30 -> 390)
}

export function getLocalClock(now: Date, timeZone = 'America/Recife'): LocalClock {
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(now);

	const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
	const todayIso = `${get('year')}-${get('month')}-${get('day')}`;
	const minutesSinceMidnight = Number(get('hour')) * 60 + Number(get('minute'));

	return { todayIso, minutesSinceMidnight };
}

export function parseHhMmToMinutes(hhmm: string): number {
	const [h, m] = hhmm.trim().split(':').map(Number);
	return h * 60 + m;
}
```

---

## 2. Paridade Matemática de Fórmulas da Planilha

### 2.1 Regime Pomodoro e Metas Diárias (`pomodoro.ts`)
- **Fator líquido:**
  $$\text{netFactor} = \frac{\text{studyMin}}{\text{studyMin} + \text{breakMin}} = \frac{45}{45 + 15} = 0,75$$
- **Meta líquida do dia (minutos e horas):**
  $$\text{netTargetMinutes} = \text{round}(\text{grossTargetMinutes} \times \text{netFactor})$$
  - Dia Útil: `420 min (7h) * 0.75 = 315 min (5,25h)`
  - Domingo: `600 min (10h) * 0.75 = 450 min (7,50h)`
  - Sábado / Feriado: `720 min (12h) * 0.75 = 540 min (9,00h)`

### 2.2 Pesos, Metas por Disciplina e Giros Previstos (`cycles.ts`)
Equivalente exato da aba `Ciclo e Pesos` (`C5:G16`):

```ts
export interface DisciplineMetricsInput {
	slug: string;
	examQuestions: number;
	hoursPerCycle: number;
	studiedMinutesWithDiscipline: number;
	questionsResolved: number;
	questionsCorrect: number;
}

export function computeDisciplineTargets(
	disciplines: DisciplineMetricsInput[],
	totalPlanNetHours: number // 528.0 no plano PCPE
) {
	const totalQuestions = disciplines.reduce((acc, d) => acc + d.examQuestions, 0);
	const totalCycleHours = disciplines.reduce((acc, d) => acc + d.hoursPerCycle, 0);

	return disciplines.map((d) => {
		const examWeight = totalQuestions > 0 ? d.examQuestions / totalQuestions : 0;
		const cycleShare = totalCycleHours > 0 ? d.hoursPerCycle / totalCycleHours : 0;
		const targetNetHours = cycleShare * totalPlanNetHours;
		const predictedCycles = d.hoursPerCycle > 0 ? targetNetHours / d.hoursPerCycle : 0;
		const studiedNetHours = d.studiedMinutesWithDiscipline / 60;
		const completionRatio = targetNetHours > 0 ? studiedNetHours / targetNetHours : 0;
		const accuracy =
			d.questionsResolved > 0 ? d.questionsCorrect / d.questionsResolved : null;

		return {
			...d,
			examWeight, // Ex: Penal = 15/100 = 0.15
			targetNetHours, // Ex: Penal = (3/20)*528 = 79.2h
			predictedCycles, // Ex: 79.2 / 3 = 26.4 giros
			studiedNetHours,
			completionRatio,
			accuracy,
			accuracyBand: classifyAccuracyBand(accuracy)
		};
	});
}
```

### 2.3 Regra de Contagem de Horas Realizadas (`SUMIFS` com Disciplina Preenchida)
> [!IMPORTANT]
> Na planilha (`Dashboard!F6`, `G11:G22` e `Cronograma Diário!G5:G88`), minutos lançados na coluna `H` **só são contabilizados** se a coluna `Disciplina` (`F`) estiver preenchida (`"<>""`).  
> - **Regra no código:** `const validMinutes = block.disciplineId ? (block.minutesStudied ?? 0) : 0;`
> - **Proteção de UX:** Se o usuário digitar `minutesStudied > 0` sem escolher `disciplineId` (ou salvar `questionsResolved > 0` com `minutesStudied == null`), a interface exibe um alerta claro na linha para evitar perda silenciosa de horas no Dashboard.

### 2.4 Máquina de Estados dos Blocos — `Agenda!H8:H503` (`status.ts`)

```ts
export type AgendaBlockStatus =
	| 'concluido' // "Concluído"
	| 'parcial' // "Parcial"
	| 'em_execucao' // "Em execução"
	| 'pendente_atrasado' // "Pendente (Atrasado)"
	| 'agendado'; // "Agendado"

export function computeBlockAgendaStatus(
	block: {
		date: string;
		startTime: string;
		endTime: string;
		plannedMinutes: number;
		minutesStudied: number | null;
	},
	clock: LocalClock
): AgendaBlockStatus {
	const studied = block.minutesStudied ?? 0;

	if (studied >= block.plannedMinutes) return 'concluido';
	if (studied > 0) return 'parcial';

	const startMin = parseHhMmToMinutes(block.startTime);
	const endMin = parseHhMmToMinutes(block.endTime);

	if (
		block.date === clock.todayIso &&
		clock.minutesSinceMidnight >= startMin &&
		clock.minutesSinceMidnight < endMin
	) {
		return 'em_execucao';
	}

	if (
		block.date < clock.todayIso ||
		(block.date === clock.todayIso && clock.minutesSinceMidnight >= endMin)
	) {
		return 'pendente_atrasado';
	}

	return 'agendado';
}
```

### 2.5 Máquina de Estados do Dia — `Cronograma Diário!K5:K88`
Equivalente exato de `=IF(G5=0,"Pendente",IF(G5>=F5-0.01,"Concluído","Parcial"))`:

```ts
export type StudyDayStatus = 'pendente' | 'parcial' | 'concluido';

export function computeStudyDayStatus(
	realizedNetHours: number,
	targetNetHours: number
): StudyDayStatus {
	if (realizedNetHours <= 0) return 'pendente';
	if (realizedNetHours >= targetNetHours - 0.01) return 'concluido';
	return 'parcial';
}
```

### 2.6 Faixas de Desempenho e Gatilho Pedagógico `< 75%`
1. **No Registro de Sessões (`K` e `M`):**
   - Se `questionsResolved > 0` e `(questionsCorrect / questionsResolved) < plan.reviewThreshold (0.75)`:
     - Mensagem automática: `"Realizar mais questões do referido tema"`.
     - Efeito colateral transacional ao salvar o bloco: cria/atualiza automaticamente um item em `revision_items` agendado para `dueDate = addDays(block.date, 1)` (`reason = 'low_accuracy'`).
2. **No Dashboard (`J11:J22`):**
   - `accuracy === null` → `'neutral'` (sem questões ainda)
   - `accuracy >= 0.80` → `'good'` (verde)
   - `accuracy >= 0.65 && accuracy < 0.80` → `'warning'` (amarelo/âmbar)
   - `accuracy < 0.65` → `'critical'` (vermelho)

---

## 3. Motor Inteligente de Recomendação dos Dois Ciclos Paralelos (A e B)

Na planilha, o candidato consulta visualmente a aba `Ciclo e Pesos` (`A21:I30`) para decidir qual disciplina alocar no próximo bloco vazio. Na plataforma web, oferecemos o botão **"Preencher com Próximo Passo do Ciclo"** (individual ou para o dia inteiro):

1. Calcula a proporção acumulada entre horas estudadas no **Ciclo A (Núcleo Duro, alvo `13/20 = 65%`)** e no **Ciclo B (Complementares, alvo `7/20 = 35%`)**.
2. Se `shareNucleoDuro <= 0.65` (ou se o bloco for de `90 min`, ideal para os slots de `1,5h` do Ciclo A), sugere o slot atual de `plan_cycles(code='A').currentSlotOrder`.
3. Caso contrário (especialmente em blocos de `45 min`, como `Bloco 2A` / `2B` / `4`), sugere o slot atual de `plan_cycles(code='B').currentSlotOrder`, mapeando o `suggestedFocus` para o `studyType` correspondente (`Teoria / Lei Seca + Questões` → `teoria_questoes`, `Jurisprudência + Questões` → `jurisprudencia`, `Lei Seca + Questões` → `lei_seca_questoes`).
4. Ao concluir o bloco, avança o cursor `currentSlotOrder` circularmente (`1..10` no Ciclo A; `1..7` no Ciclo B) e incrementa `completedLoops` ao fechar uma volta.

---

## 4. Especificação do `PomodoroTimerDO` (Durable Object + WebSockets + Alarms)

Cada plano ativo possui uma instância determinística de Durable Object:  
`const id = env.POMODORO_DO.idFromName(\`plan:\${planId}\`);`

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> focus_running : start(blockId, 45min)
    focus_running --> paused : pause()
    paused --> focus_running : resume()
    focus_running --> break_running : alarm() [45min concluídos -> +45m no bloco]
    break_running --> focus_running : alarm() [15min pausa concluída e bloco de 90m precisa 2º giro]
    break_running --> completed : alarm() [bloco atingiu plannedMinutes]
    focus_running --> idle : stopAndSave(partialMinutes)
    completed --> idle : selectNextBlock()
```

- **WebSocket Hibernation API (`this.ctx.acceptWebSocket(ws)`):** mantém zero consumo de memória/CPU entre eventos enquanto múltiplas abas (notebook + celular) exibem a contagem regressiva sincronizada ao milissegundo via `phaseEndsAtMs`.
- **Durable Object Alarm (`this.ctx.storage.setAlarm(phaseEndsAtMs)`):** garante que, mesmo com o celular bloqueado ou navegador fechado, na virada exata dos `45 min` o Durable Object acorda, incrementa `minutesStudied` e `pomodorosCompleted` em `study_blocks` no D1, invalida o cache KV `dash:{planId}` e transmite o novo estado para todos os clientes conectados.

---

## 5. Suíte Obrigatória de Testes de Paridade (`packages/shared/src/domain/__tests__/parity.test.ts`)

Qualquer agente que altere `packages/shared/src/domain/` **deve** manter verdes os seguintes testes de regressão contra [`data/seed/plano-pcpe-84d.json`](../data/seed/plano-pcpe-84d.json):

| Caso de Teste | Entrada | Saída Esperada Exata (Excel v41) |
|---|---|---|
| `TP-01` Soma do Cronograma 84 dias | `seed.days` (`56` úteis, `12` sáb, `4` feriados, `12` dom) | `704h` brutas / `528,00h` líquidas / `84` dias |
| `TP-02` Contagem de blocos pré-gerados | `seed.days` × `seed.blockTemplates` | `56*5 + 16*9 + 12*6 = 280 + 144 + 72 = 496` blocos |
| `TP-03` Metas por disciplina | `seed.disciplines` + `528h` | Penal `79,2h` (`15%`, `26,4` ciclos); Const/Adm `66,0h` (`12%`); Extrav. `52,8h` (`10%`); cada complementar `26,4h` (`26,4` ciclos) |
| `TP-04` KPIs com as 3 sessões exemplo | `seed.exampleSessions` (`2026-12-20`) | `studiedNetHours = 1.5`, `completion = 1.5 / 528`, `questions = 60`, `correct = 48`, `overallAccuracy = 0.80` |
| `TP-05` Gatilho `< 75%` em Criminologia | `25` questões, `18` acertos (`0.72`) | `accuracy = 0.72`, `autoObservation = "Realizar mais questões do referido tema"`, `needsRevision = true` |
| `TP-06` Regra de horas sem disciplina | Bloco com `minutesStudied = 45` e `disciplineId = null` | `studiedNetHours` no Dashboard e Cronograma permanece `0` (com `unassignedMinutesWarning = true`) |
| `TP-07` Status `Em execução` vs `Atrasado` | Dia `2026-12-21`, bloco `06:00–07:00`, `0 min` estudados | Às `06:30 America/Recife` → `'em_execucao'`; às `07:00 America/Recife` → `'pendente_atrasado'` |
