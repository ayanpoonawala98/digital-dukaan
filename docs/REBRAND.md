# Rename: digital-dukaan to Digital Shop

State on 2026-12-25. The user-facing product has been Digital Shop on digitalshop.website since 2026-10-03. This file records what is left in the code and, more importantly, what must never be renamed.

## Renamed in this pass

- Every default that pointed at the suspended `digitaldukaan.space` or `api.digitaldukaan.space` now points at `digitalshop.website` / `api.digitalshop.website`: `client/middleware.js` and `client/api/og.js` (dead Vercel-era edge code, kept in step so a revived deploy cannot point at the old domain), the store-subdomain helpers in `client/src/features/storefront/store-domain.js` and `server/src/shared/utils/store-domain.js`, the owner notification-link host check in `server/src/routes/owner.js` (it used to trust any `*.digitaldukaan.space` link, a domain we no longer control), the BYO WhatsApp webhook origin allow-list (`server/src/features/whatsapp/whatsapp-byo.js`, which still listed the dead Render host), and the VAPID fallback mailbox (`admin@digitaldukaan.app`).
- Demo media renamed to `digital-shop-tour.mp4`, `digital-shop-tour-poster.jpg`, `digital-shop-admin-tour.mp4`, `digital-shop-admin-poster.jpg`, with `Landing.jsx` updated.
- `README.md` now describes the real stack (Netlify + VPS Docker + GitHub Actions deploy) instead of the old Vercel/digitaldukaan.space one.

## Must not be renamed

- **JWT issuer `digital-dukaan`** in every tracking-link token (`routes/public.js`, `features/reviews/reviews.js`, `features/whatsapp/whatsapp-merchants.js`). Renaming it invalidates every live order-tracking link already sent to a customer.
- **ImageKit root `/digital-dukaan`** (`IMAGEKIT_UPLOAD_ROOT` default in `features/stores/shop-logo.js` and `routes/owner.js`). Renaming it orphans every uploaded image, because the stored URLs keep the old path.
- **Legacy host detection** for `*.digitaldukaan.space` in `client/src/features/storefront/custom-host.js` and `server/src/features/domains/domain-name.js`. These exist to recognise old links and to refuse to treat them as custom domains; removing them makes the app accept links on a domain we do not own.

## Still to rename (needs access this agent does not have)

- Repository name `ayanpoonawala98/digital-dukaan` (GitHub settings; also breaks any clone URL in docs).
- VPS deploy path `/opt/services/digital-dukaan`, Compose project `digital-dukaan`, containers `digital-dukaan-api` / `digital-dukaan-db`, image `digital-dukaan-api` (`deploy/docker-compose.yml`, `deploy/backup-db.sh`, `.github/workflows/deploy-server.yml`). Renaming means recreating containers on the server, which is a deploy-window change, not a code edit.
- npm workspace package names `digital-dukaan-server` / `digital-dukaan-client` (safe, but the lockfile must be regenerated in the same commit).
