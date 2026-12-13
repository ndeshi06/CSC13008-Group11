FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY services/api/package.json ./services/api/
RUN npm ci --workspace @cinema/api --omit=dev

COPY services/api/src/ ./services/api/src/

USER node
CMD ["node", "services/api/src/server.js"]
