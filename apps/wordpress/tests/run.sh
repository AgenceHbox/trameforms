#!/bin/sh
# Tests du plugin WordPress : script de redimensionnement, syntaxe PHP 7.4 et 8.3, puis contrôles
# dans un vrai WordPress jetable (pile Docker isolée, supprimée à la fin).
# Usage : apps/wordpress/tests/run.sh [--keep]
#   --keep  laisse le site ouvert (http://127.0.0.1:8099, compte zztest / zztest) pour un essai manuel
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
PLUGIN=$HERE/../trameforms
export ZZTEST_WP_PORT="${ZZTEST_WP_PORT:-8099}"
dc() { docker compose --progress quiet -p zztest-trameforms-wp -f "$HERE/compose.yaml" "$@"; }
lint() {
  docker run --rm -v "$PLUGIN:/plugin:ro" --entrypoint sh "$1" \
    -c 'find /plugin -name "*.php" -print0 | xargs -0 -n1 php -l' >/dev/null
}

[ "${1:-}" = "--keep" ] || trap 'dc down -v --remove-orphans >/dev/null 2>&1' EXIT INT TERM

# Indépendants les uns des autres : lancés ensemble, chacun est attendu et vérifié.
dc up -d --wait & stack=$!
lint php:7.4-cli-alpine & php74=$!
lint wordpress:cli-php8.3 & php83=$!
node --test "$HERE/embed.test.mjs"
wait "$php74"
wait "$php83"
echo "PASS  syntaxe PHP 7.4 et 8.3"
wait "$stack"

dc run --rm -T -e PORT="$ZZTEST_WP_PORT" cli sh -eu -c '
  i=0
  until wp core version >/dev/null 2>&1; do
    i=$((i + 1)); [ "$i" -lt 30 ] || { echo "WordPress ne démarre pas"; exit 1; }
    sleep 1
  done
  wp core install --url="http://127.0.0.1:$PORT" --title=ZZTEST --admin_user=zztest \
    --admin_password=zztest --admin_email=zztest@example.com --skip-email
  wp language core install fr_FR
  echo "WordPress $(wp core version)"
  wp plugin activate trameforms
  wp eval-file /tests/integration.php
'
