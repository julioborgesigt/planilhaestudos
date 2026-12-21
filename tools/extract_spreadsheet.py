#!/usr/bin/env python3
"""Extrai os dados estáticos da planilha de referência para um seed JSON.

Uso:
    pip install openpyxl
    python3 tools/extract_spreadsheet.py reference/Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx data/seed/plano-pcpe-84d.json

O JSON gerado é a fonte de verdade para o seed do banco (D1) e para os testes
de paridade com a planilha (ver docs/03-REGRAS-DE-NEGOCIO.md).
"""
import json
import re
import sys
import warnings
from collections import OrderedDict

import openpyxl

warnings.filterwarnings("ignore")

src = sys.argv[1] if len(sys.argv) > 1 else "reference/Plano_Estudos_Delegado_PCPE_84Dias-v41.xlsx"
dst = sys.argv[2] if len(sys.argv) > 2 else "data/seed/plano-pcpe-84d.json"
wb = openpyxl.load_workbook(src)

SLUGS = {
    "Direito Penal": ("direito-penal", "Penal"),
    "Direito Processual Penal": ("direito-processual-penal", "Proc. Penal"),
    "Direito Constitucional": ("direito-constitucional", "Constitucional"),
    "Direito Administrativo": ("direito-administrativo", "Administrativo"),
    "Leg. Penal e Proc. Penal Extravagante": ("legislacao-extravagante", "Leg. Extravagante"),
    "Direito Civil e Empresarial": ("direito-civil-empresarial", "Civil e Emp."),
    "Legislação Estadual": ("legislacao-estadual", "Leg. Estadual"),
    "Medicina Legal": ("medicina-legal", "Medicina Legal"),
    "Criminologia": ("criminologia", "Criminologia"),
    "Direitos Humanos": ("direitos-humanos", "Direitos Humanos"),
    "Direito Tributário": ("direito-tributario", "Tributário"),
    "Direito Ambiental": ("direito-ambiental", "Ambiental"),
}
# Coluna da aba "Tópicos do Edital" -> disciplina (nome completo)
TOPIC_COLS = {
    "A": "Direito Constitucional", "B": "Direito Administrativo", "C": "Direito Penal",
    "D": "Direito Processual Penal", "E": "Leg. Penal e Proc. Penal Extravagante",
    "F": "Legislação Estadual", "G": "Medicina Legal", "H": "Criminologia",
    "I": "Direito Civil e Empresarial", "J": "Direitos Humanos", "K": "Direito Tributário",
    "L": "Direito Ambiental",
}
GROUP = {"Grupo I - Núcleo Duro": "nucleo_duro", "Grupo II - Complementares": "complementares"}
DAY_KIND = {"Dia Útil": "weekday", "Sábado": "saturday", "Domingo": "sunday"}

# ---- Disciplinas (Ciclo e Pesos A5:G16) ----
cp = wb["Ciclo e Pesos"]
disciplines = []
for i, r in enumerate(range(5, 17)):
    name = cp.cell(r, 1).value
    slug, short = SLUGS[name]
    disciplines.append({
        "slug": slug, "name": name, "shortName": short,
        "examQuestions": cp.cell(r, 2).value,
        "group": GROUP[cp.cell(r, 4).value],
        "hoursPerCycle": cp.cell(r, 5).value,
        "sortOrder": i + 1,
    })
study_types = [cp.cell(r, 11).value for r in range(5, 13)]
cycle_kinds = [cp.cell(r, 12).value for r in range(5, 8)]

def slug_of(name):
    return SLUGS[name][0]

cycles = []
for kind, col_order, col_disc, col_dur, col_focus, title_cell in (
    ("A", 1, 2, 3, 4, "A19"), ("B", 6, 7, 8, 9, "F19")):
    slots = []
    for r in range(21, 31):
        d = cp.cell(r, col_disc).value
        if not d:
            continue
        slots.append({"order": cp.cell(r, col_order).value, "discipline": slug_of(d),
                      "durationHours": cp.cell(r, col_dur).value,
                      "suggestedFocus": cp.cell(r, col_focus).value})
    cycles.append({"kind": kind, "title": cp[title_cell].value, "slots": slots})

