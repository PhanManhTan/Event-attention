# Event QR check-in

A small self-contained app for running event check-ins with rotating personal QR codes.

## Features

- **Create events** (name, date, optional location) as an organizer. Registration and check-in need no account for guests.
- **Organizer accounts**: email + password, hashed with Node's scrypt. Sessions are HMAC-signed cookies — no auth library.
- **Join link**: every event gets `/e/<code>`; guests register there with name + email and receive a personal QR page.
- **Rotating QR tokens**: the QR encodes `/checkin/<registration-id>?t=<token>` where
  `token = HMAC-SHA256(secret, regId + ':' + floor(unix/15))`, first 8 hex chars.
  The guest's page re-renders the QR every 15 s (with a countdown); the server accepts the current or the previous window, so a scan just after a flip still works.
- **Idempotent check-in**: a second valid scan shows "Already checked in" and is never double-counted.
- **Manual fallback**: check-in desk accepts the guest's 6-char manual code, or a name search.
- **Live status** per event: counts, who is in/out, and charts (registrations over time, check-ins over time, checked-in vs not — Chart.js via CDN, polling every 5 s).
- **Emails**: confirmation on registration, and a reminder 24 h before the event (event name, date, location, join link, QR page link). With SMTP env vars set, mail is really sent; otherwise every email is logged to the console and `data/outbox.log`, so local dev works with no mail server.
- **Storage**: JSON file in the data dir (no DB server). The HMAC secret is random and persisted at first start.

## Run (Node)

```
cd backend
npm install
npm start
```

Open http://localhost:3000. First stop: sign up (organizer), then create an event.

## Run (Docker Compose)

From the repo root:

```
docker compose -f infra/docker-compose.yml up --build
```

App on http://localhost:3000, data persisted in the `data` volume.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Where the JSON store + outbox log live |
| `BASE_URL` | `http://localhost:3000` | Public base URL used in emails / QR links |
| `EMAIL_HOST` | unset | SMTP host; when unset, emails go to console + `data/outbox.log` |
| `EMAIL_PORT` | `587` | SMTP port |
| `EMAIL_SECURE` | `false` | Use TLS connection |
| `EMAIL_USER` / `EMAIL_PASS` | unset | SMTP credentials |
| `EMAIL_FROM` | `EMAIL_USER` or `events@localhost` | From address |

## URLs

| URL | What |
| --- | --- |
| `/` | Home: sign up/log in, create events, list your events |
| `/e/<code>` | Event page + guest registration form (the "join link") |
| `/r/<regid>` | Guest's QR page (auto-refreshing QR + countdown + manual code) |
| `/checkin/<regid>?t=<token>` | Scanned check-in URL |
| `/e/<code>/checkin` | Organizer's manual check-in desk (code or name) |
| `/e/<code>/status` | Organizer's live status page with charts |

## Test

```
cd backend && npm test
```

Runs a smoke test that boots the server on an ephemeral port with a temp data dir and exercises: signup/login (incl. wrong password), event creation (incl. auth gate), guest registration, QR rendering, current + previous window tokens, idempotent duplicate check-in, bad-token rejection, manual check-in by code and by name, status counts and chart series, confirmation email and 24 h reminder via the dev outbox log.

## Notes / limits

- JSON-file storage is fine for hundreds of registrations per event, not a public SaaS. shortcut: swap `lib/store.js` for SQLite if it grows.
- The reminder scanner runs every minute inside the app and sends once per event, only while the event is within 24 h; it is skipped for events already started.
