FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY services/payment/package.json ./services/payment/
RUN npm ci --workspace @cinema/payment-service --omit=dev
COPY services/payment/src/ ./services/payment/src/
COPY services/payment/db/ ./services/payment/db/
COPY packages/shared/demo/ ./packages/shared/demo/
USER node
CMD ["node", "services/payment/src/server.js"]