# ---- Tópicos do edital ----
te = wb["Tópicos do Edital"]
topics = []
for col, disc in TOPIC_COLS.items():
    order = 0
    for r in range(2, te.max_row + 1):
        v = te[f"{col}{r}"].value
        if not v:
            continue
        order += 1
        m = re.match(r"^([\d.\-]+)\s+(.*)$", str(v).strip())
        code, title = (m.group(1), m.group(2)) if m else (None, str(v).strip())
        topics.append({"discipline": slug_of(disc), "order": order, "code": code,
                       "title": title, "label": str(v).strip()})

# ---- Cronograma Diário (84 dias) ----
cd = wb["Cronograma Diário"]
days, holidays = [], []
for r in range(5, 89):
    n, dt, wd, tipo, gross = (cd.cell(r, c).value for c in range(1, 6))
    kind = DAY_KIND.get(tipo, "holiday")
    if kind == "holiday":
        holidays.append({"date": dt.date().isoformat(), "name": tipo})
    days.append({"dayNumber": n, "date": dt.date().isoformat(), "weekday": wd,
                 "kind": kind, "label": tipo, "grossHours": gross,
                 "netHours": round(gross * 45 / 60, 4)})

# ---- Modelos de blocos (Registro de Sessões) ----
rs = wb["Registro de Sessões"]
per_day = OrderedDict()
for row in rs.iter_rows(min_row=5, max_row=500, values_only=True):
    if row[0] is None:
        continue
    per_day.setdefault(row[0].date().isoformat(), []).append((row[2], row[3]))
kind_by_date = {d["date"]: d["kind"] for d in days}
templates = {}
for date, blocks in per_day.items():
    k = kind_by_date[date]
    tk = "saturday_holiday" if k in ("saturday", "holiday") else k
    parsed = []
    for i, (label, window) in enumerate(blocks):
        m = re.match(r"^(Bloco \w+) \((\d+) min\)$", label)
        start, end = [s.strip() for s in window.split("–")]
        parsed.append({"order": i + 1, "label": m.group(1), "plannedMinutes": int(m.group(2)),
                       "start": start, "end": end})
    if tk in templates and templates[tk] != parsed:
        raise SystemExit(f"Modelo de blocos inconsistente para {tk} em {date}")
    templates[tk] = parsed

# Exemplos de sessões já preenchidas na planilha (úteis para testes)
examples = []
for row in rs.iter_rows(min_row=5, max_row=500, values_only=True):
    if row[4] or row[5] or row[7] is not None:
        examples.append({"date": row[0].date().isoformat(), "block": row[2], "cycle": row[4],
                         "discipline": slug_of(row[5]) if row[5] else None, "studyType": row[6],
                         "minutesStudied": row[7], "questions": row[8], "correct": row[9],
                         "topic": row[11]})

total_gross = sum(d["grossHours"] for d in days)
seed = {
    "source": src.split("/")[-1],
    "plan": {
        "name": "Plano de Estudos — Delegado de Polícia Civil PE (CESPE/CEBRASPE)",
        "exam": "Delegado de Polícia Civil — PCPE", "board": "CEBRASPE",
        "startDate": days[0]["date"], "endDate": days[-1]["date"], "totalDays": len(days),
        "timezone": "America/Recife",
        "pomodoro": {"studyMinutes": 45, "breakMinutes": 15, "netFactor": 0.75},
        "reviewAccuracyThreshold": 0.75,
        "accuracyBands": {"good": 0.80, "warning": 0.65},
        "dailyGrossHours": {"weekday": 7, "saturday_holiday": 12, "sunday": 10},
        "totals": {"grossHours": total_gross, "netHours": total_gross * 0.75},
    },
    "studyTypes": study_types,
    "cycleKinds": cycle_kinds,
    "notebookReviewStatuses": ["Sim", "Não", "Em revisão"],
    "agendaStatuses": ["Concluído", "Parcial", "Em execução", "Pendente (Atrasado)", "Agendado"],
    "dayStatuses": ["Pendente", "Parcial", "Concluído"],
    "disciplines": disciplines,
    "cycles": cycles,
    "topics": topics,
    "blockTemplates": templates,
    "holidays": holidays,
    "days": days,
    "exampleSessions": examples,
}
with open(dst, "w", encoding="utf-8") as f:
    json.dump(seed, f, ensure_ascii=False, indent=2)
print(f"OK: {len(disciplines)} disciplinas, {len(topics)} tópicos, {len(days)} dias, "
      f"{sum(len(per_day[d]) for d in per_day)} blocos, {total_gross}h brutas / {total_gross*0.75}h líquidas -> {dst}")
