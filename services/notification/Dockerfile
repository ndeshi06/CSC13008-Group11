FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY services/notification/package.json ./services/notification/
RUN npm ci --workspace @cinema/notification-service --omit=dev
COPY services/notification/src/ ./services/notification/src/
COPY services/notification/db/ ./services/notification/db/
USER node
CMD ["node", "services/notification/src/server.js"]
