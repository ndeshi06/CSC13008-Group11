FROM axllent/mailpit:v1.27 AS mailpit

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY services/notification/package.json ./services/notification/
RUN npm ci --workspace @cinema/notification-service --omit=dev
COPY services/notification/src/ ./services/notification/src/
COPY services/notification/db/ ./services/notification/db/
COPY --from=mailpit /mailpit /usr/local/bin/mailpit
COPY services/notification/docker-entrypoint.sh /usr/local/bin/notification-entrypoint
RUN chmod 755 /usr/local/bin/mailpit /usr/local/bin/notification-entrypoint
USER node
CMD ["notification-entrypoint"]
