FROM node:22-alpine

WORKDIR /workspace

COPY packages/shared ./packages/shared
COPY mobile/package.json mobile/package-lock.json* ./mobile/
RUN cd mobile && npm install

COPY mobile ./mobile

WORKDIR /workspace/mobile
EXPOSE 8081

CMD ["npx", "expo", "start", "--host", "lan", "--port", "8081"]
