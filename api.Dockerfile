FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json nest-cli.json ./
COPY src ./src
COPY scripts/build-web.cjs ./scripts/build-web.cjs
COPY index.html app.js styles.css finance-engine.js favicon.svg ./
RUN npm run build
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
COPY finance-engine.js ./
COPY scripts/backup.cjs ./scripts/backup.cjs
COPY infra/certs ./infra/certs
EXPOSE 3000
CMD ["node","dist/main"]
