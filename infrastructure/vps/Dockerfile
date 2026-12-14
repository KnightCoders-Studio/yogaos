FROM node:24-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm@12.16.1

WORKDIR /app
COPY . .

ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_ACADEMY_URL
ARG NEXT_PUBLIC_MANAGEMENT_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_ACADEMY_URL=$NEXT_PUBLIC_ACADEMY_URL \
    NEXT_PUBLIC_MANAGEMENT_URL=$NEXT_PUBLIC_MANAGEMENT_URL

RUN pnpm install --frozen-lockfile \
    && pnpm db:generate \
    && pnpm build --concurrency=1 --env-mode=loose

ENV NODE_ENV=production
