FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=8000 \
    UPLOAD_DIR=/data

COPY package.json server.js ./
COPY public ./public

RUN mkdir -p /data && chown -R node:node /data

USER node

EXPOSE 8000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8000/api/health || exit 1

CMD ["node", "server.js"]
