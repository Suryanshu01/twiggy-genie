FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund && mkdir /data && chown node:node /data
COPY --chown=node:node . .
USER node
ENV PORT=3000 DATABASE=/data/twiggy.sqlite
EXPOSE 3000
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "scripts/serve.js"]
