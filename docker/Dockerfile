# Keep the Node major in step with .nvmrc.
FROM node:20-bookworm

# pnpm comes from corepack, pinned to package.json's packageManager. COREPACK_HOME is
# moved out of root's home so the unprivileged `node` user can run the shim.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    COREPACK_HOME=/usr/local/share/corepack
RUN corepack enable \
 && corepack prepare pnpm@9.15.0 --activate \
 && chmod -R a+rX "$COREPACK_HOME"

# gitleaks, for the pre-commit hook on a host that has none (see bin/pre-commit).
# To upgrade, take both checksums from the release's checksums.txt.
ARG GITLEAKS_VERSION=8.30.1
RUN set -eu; \
    case "$(dpkg --print-architecture)" in \
      amd64) arch=x64; sha=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;; \
      arm64) arch=arm64; sha=e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080 ;; \
      *) echo "no pinned gitleaks for this architecture" >&2; exit 1 ;; \
    esac; \
    curl -fsSL -o /tmp/gitleaks.tar.gz "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_${arch}.tar.gz"; \
    echo "${sha}  /tmp/gitleaks.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/gitleaks.tar.gz -C /usr/local/bin --no-same-owner gitleaks; \
    rm /tmp/gitleaks.tar.gz

USER node
ENV npm_config_store_dir=/home/node/.pnpm-store

# Fill the pnpm store from the lockfile alone, so a fresh worktree's
# `pnpm install --offline` links from the image instead of hitting the registry.
# The layer is keyed on pnpm-lock.yaml (plus the two config files pnpm reads with
# it), so every worktree whose lockfile matches one already built reuses it.
# .dockerignore narrows the build context to just these files.
COPY --chown=node:node pnpm-lock.yaml pnpm-workspace.yaml .npmrc /home/node/deps/
# --ignore-scripts: lifecycle scripts belong to `pnpm install` in the container, where
# the workspace they expect exists; here there is no package.json for them to find.
#
# bin/dexec runs commands as the host user's uid, not `node` (see the comment there),
# and that uid exists nowhere in this image. The chmod opens up the home directory,
# including the pnpm store, so whichever uid execs can write caches and add to the
# store. It must stay in this RUN: in a layer of its own it would copy the whole
# store into a second layer just to change its mode bits.
RUN cd /home/node/deps && pnpm fetch --ignore-scripts && chmod -R a+rwX /home/node
