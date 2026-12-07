#!/usr/bin/env bash
#
# Backs up the admin DB (auth_admins) from the admin-db container.
#
# Writes BACKUP_DIR/admin-db-YYYYmmdd-HHMMSS.sql.gz (default
# ~/backups/admin-db/), keeps the KEEP newest dumps (default 14) and deletes
# older ones. Exits non-zero if anything fails; a failed run never leaves a
# partial dump behind under the final name, and never deletes old dumps.
#
# The dump is taken INSIDE the container with mariadb-dump as root, using the
# MARIADB_ROOT_PASSWORD and MARIADB_DATABASE the container already has from
# db.env - no credentials are stored here. The password is passed via
# MYSQL_PWD rather than -p so it doesn't appear in the process list.
# --single-transaction gives a consistent snapshot of the InnoDB tables
# without locking out the backend.
#
# Run by hand (as the deploy user, the one that owns the Quadlet units):
#   deploy/backup-db.sh
#
# Install the daily timer (plain systemd user units, not Quadlet):
#   1. In deploy/systemd/admin-db-backup.service, replace CHANGE_ME_REPO_DIR
#      with the backend repo path (normally /srv/admin-panel-project/backend).
#   2. cp deploy/systemd/admin-db-backup.service deploy/systemd/admin-db-backup.timer \
#        ~/.config/systemd/user/
#   3. systemctl --user daemon-reload
#      systemctl --user enable --now admin-db-backup.timer
#   Check: systemctl --user list-timers admin-db-backup.timer
#          journalctl --user -u admin-db-backup.service
#   (Needs `loginctl enable-linger <user>`, already required by the Quadlet
#   units, so the timer also runs while nobody is logged in.)
#
# Restore a dump into the running container (replaces the tables it contains):
#   gunzip -c ~/backups/admin-db/admin-db-<timestamp>.sql.gz | podman exec -i admin-db sh -c \
#     'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb -uroot "$MARIADB_DATABASE"'
#
# Settings can be overridden on the command line, e.g.
#   KEEP=30 deploy/backup-db.sh

set -euo pipefail

CONTAINER="${CONTAINER:-admin-db}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/backups/admin-db}"
KEEP="${KEEP:-14}"

die() {
  echo "ERROR: $*" >&2
  exit 1
}

[[ "$KEEP" =~ ^[1-9][0-9]*$ ]] || die "KEEP must be a positive integer (got '$KEEP')"
command -v podman >/dev/null || die "podman not found"
[[ "$(podman container inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null)" == true ]] \
  || die "container $CONTAINER is not running"

mkdir -p "$BACKUP_DIR"
# Dumps contain password hashes and personal data: owner-only.
chmod 700 "$BACKUP_DIR"
umask 077

final="$BACKUP_DIR/admin-db-$(date +%Y%m%d-%H%M%S).sql.gz"
partial="$final.partial"
# Remove the partial file on any failure or interruption.
trap 'rm -f "$partial"' EXIT

echo "Dumping $CONTAINER to $final"
# pipefail: a mariadb-dump failure fails the pipeline even though gzip succeeds.
podman exec "$CONTAINER" sh -c \
  'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb-dump -uroot \
     --single-transaction --routines --triggers --events "$MARIADB_DATABASE"' \
  | gzip > "$partial" \
  || die "mariadb-dump failed"

gzip -t "$partial" || die "dump is not a valid gzip file"
# mariadb-dump ends a complete dump with a "-- Dump completed" line; its
# absence means the output was cut short.
gunzip -c "$partial" | tail -n 1 | grep -q '^-- Dump completed' \
  || die "dump looks incomplete (no '-- Dump completed' trailer)"

mv "$partial" "$final"
trap - EXIT
echo "Wrote $final ($(du -h "$final" | cut -f1))"

# Retention: keep the KEEP newest dumps. The glob expands in name order, and
# the timestamp in the name makes that chronological (oldest first), so
# everything before the last KEEP entries is deleted. Only files matching our
# own naming pattern are touched.
shopt -s nullglob
dumps=("$BACKUP_DIR"/admin-db-*.sql.gz)
excess=$((${#dumps[@]} - KEEP))
for ((i = 0; i < excess; i++)); do
  rm -f -- "${dumps[i]}"
  echo "Removed old dump ${dumps[i]##*/}"
done
