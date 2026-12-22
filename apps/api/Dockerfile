FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json tsconfig.base.json turbo.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/crypto/package.json packages/crypto/
COPY packages/db/package.json packages/db/
COPY packages/ai-gateway/package.json packages/ai-gateway/
COPY apps/api/package.json apps/api/

RUN pnpm install --frozen-lockfile --filter @quetzalcoatl/api...

COPY packages packages
COPY apps/api apps/api

RUN pnpm --filter @quetzalcoatl/api... build

EXPOSE 3001
CMD ["node", "apps/api/dist/server.js"]
