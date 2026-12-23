FROM node:22-alpine

WORKDIR /app

COPY . .

ENV NODE_ENV=production \
    PORT=4180 \
    HOST=0.0.0.0

EXPOSE 4180

CMD ["node", "server.js"]
