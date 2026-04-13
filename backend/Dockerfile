# syntax=docker/dockerfile:1.6
# ---- Builder ---------------------------------------------------------------
FROM node:20-alpine AS builder
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npx prisma generate && npm run build

# ---- Runtime ---------------------------------------------------------------
FROM node:20-alpine AS runtime
RUN apk add --no-cache openssl libc6-compat tini
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/prisma ./prisma

# Writable uploads dir
RUN mkdir -p /app/uploads && chown -R node:node /app
USER node

EXPOSE 4000
ENTRYPOINT ["/sbin/tini", "--"]
# Cluster mode for multi-core.  Set PORT via env.
CMD ["node", "--enable-source-maps", "dist/cluster.js"]
