# 01 — Análise Completa da Planilha de Referência

> **Arquivo-fonte:** [`reference/Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx`](../reference/Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx)  
> **Extrator determinístico:** [`tools/extract_spreadsheet.py`](../tools/extract_spreadsheet.py)  
> **Seed JSON canônico:** [`data/seed/plano-pcpe-84d.json`](../data/seed/plano-pcpe-84d.json)

A planilha **Plano de Estudos — Delegado de Polícia Civil PE (CESPE/CEBRASPE) v41** é um sistema completo de planejamento, execução diária, controle de questões, agenda dinâmica e caderno de revisão em **18 abas**.

Sua arquitetura lógica segue um princípio reativo claro: **há uma única tabela transacional principal (`Registro de Sessões`)**, três tabelas de configuração (`Ciclo e Pesos`, `Cronograma Diário`, `Tópicos do Edital`), dois painéis analíticos/operacionais derivados (`Dashboard`, `Agenda`) e doze cadernos temáticos semi-automáticos (`Direito Penal` … `Direito Ambiental`).

---

## 1. Mapa das 18 Abas para Módulos do Sistema Web

| # | Aba na Planilha | Intervalo | Papel Funcional | Entrada Manual? | Rota / Módulo no Site |
|---|-----------------|-----------|-----------------|-----------------|-----------------------|
| 1 | `Dashboard` | `B2:M23` | 6 KPIs globais, tabela de desempenho por disciplina, quadro Pomodoro e 2 gráficos | Não (100% fórmulas) | `/` (Dashboard Executivo) |
| 2 | `Ciclo e Pesos` | `A2:L30` | 12 disciplinas, pesos, metas líquidas, Ciclos Paralelos A e B, listas de domínio | Sim (configuração do plano) | `/plano/disciplinas` e `/plano/ciclos` |
| 3 | `Cronograma Diário` | `A2:K89` | 84 dias com tipo de dia, meta bruta/líquida, realizado, saldo, questões e status | Apenas tipo de dia / feriado / meta bruta | `/cronograma` |
| 4 | `Registro de Sessões` | `A1:N500` | **496 blocos pré-alocados** com janela de horário, registro de ciclo/disciplina/tempo/questões/tópico | **Sim (entrada principal)** | `/hoje` (Estação de Estudo) e `/sessoes` (Grid) |
| 5 | `Agenda` | `A2:H503` | Espelho automático dos 496 blocos com máquina de estados temporal + 5 KPIs | Não (100% fórmulas) | `/agenda` (+ feed `.ics`) |
| 6–17 | 12 abas de disciplinas | `A2:H154` (150 linhas cada) | Caderno de anotações: Data/Tópico/Tipo sincronizados via `Chave_Sync` + Lei Seca, Jurisprudência, Resumo, Dúvidas e Status de Revisão | Colunas `A:C` automáticas; `D:H` manuais | `/cadernos` e `/cadernos/[slug]` |
| 18 | `Tópicos do Edital` | `A1:L44` | Catálogo verticalizado do edital (205 tópicos distribuídos nas 12 disciplinas) | Sim (catálogo do edital) | `/plano/edital` |

---

## 2. Parâmetros Globais e Paleta Institucional Extraída

### 2.1 Parâmetros do Plano Padrão (Seed PCPE)
- **Concurso / Banca:** Delegado de Polícia Civil — PCPE (`CEBRASPE`).
- **Janela do Plano:** `2026-12-20` (Domingo) até `2027-03-13` (Sábado) — **84 dias (12 semanas)**.
- **Fuso horário de referência:** `America/Recife` (`UTC-03:00`, sem horário de verão).
- **Regime Pomodoro 45/15:** a cada `60 min` brutos, `45 min` são estudo líquido e `15 min` pausa (`fator = 0,75`).
- **Metas diárias por tipo de dia:**
  - **Dia Útil (Seg–Sex):** `7h` brutas → **`5,25h` líquidas** (`315 min`, 5 blocos: `90 + 45 + 45 + 90 + 45`).
  - **Sábado e Feriados:** `12h` brutas → **`9,00h` líquidas** (`540 min`, 9 blocos: `90 + 45 + 45 + 90 + 45 + 45 + 90 + 45 + 45`).
  - **Domingo:** `10h` brutas → **`7,50h` líquidas** (`450 min`, 6 blocos: `90 + 45 + 45 + 90 + 90 + 90`).
- **Composição do calendário (84 dias):** `56` dias úteis (`392h` brutas / `294h` líq.) + `12` sábados (`144h` / `108h`) + `4` feriados (`48h` / `36h`) + `12` domingos (`120h` / `90h`).
- **Volume total planejado:** **`704h` brutas = `528,00h` líquidas** distribuídas em **`496` blocos**.
- **Feriados mapeados no cronograma (meta de sábado = 12h brutas):**
  1. `2026-12-25` — Natal
  2. `2027-01-01` — Confraternização Universal
  3. `2027-02-08` — Carnaval (Segunda)
  4. `2027-02-09` — Carnaval (Terça)

