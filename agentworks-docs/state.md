# State

## Item
Event QR check-in app — branch `feature/qr-checkin`, base c4b0933.

## Status
DELIVERED. Full app implemented, smoke-tested (15/15 checks, exit 0), committed.

## Addon Configuration
- security-essentials: enabled (applied: scrypt hashing, HMAC-signed cookies, timing-safe compares, escaping, input validation)
- property-testing: disabled (lean build; covered by HTTP-level smoke test instead)

## Phases (lean run, per user's "do not let the workflow slow you" instruction)
- Workspace scan: greenfield, empty repo.
- Requirements: taken from the user's seed + 3 steering updates (Docker+auth, /usage, emails+reminder+charts+location).
- Delivery plan: single unit — one Express app, JSON store.
- Implementation: server.js, lib/{store,tokens,auth,mailer,reminders}.js, test/smoke.js, Dockerfile, docker-compose.yml, README.
- Build & verify: `node test/smoke.js` — all checks pass.

## Features
1. Create event (name, date, location) → join link /e/<code>
2. Guest register (name+email) → personal rotating QR page /r/<id>
3. Rotating HMAC token (15s window, prev window accepted), idempotent check-in, manual fallback (code / name search)
4. Live status page (5s polling) + Chart.js charts
5. Organizer accounts (scrypt + signed cookie)
6. Docker Compose (port 3000, data volume)
7. Confirmation email + 24h reminder (nodemailer; console/outbox.log fallback)
