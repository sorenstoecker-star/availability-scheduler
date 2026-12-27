# Availability scheduler

Find a time that works for a group. An organizer creates an event in three steps and shares one link.
Anyone with the link adds their times, with no sign-up, and the grid shows when the most people are free.

- Several time ranges per day (for example 12:00 to 1:30 and 6:00 to 7:30)
- The organizer chooses how long each time is: 15, 30, 45, 60, 90 or 120 minutes
- Every person sees times in their own time zone; the organizer can set anyone's zone
- The organizer picks the final time; everyone sees it

## Run it on your computer

Needs Node 20 or newer.

```bash
npm install
npm run build
npm start
```

Then open http://localhost:3000. With no `DATABASE_URL` set, data is kept in memory and is lost when the server stops.
Use `npm run dev` while changing the code.

## Put it on Railway

The app is one web service plus a Postgres database.

**From GitHub (redeploys on every push)**

1. In Railway choose **New Project**, then **Deploy from GitHub repo**, and pick this repository.
2. In the project choose **Create**, then **Database**, then **Add PostgreSQL**.
3. Open the web service, go to **Variables**, add `DATABASE_URL` with the value `${{Postgres.DATABASE_URL}}`, and add `NODE_ENV` with the value `production`.
4. Under **Settings**, **Networking**, choose **Generate Domain**. That address is your public link.

**Without Git (from this folder)**

```bash
npm install -g @railway/cli
```

```bash
railway login
```

```bash
railway init
```

```bash
railway up
```

Then add PostgreSQL, the two variables, and the domain as in steps 2 to 4 above.

The tables are created the first time the server starts. `railway.json` tells Railway how to build, start, and health-check the app.

## Checks

```bash
npm test
```

```bash
npm run e2e
```

```bash
npm run screens
```

`npm test` covers the server and the time zone logic. `npm run e2e` runs the whole flow in a real browser: create an event, open the link on a phone in another time zone, save, finalize.
`npm run screens` writes a screenshot of every screen at 375, 768 and 1440 px wide to `shots/`. The last two need Playwright with Chromium installed.

## Where things are

- `server/` the API and database (`app.js` has every route)
- `src/` the front end; `src/styles/tokens.css` holds every colour, spacing, corner and shadow value
- `src/tz.ts`, `src/model.ts` time zone and grid logic
- `test/`, `e2e/` the checks above
