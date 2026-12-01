# Sinhala TV Subtitles

A Node.js website for browsing and downloading SRT subtitle files for multiple TV series. Subtitle details and file contents are stored in MongoDB. Downloads are public; uploading and replacing subtitles requires the single administrator account configured on the server.

## Run locally

1. Install Node.js 18 or newer and have a MongoDB database available (MongoDB Atlas or a local MongoDB server).
2. From this directory, install dependencies:

   ```bash
   npm install
   ```

3. Copy `.env.example` to `.env` and set `MONGODB_URI`, `MONGODB_DB`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `SESSION_SECRET`. Use a unique admin password of at least 12 characters and a random session secret of at least 32 characters. Keep `.env` private.
4. Start the website:

   ```bash
   npm start
   ```

5. Open `http://localhost:3000`. To upload, open the Admin link and sign in with the configured admin credentials.

On its first start, the server adds the six existing Untamed Season 1 episode entries to MongoDB if they are not already present. A MongoDB settings marker records that this initial seed has run, so admin deletions persist across restarts. The entries remain unavailable until a subtitle file is uploaded.

## Upload a subtitle

On the admin page, enter the series name, season, episode, optional episode title, language, and an `.srt` file. New series are created automatically when their first subtitle is uploaded. Files are limited to 2 MB. Uploading the same series, season, episode, and language again replaces that subtitle.

After signing in, use the existing subtitles list to update episode details or delete an entry and its stored subtitle file. Deletions cannot be undone.

Visitors can browse and download available files from the home page without an account. No public sign-up or registration endpoint is provided.

## Data and security

- Subtitle metadata and file bytes are stored together in MongoDB's `subtitles` collection. An SRT file is limited to 2 MB, keeping each document below MongoDB's 16 MB document limit.
- Admin credentials are supplied through server environment variables; never put them in browser code or commit `.env`.
- Admin sessions are stored in MongoDB, expire after eight hours, and use HTTP-only, same-site cookies. HTTPS is required in production for secure cookies.
- Login attempts are rate-limited. Uploads require an authenticated admin session, same-origin request, and an `.srt` file.
- Use a Node.js-capable host for deployment. Static-only hosting such as Cloudflare Pages cannot run this application's API or MongoDB connection. Configure the environment variables on the host and serve the site over HTTPS.

## Tests

```bash
npm test
```
