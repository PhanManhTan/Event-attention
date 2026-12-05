# Architecture — Event QR check-in

## Layout

```text
Event-attention/
├── backend/          # the app (Node.js + Express)
│   ├── server.js     # all routes, server-rendered HTML
│   ├── lib/
│   │   ├── store.js       # JSON-file store: users, events, registrations
│   │   ├── tokens.js      # rotating HMAC QR tokens (15 s window)
│   │   ├── auth.js        # scrypt passwords, signed-cookie sessions
│   │   ├── mailer.js      # nodemailer, console/outbox fallback
│   │   └── reminders.js   # 24 h reminder scanner
│   └── test/smoke.js  # 15 HTTP checks
├── frontend/
│   └── public/styles.css  # served as static assets
├── infra/
│   ├── Dockerfile
│   └── docker-compose.yml
└── docs/             # this file + the shareable post
```

## The one flow that matters

Register -> get QR -> scan -> checked in.

1. Organizer signs up (email + password) and creates an event. The event gets a join link `/e/<code>`.
2. Guest opens the join link, enters name + email. A registration row is created and a confirmation email goes out.
3. The guest's QR page `/r/<regid>` shows a QR that encodes `/checkin/<regid>?t=<token>`, where
   `token = HMAC-SHA256(secret, regId + ':' + floor(unix/15))` (8 hex chars). The page re-renders every 15 s, so a copied code dies within seconds.
4. Staff scans it with any phone camera. The server accepts the current or the previous 15 s window (a scan right at a flip still works), marks the registration checked in, and a second scan only says "Already checked in".
5. The status page polls every 5 s: counts, in/out list, charts (Chart.js).

## Parts and jobs

| Part | Job |
| --- | --- |
| `server.js` | Routes, HTML, sessions, input checks |
| `lib/tokens.js` | Rotating token: sign and verify |
| `lib/store.js` | All data, one JSON file |
| `lib/auth.js` | Password hashing, cookie signing |
| `lib/mailer.js` | Emails (SMTP or dev log) |
| `lib/reminders.js` | One reminder, 24 h before |
| `frontend/` | Static assets |
| `infra/` | Container build and run |

## Choices and why

- **Server-rendered HTML, no SPA build**: one process, no bundler, loads instantly on a phone.
- **Rotating HMAC token, not a static code**: a screenshot or copied link is useless 15 s later, while a normal scan never fails.
- **Two-window check**: kills the only race the rotation could cause (scan during a flip).
- **JSON store, not a DB server**: right size for an event; swap `lib/store.js` for SQLite when it grows.
- **Idempotent check-in**: the count is the database's truth, not the scanner's.
