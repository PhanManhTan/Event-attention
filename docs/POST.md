# Short post — Event QR check-in

Built a small event check-in app in about an hour: guests register with name + email, get a personal QR that rotates every 15 seconds, and staff scan it at the door — one tap, no app install, no double counts.

The interesting bit is the token: each QR encodes an HMAC of the registration ID and the current 15-second window, so a screenshot or copied link is dead seconds later. The server also accepts the previous window, so a scan right at a flip never fails. Check-in is idempotent: the count comes from the data, not the scanner.

Stack: Node.js + Express, server-rendered HTML, JSON store, Chart.js for the live status page, Docker Compose to run it. Clean split: `backend/` (app), `frontend/` (assets), `infra/` (containers), `docs/` (architecture).

Full architecture write-up in `docs/ARCHITECTURE.md`.
