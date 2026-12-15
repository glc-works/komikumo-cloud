# Multi-stage production Dockerfile for msync-cloud-api
FROM rust:1.89-bookworm AS builder
WORKDIR /app

COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY migrations ./migrations

RUN cargo build --release --locked

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --create-home msync \
    && mkdir -p /data/media \
    && chown -R msync:msync /data/media

WORKDIR /app
COPY --from=builder /app/target/release/msync-cloud-api /usr/local/bin/msync-cloud-api

USER msync
ENV RUST_LOG=info,msync_cloud_api=info
ENV PORT=8080
EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/msync-cloud-api"]
