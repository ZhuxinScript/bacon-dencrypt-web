# Build the native engine and matching Luau command-line tools.
# Build context harus root repo (folder yang berisi bacon-deobfuscation-main/ dan backend/).
FROM rust:1-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends cmake g++ make git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY bacon-deobfuscation-main/ ./
RUN git clone --depth 1 https://github.com/luau-lang/luau.git /tmp/luau \
 && cmake -S /tmp/luau -B /tmp/luau/build -DCMAKE_BUILD_TYPE=Release -DLUAU_BUILD_CLI=ON -DLUAU_BUILD_TESTS=OFF \
 && cmake --build /tmp/luau/build --config Release --target Luau.Repl.CLI Luau.Compile.CLI Luau.Ast.CLI -j2 \
 && mkdir -p /out/lua_bin \
 && find /tmp/luau/build -type f \( -name luau -o -name luau-compile -o -name luau-ast \) -perm -111 -exec cp {} /out/lua_bin/ \; \
 && for t in luau luau-compile luau-ast; do test -x /out/lua_bin/$t || { echo "FATAL: $t tidak ter-build"; exit 1; }; done
RUN cargo build --release --bin bgdeobf
RUN mkdir -p /out/bin && cp target/release/bgdeobf /out/bin/bgdeobf && cp -a /out/lua_bin /out/bin/lua_bin \
 && test -x /out/bin/bgdeobf

FROM node:22-bookworm-slim
ENV NODE_ENV=production PORT=8080 BGDEOBF_BIN=/app/bin/bgdeobf BGDEOBF_LUAU_DIR=/app/bin/lua_bin
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libstdc++6 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/server.mjs ./server.mjs
COPY --from=build /out/bin ./bin
RUN chmod +x /app/bin/bgdeobf /app/bin/lua_bin/* \
 && test -x /app/bin/bgdeobf && test -x /app/bin/lua_bin/luau-ast \
 && /app/bin/bgdeobf --version
EXPOSE 8080
CMD ["node","server.mjs"]
