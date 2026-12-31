# L'interface se construit sur la machine hôte ; seules les dépendances d'exécution dépendent de la cible.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:24-alpine
WORKDIR /app
# Lit les photos que sharp ne décode pas (HEIC des téléphones, JPEG XL…) : server/lib/files.ts
RUN apk add --no-cache imagemagick imagemagick-heic imagemagick-jxl imagemagick-jp2
ENV NODE_ENV=production ATTROUPE_DATA_DIR=/data PORT=3000
RUN mkdir /data && chown node:node /data
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/client/dist ./client/dist
COPY package.json ./
COPY shared ./shared
COPY server ./server
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=4s --start-period=10s CMD wget -qO- http://127.0.0.1:3000/api/sante || exit 1
CMD ["node", "server/index.ts"]
