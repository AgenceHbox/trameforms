#!/bin/sh
# Sauvegarde H-Box Forms : dump PostgreSQL (format custom) + archive du volume des pieces jointes.
# Usage : deploy/backup.sh [dossier_de_sortie]            (defaut : ./backups)
# Variables : COMPOSE_PROJECT (defaut trameforms), COMPOSE_FILE_PATH, ENV_FILE.
# N'ecrase et ne supprime aucune sauvegarde existante. Fichiers crees en 0600 (dossier cree en
# 0700) : ils contiennent des donnees personnelles ; les chiffrer et les stocker hors du VPS avant
# toute utilisation reelle.
set -eu
# Avant toute creation de dossier ou redirection : rien n'est lisible par un autre utilisateur.
umask 077
# Une redirection ne remplace jamais un fichier existant.
set -C
# Git Bash (Windows) : ne pas réécrire les chemins internes aux conteneurs.
export MSYS2_ARG_CONV_EXCL='/app'
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-./backups}
PROJECT=${COMPOSE_PROJECT:-trameforms}
COMPOSE_FILE_PATH=${COMPOSE_FILE_PATH:-$HERE/compose.yaml}
ENV_FILE=${ENV_FILE:-$HERE/.env}
dc() { docker compose -p "$PROJECT" -f "$COMPOSE_FILE_PATH" --env-file "$ENV_FILE" "$@"; }

mkdir -p "$OUT"
# Horodatage + PID : deux sauvegardes lancees dans la meme seconde ne partagent pas de nom.
STAMP=$(date -u +%Y%m%dT%H%M%SZ)-$$
DUMP="$OUT/db-$STAMP.dump"
FILES="$OUT/uploads-$STAMP.tar.gz"
# Ecriture dans des fichiers temporaires, publies sous leur nom final seulement une fois relus.
DUMP_TMP="$DUMP.partial"
FILES_TMP="$FILES.partial"
for f in "$DUMP" "$FILES" "$DUMP_TMP" "$FILES_TMP"; do
  [ ! -e "$f" ] || { echo "Refus : $f existe deja, rien n'est ecrase." >&2; exit 1; }
done
# En cas d'echec, seuls les fichiers temporaires de CETTE execution sont retires.
cleanup() { rm -f -- "$DUMP_TMP" "$FILES_TMP"; }
trap cleanup EXIT INT TERM

# -T : pas de TTY ; le dump passe par la sortie standard, jamais par un fichier dans le conteneur.
dc exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner' > "$DUMP_TMP"
[ -s "$DUMP_TMP" ] || { echo "Sauvegarde base vide." >&2; exit 1; }
# Meme si le dossier existait deja avec d'autres droits : les fichiers restent prives.
chmod 600 "$DUMP_TMP"
# Verification : le dump doit etre relisible en entier.
dc exec -T db pg_restore --list < "$DUMP_TMP" > /dev/null
# Publication sans ecrasement : ln echoue si le nom final existe deja (operation atomique).
# Le dump est publie avant l'archive : si l'app est arretee ou en boucle, il reste disponible.
ln -- "$DUMP_TMP" "$DUMP"
echo "OK base    : $DUMP"

dc exec -T app tar -C /app/data -czf - uploads > "$FILES_TMP"
[ -s "$FILES_TMP" ] || { echo "Archive uploads vide." >&2; exit 1; }
chmod 600 "$FILES_TMP"
tar -tzf "$FILES_TMP" > /dev/null
ln -- "$FILES_TMP" "$FILES"
echo "OK uploads : $FILES"
