#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -f .env.production || ! -f livekit.yaml ]]; then
  echo 'Production env or LiveKit config is missing.' >&2
  exit 1
fi

existing_count="$(grep -c '^LIVEKIT_.*=' .env.production || true)"
if [[ "$existing_count" -eq 4 ]]; then
  echo 'LiveKit env already configured.'
  exit 0
fi
if [[ "$existing_count" -ne 0 ]]; then
  echo 'Partial LiveKit env found; review it before enabling video.' >&2
  exit 1
fi

key_pair="$(awk '/^keys:/{getline; sub(/^  /, ""); print; exit}' livekit.yaml)"
api_key="${key_pair%%:*}"
api_secret="${key_pair#*: }"
if [[ ! "$api_key" =~ ^[A-Za-z0-9_-]+$ || ! "$api_secret" =~ ^[A-Za-z0-9_-]{32,}$ ]]; then
  echo 'LiveKit config has no valid API key pair.' >&2
  exit 1
fi

umask 077
cat >> .env.production <<EOF
LIVEKIT_SERVER_URL=http://livekit:17880
LIVEKIT_PUBLIC_URL=wss://yoga-api.knightcoders.com
LIVEKIT_API_KEY=${api_key}
LIVEKIT_API_SECRET=${api_secret}
EOF
chmod 600 .env.production
echo 'LiveKit env enabled without changing existing credentials.'
