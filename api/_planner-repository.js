import { connect } from "@tursodatabase/serverless";

export function createPlannerRepository(environment = process.env, connectImpl = connect) {
  return createRepository("planner_state", environment, connectImpl);
}

export function createWeeklyRepository(environment = process.env, connectImpl = connect) {
  return createRepository("weekly_planner_state", environment, connectImpl);
}

function createRepository(table, environment, connectImpl) {
  const createPlannerTableSql = `
  CREATE TABLE IF NOT EXISTS ${table} (
    user_id TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )
`;

  const insertPlannerSql = `
  INSERT INTO ${table} (user_id, payload, revision)
  VALUES (?, ?, 1)
  ON CONFLICT(user_id) DO NOTHING
  RETURNING revision, updated_at AS updatedAt
`;

  const updatePlannerSql = `
  UPDATE ${table} SET
    payload = ?,
    revision = ${table}.revision + 1,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE user_id = ? AND revision = ?
  RETURNING revision, updated_at AS updatedAt
`;

  let connection;
  let schemaReady;

  function getConnection() {
    if (!environment.TURSO_DATABASE_URL || !environment.TURSO_AUTH_TOKEN) {
      throw new Error("Turso credentials are not configured");
    }
    connection ??= connectImpl({
      url: environment.TURSO_DATABASE_URL,
      authToken: environment.TURSO_AUTH_TOKEN,
    });
    return connection;
  }

  async function initialize() {
    const db = getConnection();
    await db.run(createPlannerTableSql);
    if (table !== "weekly_planner_state") return;
    await db.run(`CREATE TABLE IF NOT EXISTS weekly_planner_history (
      user_id TEXT NOT NULL, revision INTEGER NOT NULL,
      payload TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, revision)
    )`);
    // Archive and replace in the same SQLite statement. An archive failure
    // aborts the write, and failed revision checks never create a backup.
    await db.run(`CREATE TRIGGER IF NOT EXISTS weekly_archive_before_update
      BEFORE UPDATE ON weekly_planner_state
      BEGIN
        INSERT INTO weekly_planner_history (user_id, revision, payload, updated_at)
        VALUES (OLD.user_id, OLD.revision, OLD.payload, OLD.updated_at);
        DELETE FROM weekly_planner_history
        WHERE user_id = OLD.user_id AND revision <= OLD.revision - 30;
      END`);
  }

  async function ensureSchema() {
    schemaReady ??= initialize().catch((caughtError) => {
        schemaReady = undefined;
        throw caughtError;
      });
    await schemaReady;
  }

  return {
    async history(userId, revision) {
      await ensureSchema();
      if (revision === "list") {
        const row = await getConnection().get(
          `SELECT json_group_array(json_object('revision',revision,'updatedAt',updated_at)) AS versions
           FROM (SELECT revision, updated_at FROM weekly_planner_history
             WHERE user_id = ? ORDER BY revision DESC)`, userId);
        return JSON.parse(row.versions);
      }
      const row = await getConnection().get(
        "SELECT payload FROM weekly_planner_history WHERE user_id = ? AND revision = ?",
        userId, revision);
      return row ? JSON.parse(row.payload) : null;
    },

    async get(userId, knownRevision = -1) {
      await ensureSchema();
      const row = await getConnection().get(
        `SELECT CASE WHEN revision != ? THEN payload END AS payload, revision, updated_at AS updatedAt
         FROM ${table}
         WHERE user_id = ?`,
        knownRevision,
        userId,
      );
      if (!row) return null;
      return {
        payload: String(row.payload),
        revision: Number(row.revision),
        updatedAt: String(row.updatedAt),
      };
    },

    async save(userId, payload, expectedRevision) {
      await ensureSchema();
      const row =
        expectedRevision === 0
          ? await getConnection().get(insertPlannerSql, userId, payload)
          : await getConnection().get(updatePlannerSql, payload, userId, expectedRevision);
      if (!row) return null;
      return {
        revision: Number(row.revision),
        updatedAt: String(row.updatedAt),
      };
    },
  };
}
