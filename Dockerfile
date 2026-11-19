FROM node:22-alpine AS base

# Install dependencies only when needed
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

# Install dependencies based on the preferred package manager
COPY package.json package-lock.json* ./
COPY prisma ./prisma/
ENV npm_config_onnxruntime_node_install_cuda=skip
RUN npm ci --legacy-peer-deps

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Next.js collects completely anonymous telemetry data about general usage.
# Learn more here: https://nextjs.org/telemetry
# Uncomment the following line in case you want to disable telemetry during the build.
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# Production image, copy all the files and run next
FROM base AS runner
RUN apk add --no-cache curl libc6-compat
WORKDIR /app

# Recibir ARGs de Coolify
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_API_CUSTOMER
ARG NEXT_PUBLIC_API_KEY

# Convertir ARGs a ENV para runtime (con y sin prefijo NEXT_PUBLIC_)
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Variables para client-side (browser)
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_PUBLIC_API_CUSTOMER=${NEXT_PUBLIC_API_CUSTOMER}
ENV NEXT_PUBLIC_API_KEY=${NEXT_PUBLIC_API_KEY}
# Variables para server-side (API routes)
ENV API_URL=${NEXT_PUBLIC_API_URL}
ENV API_CUSTOMER=${NEXT_PUBLIC_API_CUSTOMER}
ENV API_KEY=${NEXT_PUBLIC_API_KEY}

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public

# Set the correct permission for prerender cache
RUN mkdir .next
RUN chown nextjs:nodejs .next

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/sharp ./node_modules/sharp
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@img ./node_modules/@img

ENV NEXT_SHARP_PATH=/app/node_modules/sharp

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# server.js is created by next build from the standalone output
# https://nextjs.org/docs/pages/api-reference/config/next-config-js/output
CMD ["node", "server.js"]