### 2.2 Paleta de Cores Extraída das Células (`styles.xml`)
- **Azul Marinho Institucional (Cabeçalhos principais):** `#1B365D` com texto `#FFFFFF`.
- **Superfícies Neutras (Cards de KPI e totais):** `#F4F6F9` (fundo de KPI) e `#E2E8F0` (linha de total).
- **Tipografia Neutros:** `#1E293B` (dados), `#475569` e `#64748B` (rótulos secundários).
- **Semântica de Desempenho:** Verde (`>= 80%` acerto / bloco concluído), Âmbar (`65%–79,99%` acerto / bloco parcial), Vermelho (`< 65%` no Dashboard, `< 75%` alerta de revisão no Registro / bloco atrasado).

---

## 3. Detalhamento de Fórmulas, Validações e Regras por Aba

### 3.1 `Ciclo e Pesos`
| Disciplina (`name`) | `slug` | Nome da Aba / Curto | Questões | Peso | Grupo | Horas/Ciclo | Meta Líquida | Giros Previstos | Coluna no Edital | Qtd. Tópicos |
|---|---|---|---:|---:|---|---:|---:|---:|:-:|---:|
| Direito Penal | `direito-penal` | `Direito Penal` | 15 | 15% | Núcleo Duro | 3,0h | 79,2h | 26,4 | `C` | 25 |
| Direito Processual Penal | `direito-processual-penal` | `Direito Processual Penal` | 15 | 15% | Núcleo Duro | 3,0h | 79,2h | 26,4 | `D` | 27 |
| Direito Constitucional | `direito-constitucional` | `Direito Constitucional` | 12 | 12% | Núcleo Duro | 2,5h | 66,0h | 26,4 | `A` | 22 |
| Direito Administrativo | `direito-administrativo` | `Direito Administrativo` | 12 | 12% | Núcleo Duro | 2,5h | 66,0h | 26,4 | `B` | 23 |
| Leg. Penal e Proc. Penal Extravagante | `legislacao-extravagante` | `Leg. Extravagante` | 10 | 10% | Núcleo Duro | 2,0h | 52,8h | 26,4 | `E` | 43 |
| Direito Civil e Empresarial | `direito-civil-empresarial` | `Direito Civil e Emp.` | 6 | 6% | Complementares | 1,0h | 26,4h | 26,4 | `I` | 15 |
| Legislação Estadual | `legislacao-estadual` | `Legislação Estadual` | 5 | 5% | Complementares | 1,0h | 26,4h | 26,4 | `F` | 5 |
| Medicina Legal | `medicina-legal` | `Medicina Legal` | 5 | 5% | Complementares | 1,0h | 26,4h | 26,4 | `G` | 13 |
| Criminologia | `criminologia` | `Criminologia` | 5 | 5% | Complementares | 1,0h | 26,4h | 26,4 | `H` | 5 |
| Direitos Humanos | `direitos-humanos` | `Direitos Humanos` | 5 | 5% | Complementares | 1,0h | 26,4h | 26,4 | `J` | 6 |
| Direito Tributário | `direito-tributario` | `Direito Tributário` | 5 | 5% | Complementares | 1,0h | 26,4h | 26,4 | `K` | 12 |
| Direito Ambiental | `direito-ambiental` | `Direito Ambiental` | 5 | 5% | Complementares | 1,0h | 26,4h | 26,4 | `L` | 9 |
| **TOTAL** | — | — | **100** | **100%** | **12 disciplinas** | **20,0h** | **528,0h** | **26,4** | — | **205** |

- **Fórmulas exatas:**
  - `Peso (%)` (`C5:C16`): `= B_i / $B$17`
  - `Meta Total Líquida` (`F5:F16`): `= (E_i / $E$17) * 'Cronograma Diário'!$F$89`
  - `Ciclos Previstos` (`G5:G16`): `= F_i / E_i`
- **Dois Ciclos Paralelos:**
  - **Ciclo A — Núcleo Duro (`13,0h` por giro, 10 slots):**
    - Passada 1 (Teoria / Lei Seca + Questões Cebraspe): Penal (`1,5h`), Proc. Penal (`1,5h`), Constitucional (`1,5h`), Administrativo (`1,5h`), Leg. Extravagante (`1,0h` — Lei Seca + Questões Cebraspe).
    - Passada 2 (Jurisprudência + Questões Cebraspe): Penal (`1,5h`), Proc. Penal (`1,5h`), Constitucional (`1,0h`), Administrativo (`1,0h`), Leg. Extravagante (`1,0h`).
  - **Ciclo B — Complementares (`7,0h` por giro, 7 slots de `1,0h`):**
    - Civil e Empresarial (Lei Seca + Questões) → Medicina Legal (Teoria + Questões) → Criminologia (Teoria + Questões) → Legislação Estadual (Lei Seca + Questões) → Direitos Humanos (Teoria / Tratados + Questões) → Tributário (Lei Seca + Questões) → Ambiental (Lei Seca + Questões).
