# Bacon Deobfuscator Web

Web UI for the **original Rust Bacon Guard / FORGE deobfuscation engine**. The Discord bot has been removed from the project.

## Architecture

- `frontend/`: Vite + React single-page app. Deploy this directory to Vercel.
- `backend/`: Node HTTP API wrapper around the original native `bgdeobf` CLI.
- `bacon-deobfuscation-main/`: original Rust engine, with Discord bot targets/dependency removed.
- Backend Docker image builds the native Rust engine and Luau CLI tools for Linux. The uploaded Windows `.exe` tools are not reused on Linux.

The engine implementation in `src/engine.rs`, decompiler, verifier, cleanup and worker isolation remain the original project code.

## Important: frontend and backend are different deployments

**Do not deploy `backend/` as a normal Vercel project.** `backend/server.mjs` is a long-running Node HTTP server started with `node server.mjs`; it is not a Vercel Function. Deploying it as a second Vercel project can return HTTP 404 because Vercel does not automatically expose this server's routes.

Use Vercel only for `frontend/`. Run the Rust/Luau backend as the Docker service below (Railway/Render/Fly.io/VPS). Its public origin must answer `GET /health` with JSON and implement `POST /api/deobfuscate` and `POST /api/detect`.

## Deploy backend

Deploy the repository root as a Docker application on a container host (for example Railway, Render, Fly.io, or a VPS with Docker). The Docker build fetches upstream Luau source at build time, compiles `luau`, `luau-compile`, and `luau-ast`, and compiles the Rust CLI.

```bash
docker build -f backend/Dockerfile -t bacon-deobfuscator .
docker run --rm -p 8080:8080 -e ALLOWED_ORIGINS=http://localhost:5173 bacon-deobfuscator
```

Health check: `GET /health`

API:
- `POST /api/deobfuscate` JSON `{ "source": "...", "filename": "sample.lua", "options": { "annotate": false, "verify": true } }`
- `POST /api/detect` JSON `{ "source": "...", "filename": "sample.lua" }`

Maximum source size is 3 MiB. API has a basic in-memory rate limit (8 jobs/minute/IP); production deployments should also set host-level request limits and authentication if the endpoint will be public.

Set `ALLOWED_ORIGINS` to a comma-separated list of exact frontend origins. Do not leave `*` on a public deployment.

## Deploy frontend to Vercel

1. Push this repository to GitHub.
2. Import the repository in Vercel.
3. Set **Root Directory** to `frontend`.
4. Set environment variable `VITE_API_URL` to the deployed backend **origin only**, e.g. `https://bacon-api-production.up.railway.app` (no `/api/deobfuscate`, no trailing path).
5. On the backend host, set `ALLOWED_ORIGINS` to the exact frontend domain, e.g. `https://bacon-decrypt-web.vercel.app`.
6. Deploy/redeploy the frontend after changing `VITE_API_URL`; Vite embeds this value at build time.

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

## Fixing `Backend (404)`

1. Open `https://YOUR-BACKEND-HOST/health` in a browser. Expected JSON: `{"ok":true,"service":"bacon-deobfuscator-api"}`.
2. If that URL itself returns a Vercel 404, the backend was deployed to Vercel incorrectly. Deploy the repository as a Docker service instead, using `backend/Dockerfile`.
3. In the Vercel **frontend** project settings, set `VITE_API_URL` to the backend origin, then redeploy. Do not put the frontend Vercel URL here.
4. Set backend `ALLOWED_ORIGINS` to the exact frontend Vercel origin, then restart/redeploy the backend.
5. Test `POST https://YOUR-BACKEND-HOST/api/deobfuscate` from the website. A 404 means the request reached a host that does not serve this API path; a CORS error means `ALLOWED_ORIGINS` is wrong; a 5xx means the API route exists but backend/engine processing failed.

Example backend deployment command:

```bash
docker build -f backend/Dockerfile -t bacon-deobfuscator .
docker run --rm -p 8080:8080 -e PORT=8080 -e ALLOWED_ORIGINS=https://YOUR-FRONTEND.vercel.app bacon-deobfuscator
```

Then set frontend `VITE_API_URL=https://YOUR-BACKEND-HOST` in Vercel and redeploy.
