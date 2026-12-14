#!/usr/bin/env bash
set -euo pipefail

app_dir="$(cd "$(dirname "$0")/../.." && pwd)"
backup_dir="$app_dir/backups"
mkdir -p "$backup_dir"
chmod 700 "$backup_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
compose=(sudo docker compose --env-file "$app_dir/infrastructure/vps/.env.production" -f "$app_dir/infrastructure/vps/compose.yml")

"${compose[@]}" exec -T postgres sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$backup_dir/yogaos-db-$stamp.dump"
"${compose[@]}" exec -T api tar -czf - -C /app/apps/api/uploads . > "$backup_dir/yogaos-uploads-$stamp.tar.gz"
test -s "$backup_dir/yogaos-db-$stamp.dump"
test -s "$backup_dir/yogaos-uploads-$stamp.tar.gz"
chmod 600 "$backup_dir/yogaos-db-$stamp.dump" "$backup_dir/yogaos-uploads-$stamp.tar.gz"

find "$backup_dir" -maxdepth 1 -type f -name 'yogaos-db-*.dump' -mtime +14 -delete
find "$backup_dir" -maxdepth 1 -type f -name 'yogaos-uploads-*.tar.gz' -mtime +14 -delete
echo "YogaOS backup completed: $stamp"
