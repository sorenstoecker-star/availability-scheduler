// One small query interface over Postgres (production) or PGlite (local dev and tests).
const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  id text PRIMARY KEY,
  title text NOT NULL,
  organizer_name text NOT NULL,
  tz text NOT NULL,
  days jsonb NOT NULL,
  slots jsonb NOT NULL,
  final_slot integer,
  admin_token text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS participants (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name text NOT NULL,
  tz text NOT NULL,
  token text,
  slots jsonb NOT NULL DEFAULT '[]'::jsonb,
  responded boolean NOT NULL DEFAULT false,
  position serial,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS participants_event ON participants(event_id);
ALTER TABLE events ADD COLUMN IF NOT EXISTS slot_min integer NOT NULL DEFAULT 30;
`;

export async function createDb(url = process.env.DATABASE_URL) {
  let query, close;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    query = (sql, params = []) => pool.query(sql, params);
    close = () => pool.end();
  } else {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('DATABASE_URL is not set. Add a Postgres database to the project and link DATABASE_URL to this service.');
    }
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.PGLITE_DIR; // unset = in memory
    const db = new PGlite(dir);
    query = (sql, params = []) => db.query(sql, params);
    close = () => db.close();
    await db.exec(SCHEMA);
    return { query, close };
  }
  for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await query(stmt);
  return { query, close };
}
