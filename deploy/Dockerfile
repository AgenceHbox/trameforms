# Image de base : pour une construction strictement reproductible, passer un condensat
# (--build-arg NODE_IMAGE=node:24-bookworm-slim@sha256:...) releve et consigne dans le runbook.
ARG NODE_IMAGE=node:24-bookworm-slim

# ---- dependances (build) ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# npm ci installe aussi les devDependencies (prisma, dotenv), epinglees par le lock.
RUN npm ci

# ---- construction ----
FROM ${NODE_IMAGE} AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# DATABASE_URL factice requise par la collecte des routes (client Prisma).
ENV DATABASE_URL="postgresql://hbox_forms:build@localhost:5432/hbox_forms?schema=public"
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate
RUN npm run build

# ---- execution ----
FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# Sortie Next.js standalone.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
# Prisma et dotenv fournis localement, epingles via package-lock.json (pas d'installation globale).
COPY --from=builder /app/node_modules ./node_modules
RUN mkdir -p /app/data/uploads && chown -R node:node /app
USER node
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV UPLOAD_DIR=/app/data/uploads
ENV NEXT_TELEMETRY_DISABLED=1
# Sonde : /api/health repond 200 si l'app tourne et que la base accepte une requete. Delai de
# demarrage large : les migrations Prisma s'executent avant le serveur. Pas de curl dans l'image.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# prisma et dotenv sont presents dans node_modules (devDependencies installees par npm ci).
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node server.js"]
