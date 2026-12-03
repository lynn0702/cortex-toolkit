# Character Curio Edge API (Cloudflare Workers)

Stateless Edge API powering short share links (`POST /v1/share` / `GET /v1/share/:id`), remote schema `0.2` validation (`POST /v1/validate`), and OpenGraph preview cards (`GET /v1/preview/:id`) for Character Curio and companion tools like PaletteDesign.

## Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/v1/health` | Service status and KV readiness |
| `POST` | `/v1/validate` | Validates `.template.curio.json` or `.character.curio.json` payloads |
| `POST` | `/v1/share` | Stores a validated template/curiosity in KV (30-day TTL) and returns `{ shareId, shareUrl, previewUrl, statelessHashUrl, expiresAt }` |
| `GET` | `/v1/share/:id` | Retrieves a shared payload by short ID |
| `GET` | `/v1/preview/:id` | OpenGraph HTML wrapper (redirects browsers to `/#/share/:id`) |
| `GET` | `/v1/preview/:id.svg` | Dynamic SVG preview card (`1200×630`) |

## One-Time Cloudflare Setup

1. Create the KV namespace:
   ```bash
   cd api && npx wrangler kv namespace create CURIO_SHARE_KV
   ```
2. Paste the returned namespace `id` into `api/wrangler.toml`.
3. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to GitHub repository secrets.
4. Push to `main` (or trigger `.github/workflows/deploy-api-cloudflare.yml` manually).

## Local Testing

```bash
npx vitest run -c api/vitest.config.js
npx tsc -p api/tsconfig.json --noEmit
```