- **Domínios de validação:**
  - `Opções: Ciclo` (`L5:L7`): `Núcleo Duro`, `Complementares`, `Simulado`.
  - `Opções: Tipo de Estudo` (`K5:K12`): `Teoria`, `Lei Seca`, `Jurisprudência`, `Questões`, `Teoria + Questões`, `Lei Seca + Questões`, `Revisão`, `Simulado`.

### 3.2 `Cronograma Diário`
- `Meta Líquida (h)` (`F_r`): `= E_r * (45/60)`
- `Horas Líq. Realizadas` (`G_r`): `= SUMIFS('Registro de Sessões'!$H$5:$H$500, 'Registro de Sessões'!$A$5:$A$500, B_r, 'Registro de Sessões'!$F$5:$F$500, "<>") / 60`
  - **Regra crítica de negócio:** minutos lançados em `H` **só contam** para horas realizadas se a coluna `Disciplina` (`F`) estiver preenchida!
- `Saldo Líquido (h)` (`H_r`): `= G_r - F_r`
- `Questões Feitas` (`I_r`) e `Acertos` (`J_r`): `= SUMIF('Registro de Sessões'!$A$5:$A$500, B_r, ...)` (Observação: na planilha, questões somam mesmo se `H` estiver vazio, como ocorre nos 2 primeiros exemplos do dia `2026-12-20`).
- `Status` (`K_r`): `= IF(G_r=0, "Pendente", IF(G_r >= F_r - 0.01, "Concluído", "Parcial"))` (tolerância de `0,01h` = `0,6 min` para evitar erro de ponto flutuante).

### 3.3 `Registro de Sessões` (Validações Estendidas `x14:dataValidation` e Formatação Condicional)
- **Modelos de blocos diários (pré-gerados para os 84 dias = 496 linhas):**
  - **Dia Útil (5 blocos):** `04:00–06:00` B1 (90m), `06:00–07:00` B2A (45m), `07:00–08:00` B2B (45m), `18:00–20:00` B3 (90m), `20:00–21:00` B4 (45m).
  - **Domingo (6 blocos):** `04:00–06:00` B1 (90m), `06:00–07:00` B2A (45m), `07:00–08:00` B2B (45m), `09:00–11:00` B3 (90m), `13:00–15:00` B4 (90m), `15:00–17:00` B5 (90m).
  - **Sábado / Feriado (9 blocos):** `04:00–06:00` B1 (90m), `06:00–07:00` B2A (45m), `07:00–08:00` B2B (45m), `09:00–11:00` B3 (90m), `13:00–14:00` B4A (45m), `14:00–15:00` B4B (45m), `15:00–17:00` B5 (90m), `18:00–19:00` B6A (45m), `19:00–20:00` B6B (45m).
- **Validações em cascata (`xl/worksheets/sheet4.xml`):**
  1. `E` (`Ciclo`): lista fixa `Núcleo Duro | Complementares | Simulado`.
  2. `F` (`Disciplina`, `errorStyle="stop"`): bloqueia preenchimento se `TRIM($E_r)=""` (aponta para célula vazia `$M$5` e exibe erro *"Selecione o Ciclo primeiro"*).
  3. `G` (`Tipo de Estudo`, `errorStyle="stop"`): bloqueia preenchimento se `TRIM($E_r)=""`.
  4. `L` (`Assunto / Tópico`, `errorStyle="information"`): sugere a lista de tópicos da disciplina escolhida em `F`, mas permite texto livre (`errorStyle="information"` não bloqueia digitação customizada!).
- **Colunas calculadas:**
  - `K` (`% Acerto`): `= IF(I_r > 0, J_r / I_r, "")`
  - `M` (`Observações / Revisão`): `= IF(AND(ISNUMBER(K_r), K_r < 0.75), "Realizar mais questões do referido tema", "")`
  - `N` (`Chave_Sync`, **coluna oculta**): `= IF(OR(F_r="", L_r=""), "", F_r & "|" & COUNTIFS($F$5:F_r, F_r, $L$5:L_r, "<>"))`
