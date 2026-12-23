#!/usr/bin/env bash
# Deploy automatizado — Operação PCPE 84 Dias (Cloudflare, CLI `cf`).
#
# Uso:
#   ./deploy.sh                 # produção
#   ./deploy.sh staging         # ambiente staging (sufixo -staging)
#   DRY_RUN=1 ./deploy.sh       # só imprime o que faria
#
# Variáveis opcionais:
#   CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID   (senão usa `cf login`)
#   BETTER_AUTH_SECRET     (senão gera um aleatório no 1º deploy)
#   TURNSTILE_SECRET_KEY   (senão pergunta; Enter = chave de teste)
#   SKIP_SECRETS=1         (não mexe nos secrets; use em re-deploys)
#   SKIP_CHECKS=1          (pula typecheck/test)
set -euo pipefail
cd "$(dirname "$0")"

ENV_NAME="${1:-production}"
SUFFIX=""; [ "$ENV_NAME" = "staging" ] && SUFFIX="-staging"
DRY_RUN="${DRY_RUN:-0}"

DB_NAME="pcpe-estudos-db${SUFFIX}"
BUCKET="pcpe-estudos-files${SUFFIX}"
VEC_INDEX="pcpe-notes-idx${SUFFIX}"
QUEUE="pcpe-jobs${SUFFIX}"
DLQ="pcpe-jobs-dlq${SUFFIX}"
WEB_WORKER="pcpe-web${SUFFIX}"
VEC_DIMS=1024   # @cf/baai/bge-m3 => 1024 dimensões (CONFIRME se trocar o modelo)

log()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[aviso]\033[0m %s\n' "$*"; }
run()  { if [ "$DRY_RUN" = "1" ]; then echo "[dry-run] $*"; else "$@"; fi; }
ROOT="$PWD"
CF_BIN="$ROOT/apps/web/node_modules/.bin/cf"
cf()   { "$CF_BIN" "$@"; }
# Cria recurso; tolera "já existe" para ser idempotente.
ensure() {
  local label="$1"; shift
  if [ "$DRY_RUN" = "1" ]; then echo "[dry-run] cf $*"; return 0; fi
  local out
  if out=$(cf "$@" 2>&1); then echo "  ✔ $label criado"
  elif echo "$out" | grep -qiE 'already exists|already taken|duplicate|exists'; then echo "  ↺ $label já existe"
  else echo "$out" >&2; echo "  ✖ falha ao criar $label" >&2; exit 1; fi
}

log "1/8 Pré-requisitos"
command -v node >/dev/null || { echo "Node.js não encontrado"; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=19)?0:1)' \
  || { echo "Requer Node >= 22.19 (atual: $(node -v))"; exit 1; }
command -v pnpm >/dev/null || { echo "pnpm não encontrado (npm i -g pnpm)"; exit 1; }
command -v jq   >/dev/null || { echo "jq não encontrado (sudo apt-get install jq)"; exit 1; }
[ "$DRY_RUN" = "1" ] || pnpm install --frozen-lockfile

log "2/8 Autenticação Cloudflare"
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] && [ "$DRY_RUN" != "1" ]; then
  warn "CLOUDFLARE_API_TOKEN não definido — tentando sessão do 'cf login'."
  cf whoami >/dev/null 2>&1 || cf login
fi

if [ "${SKIP_CHECKS:-0}" != "1" ]; then
  log "3/8 Verificações (typecheck + testes de paridade)"
  run pnpm typecheck
  run pnpm test
else
  log "3/8 Verificações puladas (SKIP_CHECKS=1)"
fi

log "4/8 Criando recursos Cloudflare (idempotente)"
ensure "D1 $DB_NAME"        d1 create --name "$DB_NAME"
ensure "R2 $BUCKET"         r2 buckets create --name "$BUCKET"
ensure "Fila $QUEUE"        queues create --queue-name "$QUEUE"
ensure "Fila DLQ $DLQ"      queues create --queue-name "$DLQ"
ensure "Vectorize $VEC_INDEX" vectorize create --name "$VEC_INDEX" \
  --index-config-dimensions "$VEC_DIMS" --index-config-metric cosine
# KV, Analytics Engine, Workflows, DOs e rate limits são provisionados pelo `cf deploy`.

log "5/8 Build (cf build: platform + web)"
run pnpm build

log "6/8 Deploy do Worker pcpe-platform${SUFFIX} (DOs, Workflows, Queues, Crons, Email)"
( cd workers/platform && run "$CF_BIN" deploy --prebuilt )

log "7/8 Migrations D1 (Drizzle)"
if [ "$DRY_RUN" = "1" ]; then
  echo "[dry-run] cf d1 migrations apply <id de $DB_NAME> --dir "$ROOT/packages/shared/drizzle""
else
  DB_ID=$(cf d1 list 2>/dev/null | jq -r --arg n "$DB_NAME" \
    '(if type=="array" then . else (.result // .databases // []) end) | .[] | select(.name==$n) | (.uuid // .id)' | head -n1)
  [ -n "$DB_ID" ] && [ "$DB_ID" != "null" ] || { echo "Não achei o ID do D1 $DB_NAME"; exit 1; }
  echo "  D1 id: $DB_ID"
  cf d1 migrations apply "$DB_ID" --dir "$ROOT/packages/shared/drizzle"
fi

log "8/8 Deploy do Worker $WEB_WORKER (SvelteKit 3 + assets estáticos + secrets)"
SECRETS_ARGS=()
if [ "${SKIP_SECRETS:-0}" != "1" ]; then
  AUTH_SECRET="${BETTER_AUTH_SECRET:-$(openssl rand -base64 32)}"
  TS_SECRET="${TURNSTILE_SECRET_KEY:-}"
  if [ -z "$TS_SECRET" ] && [ "$DRY_RUN" != "1" ] && [ -t 0 ]; then
    read -r -s -p "TURNSTILE_SECRET_KEY (Enter = chave de TESTE): " TS_SECRET; echo
  fi
  TS_SECRET="${TS_SECRET:-1x0000000000000000000000000000000AA}"
  SECRETS_FILE="$(mktemp)"; chmod 600 "$SECRETS_FILE"
  trap 'rm -f "$SECRETS_FILE"' EXIT
  printf 'BETTER_AUTH_SECRET=%s\nTURNSTILE_SECRET_KEY=%s\n' "$AUTH_SECRET" "$TS_SECRET" > "$SECRETS_FILE"
  SECRETS_ARGS=(--secrets-file "$SECRETS_FILE")
  warn "Em re-deploys use SKIP_SECRETS=1 — trocar BETTER_AUTH_SECRET desloga todos os usuários."
fi
( cd apps/web && run "$CF_BIN" deploy --prebuilt "${SECRETS_ARGS[@]}" )

log "Concluído ✔  ($ENV_NAME)"
echo "Abra a URL *.workers.dev do $WEB_WORKER e use 'Entrar na Estação Demo'."
echo "Pendências manuais: site key do Turnstile em apps/web/cloudflare.config.ts, domínio/Email Routing."
