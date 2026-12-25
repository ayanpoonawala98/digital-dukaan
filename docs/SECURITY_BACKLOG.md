# Security backlog

Verified against the code on 2026-12-25 (commit fff3bfe, the live build). Each line says what the code actually does now, with the file to check. The earlier version of this list was out of date in both directions: several items marked open were already fixed, and the real gaps were not listed.

## Open

- **Staff password reset / forced change.** An owner can create staff (`server/src/routes/owner.js`) and the superadmin can reset an admin, but nothing lets an owner reset a staff member's password or force a change on first sign-in.
- **Enforce CSP.** `client/public/_headers` still sends `Content-Security-Policy-Report-Only`. Enforcing it needs the inline theme-boot script in `client/index.html` hashed (or moved to a file) and a live check for violations first; the report-only header has been the safety net.
- **CI.** `.github/workflows` holds only the VPS deploy. No lint (`no-undef` would have caught several past mistakes), no secret scan, no `npm audit`, and no permissions-route test in CI.

## Done (verified in code)

- Log out everywhere, fixed on this branch and not yet deployed: every token carries the user's `sessionEpoch`, the auth middleware refuses a token whose epoch is behind, `POST /api/auth/sign-out-others` bumps the epoch and reissues a token for the device that asked, and a password change bumps it too (`shared/session-epoch.js`, `shared/middleware/auth.js`, `routes/auth.js`, `features/dashboard/ChangePassword.jsx`). It fails closed: an unreadable or non-numeric epoch, or a missing user row, refuses the request instead of letting it through.
- Separate tracking secret, fixed on this branch and not yet deployed: `TRACKING_SECRET` signs new links and verification accepts it and `JWT_SECRET`, so links already sent keep working (`shared/tracking-secret.js`, used by `routes/public.js` and `features/reviews/reviews.js`). Dropping the `JWT_SECRET` fallback is a later change, once the old links age out. Before `TRACKING_SECRET` is set on the server, one real pre-existing tracking link has to be opened and confirmed working; the module header spells that out.
- Separate invoice-link and notify-encryption keys, with legacy `JWT_SECRET` fallback for rows and links written before the split (`features/billing/invoice.js`, `features/notifications/notify-secrets.js`).
- Notify net guard covers IPv4-mapped IPv6, NAT64 and 6to4, and resolves the host before connecting (`shared/net-guard.js`).
- Web Push endpoints must belong to a real push service, checked at subscribe time and again at send time (`shared/abuse-limits.js` `isAllowedPushEndpoint`, `shared/safe-push.js`).
- BYO WhatsApp webhooks verify the Meta (`x-hub-signature-256`) and Twilio (`x-twilio-signature`) signatures before accepting a message (`features/whatsapp/whatsapp-byo.js`).
- Login hardening: constant-ish timing for unknown emails and a per-email failure lockout (`routes/auth.js`).
- Coupon usage limits, per-coupon and per-store validation (`features/coupons/coupon-rules.js`).
- Commission estimate excludes cancelled orders (`features/platform/platform-sales.js`).
- Report and export bounds: the platform sales report counts the matching rows first and refuses above 100,000 with a message to narrow the period or pick a store (`features/platform/platform-sales.js`), CSV export caps at 5000 leads, and Vyapar import caps at 2000 rows.
- Abuse limits keyed on `cf-connecting-ip` per route group, with per-store, per-phone and per-IP budgets on order-like posts (`shared/abuse-limits.js`).

## Notes

- `express-rate-limit` logs `ERR_ERL_UNKNOWN_VALIDATION` on boot: the `validate` option passes `keyGeneratorIpFallback` and `ip`, which the installed version does not know. The limiters still work; the unknown keys are ignored. Worth tidying so the warning stops hiding real ones.
