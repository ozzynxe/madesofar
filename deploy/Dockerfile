FROM node:22-bookworm-slim AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY capture.mjs bridge.mjs ./
USER node

FROM base AS renderer
USER root
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends chromium-headless-shell fonts-liberation fonts-noto-color-emoji && rm -rf /var/lib/apt/lists/*
COPY renderer.mjs ./
USER node
CMD ["node","renderer.mjs"]

FROM base AS web
COPY releases.mjs team.mjs impact.mjs ownership.mjs reviews.mjs handoff.mjs referrals.mjs invitations.mjs upload-grants.mjs objects.mjs snapshots.mjs server.mjs creator.mjs curation.mjs commercial.mjs signin.mjs creations.mjs source.mjs collaboration.mjs agents.mjs community.mjs services.mjs ./
COPY public ./public
CMD ["node","--max-old-space-size=150","server.mjs"]
