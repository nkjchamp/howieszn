// Dedicated pilot database only. No schema migrations, fallback file or shared NFL data.
const rooms = 'public.howie_push_rooms_v1';
const seats = 'public.howie_push_seats_v1';
const marker = 'Howie SZN isolated Push pilot v1';
const maxRooms = 64;

async function transaction(pool, run) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

export async function initialize(client) {
  // Serialize first boot. Reject other databases before issuing any DDL.
  await client.query('SELECT pg_advisory_xact_lock(71017, 1)');
  const { rows: [db] } = await client.query('SELECT current_database() AS name');
  const { rows } = await client.query(`
    SELECT n.nspname || '.' || c.relname AS name, obj_description(c.oid, 'pg_class') AS marker
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r','p','f','m','v','S') AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass
                      AND d.objid = c.oid AND d.deptype = 'e')`);
  if (/^(postgres|template[01]|howieszn_preview(?:_.*)?)$/i.test(db.name)
    || (rows.length && (rows.length !== 2 || ![rooms, seats].every(name =>
      rows.some(row => row.name === name && row.marker === marker))))) {
    throw Error('Use an empty, dedicated Push database or this pilot’s existing database.');
  }
  if (rows.length) return;
  await client.query(`
    CREATE TABLE ${rooms} (
      room text PRIMARY KEY, revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
      game jsonb NOT NULL, probe boolean NOT NULL DEFAULT false
    );
    CREATE TABLE ${seats} (
      token_hash text PRIMARY KEY, room text NOT NULL REFERENCES ${rooms}(room) ON DELETE CASCADE,
      seat smallint NOT NULL CHECK (seat BETWEEN 0 AND 31), UNIQUE (room, seat)
    );
    COMMENT ON TABLE ${rooms} IS '${marker}';
    COMMENT ON TABLE ${seats} IS '${marker}'`);
}

async function issue(client, room, { hash, seat }) {
  await client.query(`INSERT INTO ${seats} (token_hash, room, seat) VALUES ($1, $2, $3)`, [hash, room, seat]);
}

export async function openStore(url) {
  if (!url) throw Error('Push requires a dedicated DATABASE_URL.');
  const { Pool } = await import('pg');
  const pool = new Pool({
    connectionString: url, max: 5, connectionTimeoutMillis: 3000, idleTimeoutMillis: 10000,
    statement_timeout: 4000, idle_in_transaction_session_timeout: 5000,
  });
  pool.on('error', () => console.error('Push lost an idle database connection.'));
  try {
    await transaction(pool, initialize);
  } catch (error) {
    await pool.end();
    throw error;
  }

  return {
    close: () => pool.end(),
    async ping() {
      await pool.query(`SELECT revision, seat FROM ${rooms} JOIN ${seats} USING (room) LIMIT 0`);
    },
    async create(room, hash, game, probe = false) {
      return transaction(pool, async client => {
        if (!probe) {
          await client.query('SELECT pg_advisory_xact_lock(71017, 2)');
          const { rows } = await client.query(`SELECT count(*) AS n FROM ${rooms} WHERE NOT probe`);
          if (Number(rows[0].n) >= maxRooms) return false;
        }
        await client.query(`INSERT INTO ${rooms} (room, game, probe) VALUES ($1, $2, $3)`, [room, game, probe]);
        await issue(client, room, { hash, seat: 0 });
        return true;
      });
    },
    async invitation(room) {
      const result = await pool.query(`SELECT game, revision FROM ${rooms} WHERE room = $1`, [room]);
      return result.rows[0];
    },
    async waiverRooms(now, probe = false) {
      // Filter on the existing JSON snapshot. Never fetch a seat credential
      // or hold a transaction open while the NFL schedule is being checked.
      const result = await pool.query(`SELECT room, game, revision FROM ${rooms}
        WHERE probe = $2 AND game->>'phase' = 'week' AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(game->'waiverState'->'claims') AS claim
          WHERE (claim->>'at')::bigint <= $1 AND (claim->>'week')::int <= (game->>'week')::int
        )`, [now, probe]);
      return result.rows;
    },
    async commissionerSeats() {
      const result = await pool.query(`SELECT room, token_hash AS hash FROM ${seats} WHERE seat = 0`);
      return result.rows;
    },
    async seat(hash) {
      const result = await pool.query(`SELECT room, seat, game, revision FROM ${rooms}
        JOIN ${seats} USING (room) WHERE token_hash = $1`, [hash]);
      return result.rows[0];
    },
    // One row lock per room. A concurrent writer must still match the revision
    // after the first writer commits. No network feed work holds a database client.
    async save(room, revision, game, claim) {
      return transaction(pool, async client => {
        const result = await client.query(`UPDATE ${rooms} SET game = $3, revision = revision + 1
          WHERE room = $1 AND revision = $2`, [room, revision, game]);
        if (result.rowCount !== 1) return false;
        if (claim) await issue(client, room, claim);
        return true;
      });
    },
    async discardProbe(room) {
      const result = await pool.query(`DELETE FROM ${rooms} WHERE room = $1 AND probe`, [room]);
      if (result.rowCount !== 1) throw Error('Push startup probe cleanup failed.');
    },
  };
}
