FROM node:22-alpine

WORKDIR /app

COPY index.html style.css app.js core.js pluggy.js sync-engine.js local-store.js sw.js manifest.webmanifest icon-192.png icon-512.png tests.html demo.js ./
COPY server ./server

ENV NODE_ENV=production
ENV PORT=3003
ENV DB_PATH=/data/financas.db
ENV TZ=America/Sao_Paulo

EXPOSE 3003

CMD ["node", "server/server.js"]