- **Regras visuais (9 regras de formatação condicional):**
  - Bloco ativo agora (`A_r = TODAY()` e `NOW() ∈ [início, fim)`): destaca células de Data e Horário.
  - Pendência de preenchimento: `Ciclo` preenchido mas `Disciplina` ou `Tipo de Estudo` vazios.
  - Semáforo de `Tempo de Estudo (H)`: verde se `H >= planejado (90 ou 45)`; amarelo se `0 < H < planejado`; vermelho se `H` vazio/0 e janela já encerrada.
  - Alerta de desempenho: destaca `K` e `M` quando `K < 0,75`.

### 3.4 `Agenda`
- Máquina de estados calculada por bloco (`H8:H503`):
  1. `minutos >= planejado` → **`Concluído`**
  2. `0 < minutos < planejado` → **`Parcial`**
  3. `data == hoje && hora_atual ∈ [inicio, fim)` → **`Em execução`**
  4. `data < hoje || (data == hoje && hora_atual >= fim)` → **`Pendente (Atrasado)`**
  5. Caso contrário → **`Agendado`**
- KPIs de topo: `Total de Blocos (496)`, `Concluídos`, `Parciais`, `Em Execução`, `% Cumprimento = Concluídos / Total`.

### 3.5 `Dashboard` e Valores Reais de Paridade (Baseline para Testes Automatizados)
A planilha v41 vem com **3 sessões de exemplo preenchidas no dia `2026-12-20`** e seus valores cacheados pelo Excel servem como fixture oficial de teste:
1. **Linha 5 (`Bloco 1 (90 min)`):** `Núcleo Duro` | `Direito Penal` | `Teoria + Questões` | `H = null` | `I = 35` | `J = 30` (`85,71%`) | `Teoria do Crime — Fato Típico e Ilicitude`.
2. **Linha 6 (`Bloco 2A (45 min)`):** `Complementares` | `Criminologia` | `Lei Seca` | `H = null` | `I = 25` | `J = 18` (`72,00%` → dispara `"Realizar mais questões do referido tema"`!) | `Escolas Criminológicas e Vitimologia`.
3. **Linha 10 (`Bloco 5 (90 min)`):** `Núcleo Duro` | `Direito Administrativo` | `Questões` | `H = 90` | `I = null` | `J = null` | `5 Poderes da administração pública (hierárquico, disciplinar, poder de polícia)`.

**Resultado cacheado no `Dashboard` da planilha para essas 3 linhas:**
- `Dias de Preparação (B6)` = **`84`**
- `Horas Líquidas Planejadas (D6)` = **`528`**
- `Horas Líquidas Estudadas (F6)` = **`1,5`** (`90 / 60`)
- `% Concluído (H6)` = **`0,2840909%`** (`1,5 / 528`)
- `Questões Resolvidas (J6)` = **`60`** (`35 + 25`)
- `% Acerto Geral (L6)` = **`80,0%`** (`48 / 60`)

---

## 4. Fragilidades da Planilha Corrigidas na Aplicação Web

| # | Limitação na Planilha Excel | Solução na Plataforma Web |
|---|---|---|
| 1 | **Desalinhamento do Caderno (`Chave_Sync`):** inserir ou remover um tópico em data passada desloca `INDEX/MATCH` e mistura as anotações manuais (`D:H`) com a sessão errada. | Relacionamento relacional forte (`notebook_entries.study_block_id -> study_blocks.id`) no D1 + vínculo opcional com `edital_topic_id`. |
| 2 | **Disciplina não filtrada pelo Ciclo:** escolher `Complementares` ainda exibe disciplinas de `Núcleo Duro` no dropdown. | Filtro inteligente por grupo (`Núcleo Duro` mostra as 5 do Grupo I; `Complementares` mostra as 7 do Grupo II; `Simulado` libera todas + opção "Simulado Geral"). |
| 3 | **Esquecimento do Tempo Líquido:** nos exemplos 1 e 2 da planilha, o aluno lançou questões (`35` e `25`), mas esqueceu a coluna `H` (minutos), ficando com `0h` estudadas em Penal e Criminologia. | Ao concluir o cronômetro Pomodoro (ou salvar questões em um bloco), a UI sugere preencher automaticamente os minutos planejados (`90` ou `45`), permitindo ajuste manual. |
| 4 | **Limite fixo de 500 blocos / 150 notas / datas fixas:** fórmulas travadas em `$500` e `$88`. | Gerador dinâmico de planos para qualquer concurso, período, feriados, disponibilidade diária e número ilimitado de sessões e cadernos. |
| 5 | **Sem cronômetro real nem revisão espaçada:** o aluno precisa controlar o Pomodoro 45/15 fora da planilha e lembrar manualmente de revisar temas `< 75%`. | Cronômetro Pomodoro 45/15 em tempo real sincronizado entre dispositivos (Durable Object + WebSocket) e fila automática de revisão espaçada para tópicos `< 75%` ou marcados `"Em revisão"`. |
