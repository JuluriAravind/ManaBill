# ---- Stage 1: build the frontend ----
FROM node:22-alpine AS frontend-build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig*.json vite.config.ts tailwind.config.js postcss.config.js index.html ./
COPY src ./src
COPY shared ./shared
RUN npm run build

# ---- Stage 2: runtime ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY shared ./shared
COPY --from=frontend-build /app/dist ./dist

# Persistent SQLite data lives outside the image via the DATA_DIR volume.
ENV DATA_DIR=/data
VOLUME ["/data"]

EXPOSE 3000
CMD ["npx", "tsx", "server/index.ts"]
