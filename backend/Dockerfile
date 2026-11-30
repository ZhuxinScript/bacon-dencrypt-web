# Build the native engine and matching Luau command-line tools.
FROM rust:1-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends cmake g++ make git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY bacon-deobfuscation-main/ ./
RUN git clone --depth 1 https://github.com/luau-lang/luau.git /tmp/luau \
 && cmake -S /tmp/luau -B /tmp/luau/build -DCMAKE_BUILD_TYPE=Release -DLUAU_BUILD_CLI=ON -DLUAU_BUILD_TESTS=OFF \
 && cmake --build /tmp/luau/build --config Release --target Luau.Repl.CLI Luau.Compile.CLI Luau.Ast.CLI -j2 \
 && mkdir -p /out/lua_bin \
 && find /tmp/luau/build -type f \( -name luau -o -name luau-compile -o -name luau-ast \) -perm -111 -exec cp {} /out/lua_bin/ \\;
RUN cargo build --release --bin bgdeobf
RUN mkdir -p /out/bin && cp target/release/bgdeobf /out/bin/bgdeobf && cp -a /out/lua_bin /out/bin/lua_bin

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=8080 BGDEOBF_BIN=/app/bin/bgdeobf
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/server.mjs ./server.mjs
COPY --from=build /out/bin ./bin
RUN chmod +x /app/bin/bgdeobf /app/bin/lua_bin/*
EXPOSE 8080
CMD ["node","server.mjs"]
