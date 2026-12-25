#!/usr/bin/env bash
# Installs Trameforms on this machine with Docker: builds the images, creates the secrets, starts the
# stack and creates the administrator account. Safe to run again: secrets, data and account are kept.
#
#   bash deploy/install.sh            (PORT=3000 by default)
set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-3000}"
PROJECT="${PROJECT:-trameforms}"
ENV_FILE="${ENV_FILE:-.env}"
command -v docker >/dev/null || { echo "Docker is required."; exit 1; }
command -v openssl >/dev/null || { echo "openssl is required."; exit 1; }

if [ ! -f "$ENV_FILE" ]; then
  # Data without its secrets file: a new password could not open the existing database.
  if docker volume inspect "${PROJECT}_pgdata" >/dev/null 2>&1; then
    echo "Stopped: data already exists but $ENV_FILE is missing. Nothing was changed."
    exit 1
  fi
  secret() { openssl rand -hex 32; }
  (
    umask 077
    cat > "$ENV_FILE" <<ENV
APP_IMAGE=trameforms-app
APP_TAG=local
PORT=$PORT
BIND_ADDR=127.0.0.1
FORMS_PUBLIC_URL=http://localhost:$PORT
POSTGRES_USER=trameforms
POSTGRES_DB=trameforms
POSTGRES_PASSWORD=$(secret)
WEBHOOK_SIGNING_SECRET=$(secret)
ALTCHA_HMAC_KEY=$(secret)
OUTBOX_RUN_TOKEN=$(secret)
ADMIN_SESSION_SECRET=$(secret)
ENV
  )
  echo "Secrets created in deploy/$ENV_FILE: keep this file, never publish it."
fi
read_env() { sed -n "s/^$1=//p" "$ENV_FILE"; }
PORT="$(read_env PORT)"

echo "Building Trameforms (several minutes the first time)…"
docker build -q -f Dockerfile --target builder -t trameforms-tools:local ..
docker compose -p "$PROJECT" --env-file "$ENV_FILE" -f compose.yaml up -d --build --wait --wait-timeout 300

echo
echo "Administrator account (the password is not displayed)."
read -r -p "E-mail: " ADMIN_EMAIL
while :; do
  read -r -s -p "Password (12 characters or more): " ADMIN_PASSWORD; echo
  read -r -s -p "Again: " AGAIN; echo
  if [ "${#ADMIN_PASSWORD}" -lt 12 ]; then echo "Too short."; continue; fi
  if [ "$ADMIN_PASSWORD" != "$AGAIN" ]; then echo "The two entries differ."; continue; fi
  break
done
DATABASE_URL="postgresql://$(read_env POSTGRES_USER):$(read_env POSTGRES_PASSWORD)@db:5432/$(read_env POSTGRES_DB)?schema=public"
export ADMIN_EMAIL ADMIN_PASSWORD DATABASE_URL
docker run --rm --network "${PROJECT}_default" -e ADMIN_EMAIL -e ADMIN_PASSWORD -e DATABASE_URL trameforms-tools:local sh -c '
  set -e
  ADMIN_PASSWORD_HASH=$(npx tsx scripts/hash-admin-password.ts "$ADMIN_PASSWORD")
  export ADMIN_PASSWORD_HASH
  npx tsx scripts/migrate-admin-account.ts'
unset ADMIN_PASSWORD AGAIN DATABASE_URL

echo
echo "Trameforms is ready: http://localhost:$PORT/admin"
echo "To stop it without losing anything: docker compose -p $PROJECT stop"
