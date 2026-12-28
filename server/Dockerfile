# DayEnglish API — build then run on Yandex Serverless Containers.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM alpine:3.22 AS voice-proxy
RUN apk add --no-cache curl unzip \
    && curl --fail --silent --show-error --location --output /tmp/xray.zip https://github.com/XTLS/Xray-core/releases/download/v26.10.31/Xray-linux-64.zip \
    && echo "e4bd9119f50ae7c41658b1abd0679ae06f98bd864a2907ff33f2f2cf7081b214  /tmp/xray.zip" | sha256sum -c - \
    && unzip -j /tmp/xray.zip xray -d /usr/local/bin

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache curl
COPY --from=voice-proxy /usr/local/bin/xray /usr/local/bin/xray
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY third-party ./third-party
RUN if [ -f third-party/telephoning/catalog.json ]; then node --input-type=module -e "import { privateCourseCatalogReady } from './dist/ai-call/guidedCourseRemaining.js'; if (!privateCourseCatalogReady) throw new Error('Incomplete private Telephoning hint catalog')"; fi
# Serverless Containers inject PORT; the app reads it (default 8080).
EXPOSE 8080
CMD ["node", "dist/index.js"]
