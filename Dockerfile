# Two images (see compose.demo.yaml), both running as the unprivileged `node` user:
# - the default target: gateway, CLI, demo agent and mock servers, bundled with esbuild, plus
#   the migrations, the policy and the config;
# - `--target dashboard`: the operator dashboard as a Next.js standalone server.

# Pinned by digest so a re-pushed tag cannot change what runs; update tag and digest together.
# The build stages run on the building machine's own platform, whatever the target: their
# output is plain JavaScript, so nothing needs emulating.
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS deps
WORKDIR /src
RUN corepack enable
COPY . .
# The site (apps/web) is not part of the image; only its package.json is copied, so the
# lockfile still matches the workspace.
RUN pnpm install --frozen-lockfile --filter "!@seki/web"

FROM deps AS build
RUN node --import tsx scripts/bundle.ts

FROM deps AS dashboard-build
# Next writes the rewrite to the admin API into the build, so its address is fixed here.
ARG ADMIN_URL=http://gateway:8788
ENV ADMIN_URL=$ADMIN_URL NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @seki/dashboard build

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS dashboard
WORKDIR /app
# The live event stream reads ADMIN_URL at run time; keep it equal to the build's.
ARG ADMIN_URL=http://gateway:8788
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 ADMIN_URL=$ADMIN_URL HOSTNAME=0.0.0.0 PORT=3001
COPY --from=dashboard-build /src/apps/dashboard/.next/standalone ./
COPY --from=dashboard-build /src/apps/dashboard/.next/static ./apps/dashboard/.next/static
USER node
EXPOSE 3001
CMD ["node", "apps/dashboard/server.js"]

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS gateway
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /src/dist ./dist
COPY --from=build /src/packages/store/migrations ./migrations
COPY --from=build /src/policies ./policies
COPY --from=build /src/gateway.docker.yaml ./
# Mount points for the demo's volumes; a fresh named volume takes this ownership.
RUN mkdir .data token && chown node:node .data token
# `docker compose exec gateway seki <command>`
RUN printf '#!/bin/sh\nexec node /app/dist/seki.mjs "$@"\n' > /usr/local/bin/seki && chmod +x /usr/local/bin/seki
USER node
EXPOSE 8787
CMD ["node", "dist/gateway.mjs"]
