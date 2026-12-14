#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
if [[ ! -f .env.production ]]; then
  echo 'Run init-env.sh first.' >&2
  exit 1
fi
if [[ -e livekit.yaml ]] || grep -q '^LIVEKIT_API_KEY=' .env.production; then
  echo 'LiveKit configuration already exists; keeping the current credentials.'
  exit 0
fi

umask 077
api_key="yogaos_$(openssl rand -hex 12)"
api_secret="$(openssl rand -hex 32)"

cat >> .env.production <<EOF
LIVEKIT_SERVER_URL=http://livekit:17880
LIVEKIT_PUBLIC_URL=wss://yoga-api.knightcoders.com
LIVEKIT_API_KEY=${api_key}
LIVEKIT_API_SECRET=${api_secret}
EOF

cat > livekit.yaml <<EOF
port: 17880
rtc:
  tcp_port: 17881
  udp_port: 17882
  node_ip: 168.110.209.43
  use_external_ip: false
keys:
  ${api_key}: ${api_secret}
logging:
  level: info
EOF

chmod 600 .env.production livekit.yaml
echo 'Created private YogaOS LiveKit credentials and configuration.'
