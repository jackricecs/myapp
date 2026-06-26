# Qobuz Downloader

A self-hosted Qobuz music downloader with a **NestJS backend** and a simple
**web frontend**. You point it at a specific Qobuz album / track / playlist /
artist (by URL or id) and it downloads the files in the highest quality your
subscription allows, with proper tags and embedded cover art.

> Requires your own **paid Qobuz subscription**. This tool downloads content you
> already have access to through your account — it is not a scraper and always
> requires you to specify exactly what to download. Use it only for personal use
> and in accordance with Qobuz's terms of service.

The Qobuz API approach (bundle credential extraction, request signing, quality
format ids) follows the well-known [qobuz-dl](https://github.com/vitiko98/qobuz-dl)
project.

## Features

- 🔎 **Search** the Qobuz catalogue (albums / tracks / artists / playlists)
- 🔗 **Download by URL or id** — `https://open.qobuz.com/album/…`, `album:ID`,
  `track:ID`, or a bare track id
- 🎚️ **Quality selection** with automatic fallback
  (27 = FLAC 24/192 → 7 = 24/96 → 6 = CD → 5 = MP3 320)
- 🏷️ **Tagging** — title/artist/album/track no./disc/year/genre/composer/ISRC/
  label, plus embedded cover art (FLAC via `ffmpeg`, MP3 natively)
- 📊 **Live progress** in the browser via Server-Sent Events
- 🔑 **Credentials**: reads `app_id`/`secret` from config, otherwise auto-extracts
  them from the Qobuz web player bundle

## Quick start

```bash
yarn install
cp .env.example .env      # then edit .env with your Qobuz login
yarn build
yarn start:prod           # or: yarn start:dev
```

Open <http://localhost:3000>.

### Configuration (`.env`)

| Variable                | Required | Description                                              |
| ----------------------- | -------- | -------------------------------------------------------- |
| `QOBUZ_EMAIL`           | yes\*    | Qobuz account email                                      |
| `QOBUZ_PASSWORD`        | yes\*    | Plaintext password (md5'd before sending)               |
| `QOBUZ_PASSWORD_MD5`    | –        | Use instead of `QOBUZ_PASSWORD` if you have the md5      |
| `QOBUZ_USER_AUTH_TOKEN` | –        | Use a pre-obtained token instead of email/password      |
| `QOBUZ_APP_ID`          | –        | App id (auto-extracted from the bundle if omitted)      |
| `QOBUZ_SECRET`          | –        | App secret(s), comma-separated (auto-extracted if omitted) |
| `DOWNLOAD_DIR`          | –        | Output directory (default `./downloads`)                |
| `DEFAULT_QUALITY`       | –        | `5`/`6`/`7`/`27` (default `27`)                          |
| `PORT`                  | –        | HTTP port (default `3000`)                               |

\* Provide either `QOBUZ_EMAIL` + (`QOBUZ_PASSWORD` or `QOBUZ_PASSWORD_MD5`),
or a `QOBUZ_USER_AUTH_TOKEN`.

> **FLAC tagging** requires `ffmpeg` on the `PATH`. Without it, FLAC files are
> still downloaded correctly, just without embedded tags. MP3 tagging needs no
> external tools.

## API

| Method | Path                  | Description                                  |
| ------ | --------------------- | -------------------------------------------- |
| GET    | `/api/status`         | Client readiness, default quality, ffmpeg    |
| GET    | `/api/search`         | `?query=&type=album\|track\|artist\|playlist&limit=` |
| POST   | `/api/preview`        | `{ reference }` → resolved track list        |
| POST   | `/api/downloads`      | `{ reference, quality? }` → starts a job      |
| GET    | `/api/downloads`      | List all jobs                                |
| GET    | `/api/downloads/:id`  | One job's status                             |
| GET    | `/api/events`         | SSE stream of live job updates               |

Example:

```bash
curl -X POST http://localhost:3000/api/downloads \
  -H 'Content-Type: application/json' \
  -d '{"reference":"https://open.qobuz.com/album/abc123","quality":27}'
```

## How it works

1. **Credentials** — `BundleService` downloads the Qobuz web player bundle and
   reassembles the `app_id` and candidate secrets (the "spoofbuz" technique).
   Config values take precedence when provided.
2. **Auth** — `QobuzClientService` logs in (or uses a token) to obtain a
   `user_auth_token`, then validates the working secret against a probe track.
3. **Signing** — `track/getFileUrl` requests are signed with
   `md5("trackgetFileUrlformat_id<fmt>intentstreamtrack_id<id><ts><secret>")`.
4. **Download** — `DownloadService` resolves the reference into a track list,
   streams each file to disk with progress, then tags it via `MetadataService`.

## Development

```bash
yarn start:dev   # watch mode
yarn test        # unit tests
yarn lint        # eslint --fix
```

## Project layout

```
src/
  main.ts                     bootstrap (CORS, validation, port)
  app.module.ts              wires config, static frontend, QobuzModule
  qobuz/
    qobuz.constants.ts       quality ids, endpoints, user agent
    qobuz.types.ts           shared interfaces
    bundle.service.ts        app_id + secret extraction
    qobuz-client.service.ts  auth, signing, API endpoints
    metadata.service.ts      FLAC (ffmpeg) + MP3 (node-id3) tagging
    download.service.ts      job orchestration + progress
    reference.util.ts        URL / shorthand parsing
    qobuz.controller.ts      REST + SSE endpoints
    dto/                     request validation
public/                      static web UI (index.html, app.js, styles.css)
```
