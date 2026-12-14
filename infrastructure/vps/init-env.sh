#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
if [[ -e .env.production ]]; then
  echo '.env.production already exists; keeping the current credentials.'
  exit 0
fi

umask 077
postgres_password="$(openssl rand -hex 32)"
redis_password="$(openssl rand -hex 32)"
jwt_secret="$(openssl rand -hex 48)"
encryption_key="$(openssl rand -base64 32)"

cat > .env.production <<EOF
NODE_ENV=production
API_PORT=4000
API_BIND_HOST=0.0.0.0
DATABASE_URL=postgresql://yogaos:${postgres_password}@postgres:5432/yogaos?schema=public
POSTGRES_USER=yogaos
POSTGRES_PASSWORD=${postgres_password}
POSTGRES_DB=yogaos
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_PASSWORD=${redis_password}
REDIS_URL=redis://:${redis_password}@redis:6379
JWT_SECRET=${jwt_secret}
CURRENT_ENCRYPTION_KEY_VERSION=2
ENCRYPTION_KEY=${encryption_key}
NEXT_PUBLIC_API_URL=https://yoga-api.knightcoders.com/v1
NEXT_PUBLIC_APP_URL=https://yoga.knightcoders.com
NEXT_PUBLIC_ACADEMY_URL=https://yoga.knightcoders.com
NEXT_PUBLIC_MANAGEMENT_URL=https://yoga-manage.knightcoders.com
CORS_ALLOWED_ORIGINS=https://yoga.knightcoders.com,https://yoga-manage.knightcoders.com
TRUST_PROXY=172.16.0.0/12,127.0.0.1
ALLOW_LOCAL_AUTH_DEBUG=false
ALLOW_TEST_PAYMENT_SANDBOX=false
RAZORPAY_TEST_ENABLED=false
LOG_LEVEL=info
EOF

chmod 600 .env.production
echo 'Created production environment with new secrets.'
