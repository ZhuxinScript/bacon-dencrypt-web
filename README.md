# Bacon Deobfuscator Web

Web UI for the **original Rust Bacon Guard / FORGE deobfuscation engine**. The Discord bot has been removed from the project.

## Architecture

- `frontend/`: Vite + React single-page app. Deploy this directory to Vercel.
- `backend/`: Node HTTP API wrapper around the original native `bgdeobf` CLI.
- `bacon-deobfuscation-main/`: original Rust engine, with Discord bot targets/dependency removed.
- Backend Docker image builds the native Rust engine and Luau CLI tools for Linux. The uploaded Windows `.exe` tools are not reused on Linux.

The engine implementation in `src/engine.rs`, decompiler, verifier, cleanup and worker isolation remain the original project code.

## Deploy backend

Deploy the repository root as a Docker application on a container host (for example Railway, Render, Fly.io, or a VPS with Docker). The Docker build fetches upstream Luau source at build time, compiles `luau`, `luau-compile`, and `luau-ast`, and compiles the Rust CLI.

```bash
docker build -f backend/Dockerfile -t bacon-deobfuscator .
docker run --rm -p 8080:8080 -e ALLOWED_ORIGINS=http://localhost:5173 bacon-deobfuscator
```

Health check: `GET /health` (menampilkan `engineReady` dan lokasi binary `bgdeobf` + tool Luau).

### Troubleshooting: `spawn /app/bin/bgdeobf ENOENT`

Artinya binary Rust `bgdeobf` tidak ada di image yang jalan. Penyebab umum:

1. Platform (Railway/Render/dll) membangun backend sebagai app Node biasa, bukan dari Dockerfile, jadi Rust engine tidak pernah di-build. Sekarang ada `Dockerfile` di root repo supaya otomatis terdeteksi. Set **Root Directory = root repo** (jangan `backend/`) dan builder = **Dockerfile**.
2. Build Luau di Dockerfile lama gagal karena `-exec cp {} ... \\;` (dua backslash). Sudah diperbaiki.

Cek hasilnya lewat `GET /health`: `engineReady` harus `true`. Kalau `false`, error API sekarang menyebut lokasi yang dicek (`code: engine_missing`).

API:
- `POST /api/deobfuscate` JSON `{ "source": "...", "filename": "sample.lua", "options": { "annotate": false, "verify": true } }`
- `POST /api/detect` JSON `{ "source": "...", "filename": "sample.lua" }`

Maximum source size is 3 MiB. API has a basic in-memory rate limit (8 jobs/minute/IP); production deployments should also set host-level request limits and authentication if the endpoint will be public.

Set `ALLOWED_ORIGINS` to a comma-separated list of exact frontend origins. Do not leave `*` on a public deployment.

## Deploy frontend to Vercel

1. Push this repository to GitHub.
2. Import the repository in Vercel.
3. Set **Root Directory** to `frontend`.
4. Set environment variable `VITE_API_URL` to the deployed backend origin, e.g. `https://your-api.example.com`.
5. Deploy.

Local frontend:

```bash
cd frontend
npm install
cp .env.example .env
# Set VITE_API_URL if the backend is not on localhost:8080.
npm run dev
```

## Notes / verification

- This repository was assembled from the supplied ZIP. The engine source was retained; Discord bot source/targets and Serenity dependency were removed.
- The Linux build is intentionally performed inside Docker. This workspace did not have Rust/Cargo, CMake toolchain, or native Linux Luau binaries, so Docker build and runtime execution have **not been verified here**.
- Luau upstream is fetched at Docker build time from its default branch. Pin a reviewed Luau commit before a reproducible production release.
- The web UI exposes the regular deobfuscation path, static detection, annotation, and verification toggle. Trace/sandbox simulation and the Discord interface are not exposed in this web UI.
- The original engine uses isolated worker processes and its existing resource limits. No user-supplied script execution mode is enabled by this web interface.
