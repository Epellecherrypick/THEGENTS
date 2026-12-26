FROM node:24-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci
COPY . .

ARG SITE_URL
ARG RENDER_EXTERNAL_URL
ARG VITE_SUPPORT_EMAIL
ARG VITE_DELIVERY_INFO
ARG VITE_RETURNS_INFO
ENV SITE_URL=$SITE_URL \
    VITE_SUPPORT_EMAIL=$VITE_SUPPORT_EMAIL \
    VITE_DELIVERY_INFO=$VITE_DELIVERY_INFO \
    VITE_RETURNS_INFO=$VITE_RETURNS_INFO
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=5000

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/start.js /app/server.js ./
COPY --from=build /app/api ./api
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/src/catalog.js ./src/catalog.js

USER node
EXPOSE 5000
CMD ["node", "start.js"]
