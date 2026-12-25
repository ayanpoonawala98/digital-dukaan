# Security backlog

Verified against the code on 2026-12-25 (commit fff3bfe, the live build). Each line says what the code actually does now, with the file to check. The earlier version of this list was out of date in both directions: several items marked open were already fixed, and the real gaps were not listed.

## Open

- **Separate tracking secret.** Order-tracking links are still signed with `JWT_SECRET` (`server/src/routes/public.js` `signTracking`, and the verify calls in `server/src/features/reviews/reviews.js`). Invoice links and provider settings already have their own keys (`INVOICE_LINK_SECRET`, `NOTIFY_ENC_KEY`), both with a legacy fallback; tracking should follow the same pattern. Must accept both keys when verifying or every live 30-day tracking link breaks.
- **Log out everywhere.** There is no token version or session epoch anywhere in `server/src`, so a password change cannot revoke an already-issued session. Needs a per-user counter in the token and a check on every authenticated request, plus a superadmin and owner "sign out other devices" action.
- **Staff password reset / forced change.** An owner can create staff (`server/src/routes/owner.js`) and the superadmin can reset an admin, but nothing lets an owner reset a staff member's password or force a change on first sign-in.
- **Enforce CSP.** `client/public/_headers` still sends `Content-Security-Policy-Report-Only`. Enforcing it needs the inline theme-boot script in `client/index.html` hashed (or moved to a file) and a live check for violations first; the report-only header has been the safety net.
- **CI.** `.github/workflows` holds only the VPS deploy. No lint (`no-undef` would have caught several past mistakes), no secret scan, no `npm audit`, and no permissions-route test in CI.
- **Report memory caps.** `server/src/features/platform/platform-sales.js` loads every lead and restaurant order for the selected range into memory with no cap. CSV export is capped (5000 leads) and Vyapar import is capped (2000 rows), but the platform sales report is not.

## Done (verified in code)

- Separate invoice-link and notify-encryption keys, with legacy `JWT_SECRET` fallback for rows and links written before the split (`features/billing/invoice.js`, `features/notifications/notify-secrets.js`).
- Notify net guard covers IPv4-mapped IPv6, NAT64 and 6to4, and resolves the host before connecting (`shared/net-guard.js`).
- Web Push endpoints must belong to a real push service, checked at subscribe time and again at send time (`shared/abuse-limits.js` `isAllowedPushEndpoint`, `shared/safe-push.js`).
- BYO WhatsApp webhooks verify the Meta (`x-hub-signature-256`) and Twilio (`x-twilio-signature`) signatures before accepting a message (`features/whatsapp/whatsapp-byo.js`).
- Login hardening: constant-ish timing for unknown emails and a per-email failure lockout (`routes/auth.js`).
- Coupon usage limits, per-coupon and per-store validation (`features/coupons/coupon-rules.js`).
- Commission estimate excludes cancelled orders (`features/platform/platform-sales.js`).
- Abuse limits keyed on `cf-connecting-ip` per route group, with per-store, per-phone and per-IP budgets on order-like posts (`shared/abuse-limits.js`).

## Notes

- `express-rate-limit` logs `ERR_ERL_UNKNOWN_VALIDATION` on boot: the `validate` option passes `keyGeneratorIpFallback` and `ip`, which the installed version does not know. The limiters still work; the unknown keys are ignored. Worth tidying so the warning stops hiding real ones.
