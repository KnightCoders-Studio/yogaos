# YogaOS VPS deployment

This deployment uses three HTTPS hosts on `168.110.209.43`:

- `yoga.knightcoders.com` → Academy (`127.0.0.1:13000`)
- `yoga-manage.knightcoders.com` → Management (`127.0.0.1:13001`)
- `yoga-api.knightcoders.com` → API (`127.0.0.1:14000`)

The containers use a dedicated PostgreSQL and Redis network and volumes. They do not share services or ports with other apps on the VPS. Video is an optional Compose profile and is disabled by default.

## First install

From the repository root on the VPS:

```bash
bash infrastructure/vps/init-env.sh
sudo docker compose --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml build api
sudo docker compose --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml up -d postgres redis
sudo docker compose --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml run --rm api pnpm --filter @yogaos/database exec prisma migrate deploy
sudo docker compose --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml up -d api academy management workers
```

Install `nginx-yogaos.conf` as `/etc/nginx/sites-available/yogaos`, enable it, test Nginx, then issue certificates with `certbot --nginx -d <hostname>` for each hostname. Certbot updates the installed Nginx file. Keep those TLS changes when updating the app.

## Update

Transfer source changes without `.env`, `.env.local`, database dumps, `node_modules`, build output, or `uploads`. Keep `infrastructure/vps/.env.production`, `infrastructure/vps/livekit.yaml`, and all Docker volumes on the server. Take a backup, build the new image, apply migrations, then recreate services:

```bash
bash infrastructure/vps/backup.sh
sudo docker compose --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml build api
sudo docker compose --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml run --rm api pnpm --filter @yogaos/database exec prisma migrate deploy
sudo docker compose --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml up -d api academy management workers
```

The API reports database and Redis connectivity at `/v1/health`. Server backups are stored under `backups/` for 14 days; the VPS cron job runs `backup.sh` daily at 02:00 UTC (07:30 IST). Copy backups off the VPS separately for disaster recovery.

Production payment capture and video need provider setup and acceptance tests before enabling them. Manual invoice payment recording is available in Management. Do not turn on the test payment sandbox in production.

## Online classroom

YogaOS uses the optional `livekit` Compose profile for teacher and student camera, microphone, screen sharing, and synchronized sequence presentation. Run `bash infrastructure/vps/init-livekit.sh` on a fresh server. If `livekit.yaml` already exists but the environment lacks LiveKit keys, run `bash infrastructure/vps/enable-livekit-env.sh` to reuse its existing keys. The API public WSS URL is `wss://yoga-api.knightcoders.com`; Nginx must proxy `/rtc` to `127.0.0.1:17880` with WebSocket upgrade headers. Start services with `sudo docker compose --profile video --env-file infrastructure/vps/.env.production -f infrastructure/vps/compose.yml up -d livekit api academy management workers`.

The Oracle Cloud Security List or NSG must allow inbound `17881/TCP` and `17882/UDP` from `0.0.0.0/0` for WebRTC media. HTTPS signaling on 443 alone does not carry classroom audio/video. See [LiveKit's port requirements](https://docs.livekit.io/transport/self-hosting/ports-firewall/).
