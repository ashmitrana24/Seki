# Seki: gateway, CLI, demo agent and mock servers in one image (see compose.demo.yaml).
# The build stage bundles each program with esbuild; the runtime stage holds only those
# bundles, the migrations, the policy and the config, and runs as the unprivileged `node` user.

# Pinned by digest so a re-pushed tag cannot change what runs; update tag and digest together.
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /src
RUN corepack enable
COPY . .
# The site (apps/web) is not part of the image; only its package.json is copied, so the
# lockfile still matches the workspace.
RUN pnpm install --frozen-lockfile --filter "!@seki/web"
RUN node --import tsx scripts/bundle.ts

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /src/dist ./dist
COPY --from=build /src/packages/store/migrations ./migrations
COPY --from=build /src/policies ./policies
COPY --from=build /src/gateway.docker.yaml ./
# Mount points for the demo's volumes; a fresh named volume takes this ownership.
RUN mkdir .data token && chown node:node .data token
USER node
EXPOSE 8787
CMD ["node", "dist/gateway.mjs"]
