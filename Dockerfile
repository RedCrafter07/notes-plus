# syntax=docker/dockerfile:1

# The RedNotes Plus web build (a static PWA, TARGET=web) served by the small
# Go server in docker/web-server, in a distroless image with no shell and no
# package manager, running as the nonroot user.
#
# Stages:
#   web      Rust, wasm, Bun and Vite: what `mise run build-web` does
#   compress gzip and brotli siblings of the text files and the wasm
#   server   Go: runs the server tests, then builds a static binary
#   (final)  distroless: the server and the web build only

# ---------------------------------------------------------------------------
# web: the same steps as `mise run build-web` (build-wasm-release, then
# `bunx vite build` with TARGET=web), without mise.
# ---------------------------------------------------------------------------
FROM rust:1.98.0-bookworm AS web

# Pins: Rust and Bun are the versions mise.toml pins; wasm-bindgen-cli must be
# the exact version of the wasm-bindgen library in Cargo.lock (0.2.130).
ARG BUN_VERSION=1.4.0
ARG WASM_BINDGEN_VERSION=0.2.130
ENV BUN_INSTALL=/opt/bun
ENV PATH=/opt/bun/bin:${PATH}

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates unzip \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://bun.sh/install | bash -s "bun-v${BUN_VERSION}"

RUN rustup target add wasm32-unknown-unknown \
 && cargo install wasm-bindgen-cli --version "${WASM_BINDGEN_VERSION}" --locked

# Dependencies first, so a source change does not reinstall them.
WORKDIR /src/app
COPY app/package.json app/bun.lock app/bunfig.toml ./
RUN --mount=type=cache,target=/opt/bun/install/cache,sharing=locked \
    bun install --frozen-lockfile

WORKDIR /src
COPY . .

# Release wasm for both crates, then wasm-bindgen --target web. The wasm is not run
# through wasm-opt: binaryen 108 (Debian's package) breaks the externref table, and
# the saving is under 10 % (see wasm-opt in common-wasm/Cargo.toml). The outputs go
# to the gitignored folders the app imports from (app/src/lib/platform/wasm and
# app/src/lib/collab/wasm). The cargo target dir is a cache mount, so the files are
# read in the same RUN that builds them.
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/src/target,sharing=locked \
    cargo build --locked --release --target wasm32-unknown-unknown -p common-wasm -p collab-wasm \
 && mkdir -p app/src/lib/platform/wasm app/src/lib/collab/wasm \
 && wasm-bindgen --target web --out-dir app/src/lib/platform/wasm \
      target/wasm32-unknown-unknown/release/common_wasm.wasm \
 && wasm-bindgen --target web --out-dir app/src/lib/collab/wasm \
      target/wasm32-unknown-unknown/release/collab_wasm.wasm

# No .git in the context, so the commit is passed in (without it: "unknown").
# Declared here, so a new commit does not rebuild the layers above.
ARG RNP_COMMIT=""
RUN cd app && TARGET=web RNP_COMMIT="${RNP_COMMIT}" bunx vite build

# ---------------------------------------------------------------------------
# compress: a .gz and a .br next to each text file and each wasm file. The
# originals stay, for clients that accept neither. Already-compressed formats
# (png, woff2) are left alone.
# ---------------------------------------------------------------------------
FROM debian:bookworm-slim AS compress
RUN apt-get update \
 && apt-get install -y --no-install-recommends brotli \
 && rm -rf /var/lib/apt/lists/*
COPY --from=web /src/app/build /out
RUN find /out -type f \( -name '*.html' -o -name '*.js' -o -name '*.mjs' -o -name '*.css' \
      -o -name '*.json' -o -name '*.webmanifest' -o -name '*.svg' -o -name '*.txt' \
      -o -name '*.wasm' \) -print0 \
 | xargs -0 -r -n 1 sh -c 'gzip -9 -n -c "$1" > "$1.gz" && brotli -q 11 -c "$1" > "$1.br"' _

# ---------------------------------------------------------------------------
# server: the tests run first, so a failing test fails the image build.
# ---------------------------------------------------------------------------
FROM golang:1.26-bookworm AS server
ENV CGO_ENABLED=0
WORKDIR /src
COPY docker/web-server/ ./
RUN go vet ./... && go test -count=1 ./...
RUN mkdir -p /out && go build -trimpath -ldflags "-s -w" -o /out/server .

# ---------------------------------------------------------------------------
# Runtime: distroless, no shell, no curl. The image runs as uid 65532 (the
# nonroot user), written numerically so a Kubernetes runAsNonRoot check can
# verify it.
# ---------------------------------------------------------------------------
FROM gcr.io/distroless/static-debian12:nonroot

# The source label links the published image to the GitHub repository.
LABEL org.opencontainers.image.title="RedNotes Plus (web)" \
      org.opencontainers.image.description="Static web build of RedNotes Plus, served by a small Go server" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/RedCrafter07/notes-plus" \
      org.opencontainers.image.url="https://github.com/RedCrafter07/notes-plus"

COPY --from=server /out/server /server
COPY --from=compress /out /srv

ENV PORT=8080
EXPOSE 8080
USER 65532:65532

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["/server", "-healthcheck"]

ENTRYPOINT ["/server"]
