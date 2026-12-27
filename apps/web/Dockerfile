FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace @cinema/web --include=dev

COPY apps/web/index.html apps/web/vite.config.js ./apps/web/
COPY apps/web/src/ ./apps/web/src/
COPY docs/api/openapi.json ./docs/api/openapi.json
ENV VITE_API_BASE_URL=/api/v1
RUN npm run build

FROM nginx:1.28-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist/ /usr/share/nginx/html/
COPY docs/api/openapi.json /usr/share/nginx/html/docs/openapi.json
