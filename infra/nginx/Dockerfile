# syntax=docker/dockerfile:1
# Contexte de build : racine du projet (voir docker-compose.yml)

# ---------- Étape 1 : build Angular ----------
FROM node:22-alpine AS frontend-build
WORKDIR /app
COPY frontend/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm install --no-audit --no-fund
COPY frontend/ ./
RUN npx ng build --configuration production

# ---------- Étape 2 : Nginx ----------
FROM nginx:1.27-alpine
RUN apk add --no-cache openssl

COPY infra/nginx/nginx.conf /etc/nginx/nginx.conf
COPY infra/nginx/snippets/ /etc/nginx/snippets/
COPY infra/nginx/10-generate-certs.sh /docker-entrypoint.d/10-generate-certs.sh
# Normalise les fins de ligne (projet édité sous Windows) et rend exécutable
RUN sed -i 's/\r$//' /docker-entrypoint.d/10-generate-certs.sh \
 && chmod +x /docker-entrypoint.d/10-generate-certs.sh \
 && rm -f /etc/nginx/conf.d/default.conf

COPY --from=frontend-build /app/dist/frontend/browser/ /usr/share/nginx/html/

EXPOSE 80 443
