# Hosting Krikbuzz Live

This project uses Vercel for the Next.js frontend, Render for the Express and WebSocket backend, MongoDB Atlas for MongoDB, and Upstash for Redis.

## 1. Push the project to GitHub

Commit and push the project to a GitHub repository. Do not commit `.env`, `.env.local`, database passwords, API keys, or provider tokens.

## 2. Create MongoDB Atlas

1. Create an Atlas project and cluster.
2. Create a database user with a strong password.
3. Add the database `krikbuzz_live` to the connection string, for example `mongodb+srv://USER:PASSWORD@CLUSTER/krikbuzz_live?retryWrites=true&w=majority`.
4. In Atlas Network Access, allow the Render service's outbound IP ranges. Find them in Render under the service's **Connect → Outbound** menu. Avoid `0.0.0.0/0` where possible.

## 3. Create Upstash Redis

Create a Redis database and copy its TLS connection URL. Set `REDIS_URL` to the `rediss://...` URL in Render. The backend's `ioredis` client accepts Redis connection URLs.

## 4. Deploy the backend on Render

1. In Render, create a **Blueprint** from the GitHub repository and select the repository's `render.yaml`.
2. Enter the requested values:
   - `MONGODB_URI`: Atlas connection string.
   - `REDIS_URL`: Upstash TLS connection URL.
   - `ADMIN_EMAIL`: email for the initial admin account.
   - `ADMIN_PASSWORD`: a unique password of at least 12 characters.
   - `CORS_ORIGIN` starts as `*` from the Blueprint so initial deployment can complete. After step 5, change it to the exact Vercel production origin (for example `https://your-project.vercel.app`).
3. Render generates `JWT_SECRET` automatically. Keep one backend instance while the demo simulator is enabled.
4. Wait for the deploy and check `https://YOUR-RENDER-SERVICE.onrender.com/api/health`. It should return `{"status":"ok","db":"connected"}`.

The Blueprint uses `server` as the service root, `npm ci` to install dependencies, and `npm start` to launch the API and WebSocket server.

## 5. Deploy the frontend on Vercel

1. Import the same GitHub repository into Vercel.
2. Set **Root Directory** to `web` and use the detected Next.js settings.
3. Add these environment variables for Production:
   - `NEXT_PUBLIC_API_URL=https://YOUR-RENDER-SERVICE.onrender.com`
   - `NEXT_PUBLIC_WS_URL=wss://YOUR-RENDER-SERVICE.onrender.com/ws`
4. Deploy the project and copy its production URL.
5. Set Render's `CORS_ORIGIN` to that exact Vercel origin and redeploy the backend. Redeploy the frontend after changing its environment variables because `NEXT_PUBLIC_*` values are embedded during the build.

## 6. Verify the hosted app

1. Open the Vercel URL and confirm the match feed updates.
2. Check the Render health URL and confirm MongoDB reports `connected`.
3. Sign in with the `ADMIN_EMAIL` and `ADMIN_PASSWORD` set in Render.
4. Check browser developer tools for failed API or WebSocket requests. The WebSocket URL must use `wss://` on the hosted HTTPS site.

The app falls back to factual local commentary and answers when Groq is not configured. To enable AI features, add `GROQ_API_KEY` and the feature-specific model IDs (`LLM_COMMENTARY_MODEL`, `LLM_SUMMARY_MODEL`, and `LLM_ASK_MODEL`) to the Render service's environment, then redeploy.

## Domains

Vercel can attach the public website domain. If you add a custom domain, update Render's `CORS_ORIGIN` to the exact `https://` origin and redeploy the backend.
