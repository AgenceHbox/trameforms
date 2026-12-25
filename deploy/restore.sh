#!/bin/sh
# Restauration H-Box Forms depuis backup.sh. DESTRUCTIF : remplace la base et les pieces jointes
# de la pile ciblee. Demande une confirmation explicite (RESTORE_CONFIRM=<projet>).
# Usage : RESTORE_CONFIRM=<projet> deploy/restore.sh <db-*.dump> <uploads-*.tar.gz>
# Variables : COMPOSE_PROJECT (defaut trameforms), COMPOSE_FILE_PATH, ENV_FILE,
#   RESTORE_RECREATE_DB=1 : supprime et recree la base apres validation et arret, avant la
#   restauration (retour arriere d'une migration : pg_restore --clean ne supprime pas les tables
#   absentes du dump).
# Ordre : 1) validation COMPLETE des deux fichiers, sans rien arreter ni modifier ;
#         2) arret de l'app et du cron ; 3) base (une seule transaction) ; 4) pieces jointes
#         (archive extraite et controlee a part, le volume n'est vide qu'ensuite) ; 5) redemarrage.
set -eu
# Git Bash (Windows) : ne pas réécrire les chemins internes aux conteneurs.
export MSYS2_ARG_CONV_EXCL='/app'
HERE=$(cd "$(dirname "$0")" && pwd)
[ $# -eq 2 ] || { echo "Usage : RESTORE_CONFIRM=<projet> $0 <db.dump> <uploads.tar.gz>" >&2; exit 2; }
DUMP=$1; FILES=$2
PROJECT=${COMPOSE_PROJECT:-trameforms}
COMPOSE_FILE_PATH=${COMPOSE_FILE_PATH:-$HERE/compose.yaml}
ENV_FILE=${ENV_FILE:-$HERE/.env}
[ "${RESTORE_CONFIRM:-}" = "$PROJECT" ] || { echo "Refus : definir RESTORE_CONFIRM=$PROJECT pour confirmer l'ecrasement de la pile '$PROJECT'." >&2; exit 2; }
[ -f "$DUMP" ] && [ -s "$DUMP" ] && [ -f "$FILES" ] && [ -s "$FILES" ] || { echo "Fichier de sauvegarde introuvable ou vide." >&2; exit 2; }
dc() { docker compose -p "$PROJECT" -f "$COMPOSE_FILE_PATH" --env-file "$ENV_FILE" "$@"; }

echo "== 1. Validation des sauvegardes (aucun service arrete, aucune donnee modifiee)"
# L'archive est lue en entier (gzip + tar) : une archive tronquee ou corrompue echoue ici.
LIST=$(tar -tzf "$FILES") || { echo "Refus : archive illisible ($FILES)." >&2; exit 1; }
# Elle ne doit contenir que uploads/… : ni chemin absolu, ni remontee « .. », ni autre racine.
BAD=$(printf '%s\n' "$LIST" | grep -v -e '^uploads/' -e '^uploads$' -e '^$' || true)
[ -z "$BAD" ] || { echo "Refus : entrees hors de uploads/ dans l'archive." >&2; exit 1; }
if printf '%s\n' "$LIST" | grep -Eq '^/|(^|/)\.\.(/|$)'; then
  echo "Refus : chemin absolu ou « .. » dans l'archive." >&2; exit 1
fi
# Demarrer db si elle ne tourne pas ne modifie rien ; le dump est relu en entier par pg_restore.
dc up -d --wait db
dc exec -T db pg_restore --list < "$DUMP" > /dev/null || { echo "Refus : dump illisible ($DUMP)." >&2; exit 1; }
echo "Sauvegardes valides."

echo "== 2. Arret de l'app et du cron"
# Aucune ecriture ne doit croiser la restauration.
dc stop cron app

echo "== 3. Base"
if [ "${RESTORE_RECREATE_DB:-}" = 1 ]; then
  dc exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --force "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
fi
# --single-transaction : un echec annule toute la restauration, la base reste dans son etat d'avant.
dc exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --exit-on-error --single-transaction' < "$DUMP"

echo "== 4. Pieces jointes"
# L'archive est d'abord extraite dans un dossier jetable du conteneur ; le volume n'est vide
# qu'une fois cette extraction reussie, puis rempli par copie.
dc run --rm --no-deps -T -u root --entrypoint sh app -c '
  set -eu
  STAGE=$(mktemp -d)
  tar -C "$STAGE" -xzf -
  [ -d "$STAGE/uploads" ] || { echo "Archive sans dossier uploads/." >&2; exit 1; }
  find /app/data/uploads -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
  cp -a "$STAGE/uploads/." /app/data/uploads/
  chown -R node:node /app/data/uploads
  rm -rf -- "$STAGE"
' < "$FILES"

echo "== 5. Redemarrage"
dc up -d app cron
echo "Restauration terminee ; verifier GET /api/health et un telechargement de piece jointe."
