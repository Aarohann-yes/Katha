# KATHA — Hindi stories that stay with you

KATHA is a monochrome, Netflix-inspired Hindi short-video platform. The public library starts completely empty: there are no demo videos or sample story cards. Stories appear only when one of the configured admins uploads and publishes them.

## What is included

- Responsive public website with a black-and-white editorial design.
- Hindi-first categories, category filters, search and an in-page video player.
- Empty-state design until the first story is published.
- Private admin studio at `/admin`.
- Up to **three separate admin accounts**, each with a unique email and password.
- Upload MP4, WebM or MOV stories with optional JPG, PNG or WebP posters.
- Draft/publish, feature, edit, unpublish and delete controls.
- Custom category management and a publishing dashboard.
- SQLite database, SQLite-backed sessions, CSRF protection, rate-limited login, secure production cookies and upload validation.
- Render Blueprint (`render.yaml`) with a persistent disk for the database and media uploads.

## Where is `render.yaml`?

It is in the **project root**, at the same level as `package.json`, `server.js`, and `README.md`.

```text
katha-stream-v2/
├── render.yaml       <-- THIS FILE
├── package.json
├── server.js
├── README.md
├── .env.example
├── public/
└── src/
```

Do not look inside `public/` or `src/`. Render expects this file at the root of the connected Git repository by default.

## Run locally

Requirements: Node.js 20 or newer.

1. In this folder, run `npm install`.
2. Copy `.env.example` to `.env`.
3. Set `SESSION_SECRET` to a long random value. Set the three admin email/password pairs as described below. Use unique passwords of at least 16 characters.
4. Run `npm start`.
5. Open `http://localhost:3000` for the site or `http://localhost:3000/admin` for the admin studio.

Local database and uploaded files are written to `./data/`. This folder is excluded from Git.

## Three admin accounts

The app supports a maximum of three independent admin logins. Configure these environment variables in the Render Dashboard under the service's **Environment** tab:

| Account | Email variable | Password variable |
|---|---|---|
| Admin 1 | `ADMIN_1_EMAIL` | `ADMIN_1_PASSWORD` |
| Admin 2 | `ADMIN_2_EMAIL` | `ADMIN_2_PASSWORD` |
| Admin 3 | `ADMIN_3_EMAIL` | `ADMIN_3_PASSWORD` |

Admin 1 is required. Admin 2 and Admin 3 are optional; leave both fields in a pair empty to leave that seat unused. Each configured account must have a unique email and a password at least 16 characters long. All three admins have the same publishing permissions. There is no public sign-up or admin invitation endpoint.

For compatibility with an older single-admin deployment, `ADMIN_EMAIL` and `ADMIN_PASSWORD` are still accepted as Admin 1 when `ADMIN_1_EMAIL` and `ADMIN_1_PASSWORD` are not set. Prefer the numbered variables for new deployments.

Never place real passwords or session secrets in Git, source files, screenshots or messages. Set them directly in Render's private Environment settings.

## Deploy and keep it online on Render

The root-level `render.yaml` defines a Node web service with:

- Singapore region.
- An always-on paid `0.5c-512mb` web-service plan (not Render's free, sleeping service).
- Automatic deploys when new commits reach the connected branch.
- `/healthz` health checks.
- A generated `SESSION_SECRET`.
- A 10 GB persistent disk mounted at `/var/data` for SQLite and uploaded videos.
- Three separate admin login slots.

### Deploy steps

1. Create a GitHub repository, for example `katha-stream`.
2. Upload **the contents of this project folder** to the repository root. The repository root must show `render.yaml`, `package.json`, `server.js`, `public/`, and `src/` together. Or use Git from a terminal in this folder:

   ```bash
   git init -b main
   git add .
   git commit -m "Build KATHA Hindi story platform"
   git remote add origin https://github.com/YOUR_USERNAME/katha-stream.git
   git push -u origin main
   ```

   Replace `YOUR_USERNAME` with your GitHub username. `.gitignore` excludes `.env`, the local database and uploaded videos.
3. Open [Render Dashboard](https://dashboard.render.com/), choose **New → Blueprint**, and connect the repository.
4. Render reads `render.yaml`. During setup, provide the Admin 1 email/password and optionally Admin 2 and Admin 3 credentials. If the form requires values for all six variables, create unique credentials for the additional seats; otherwise leave an unused pair empty.
5. Apply the Blueprint and wait for the first deploy to finish.
6. Open the Render service's `onrender.com` URL. The public website is `/`; the admin studio is `/admin`.

The paid plan and persistent disk are intentional. Render's free services use an ephemeral filesystem, which would lose uploaded files/database changes on restart or deploy. Persistent disks require a paid service and are attached to one instance; this starter project is designed to run as a single instance. The service can be publicly visited continuously on the paid plan, but redeploys/restarts may cause a short interruption because services with persistent disks do not use zero-downtime deploys.

The 10 GB disk is the media capacity, not an unlimited video CDN. Keep video files compressed and monitor disk usage. For a large audience or large video library, migrate media to object storage and the database to managed Postgres before scaling to multiple instances.

## Project structure

```text
katha-stream-v2/
├── render.yaml
├── package.json
├── server.js
├── .env.example
├── public/
│   ├── index.html
│   ├── admin.html
│   ├── assets/favicon.svg
│   ├── css/styles.css
│   ├── css/admin.css
│   ├── js/app.js
│   └── js/admin.js
└── src/
    ├── database.js
    └── session-store.js
```

## Validate before deploying

```bash
npm run check
```

The check command syntax-checks the server, database/session modules and both browser JavaScript files.

## Configuration reference

| Variable | Purpose |
|---|---|
| `PORT` | Port provided by Render or local development |
| `NODE_ENV` | Set to `production` on Render |
| `SESSION_SECRET` | Secret used to sign admin sessions; generated by Render |
| `DATA_DIR` | Persistent data directory (`/var/data` on Render) |
| `DATABASE_PATH` | SQLite database file |
| `UPLOAD_DIR` | Story video and poster storage |
| `MAX_VIDEO_MB` | Maximum upload size per file (default 512 MB) |
| `ADMIN_1_EMAIL` / `ADMIN_1_PASSWORD` | Required first admin credentials |
| `ADMIN_2_EMAIL` / `ADMIN_2_PASSWORD` | Optional second admin credentials |
| `ADMIN_3_EMAIL` / `ADMIN_3_PASSWORD` | Optional third admin credentials |

## Status

This is a deployment-ready source project, **not a website that has already been published**. A live `onrender.com` URL is created only after the project is pushed to a Git repository and the Render Blueprint is applied in your own accounts.


## Fixing Render error: Cannot find module './src/database'

This usually means the files in the connected GitHub branch do not match the expected project layout, or the Render service is running from the wrong directory. The project ZIP includes both required modules.

The GitHub repository root must contain these items together:

```text
render.yaml
package.json
server.js
public/
src/
  database.js
  session-store.js
```

In Render, open **Settings → Build & Deploy** and use:

- **Root Directory:** leave blank (repository root). Do not set it to `src`.
- **Build Command:** `npm install`
- **Start Command:** `npm start`

Save the changes, then use **Manual Deploy → Clear build cache & deploy**. The server can also resolve its project root if it is accidentally launched from a nested `src/` directory, but the GitHub layout above remains the correct setup.

If the error persists, open the GitHub repository and confirm that `src/database.js` and `src/session-store.js` are committed on the same branch Render deploys. Do not upload only `server.js` or only the `public/` folder.
