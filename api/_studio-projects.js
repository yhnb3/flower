import { validStudioId } from "../shared/studio-contract.js";

// Keep the revision so a stale client cannot recreate a purged project.
// The two callers supply fixed table names, never request parameters.
export const purgedPayload = '{"purged":true}';

export async function readOrDeleteProject(db, table, user, request, reply) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (request.method === "GET" && !id) {
    const rows = await db.all(
      `SELECT id,revision,payload=? AS purged FROM ${table} WHERE user_id=?`,
      purgedPayload,
      user,
    );
    return reply(
      rows.map((row) => ({
        id: row.id,
        revision: Number(row.revision),
        ...(Number(row.purged) === 1 ? { purged: true } : {}),
      })),
    );
  }
  if (!validStudioId(id)) return reply({}, 400);
  if (request.method === "DELETE") {
    const revision = Number(params.get("revision"));
    if (!Number.isSafeInteger(revision) || revision < 1) return reply({}, 422);
    // The trash flag and revision must both match at the instant of deletion.
    const row = await db.get(
      `UPDATE ${table} SET payload=?, revision=revision+1
       WHERE user_id=? AND id=? AND revision=? AND json_type(payload,'$.deleted')='true'
       RETURNING revision`,
      purgedPayload,
      user,
      id,
      revision,
    );
    return row
      ? reply({ id, revision: Number(row.revision), purged: true })
      : reply({}, 409);
  }
  if (request.method !== "GET") return reply({}, 405);
  const row = await db.get(
    `SELECT payload,revision FROM ${table} WHERE user_id=? AND id=?`,
    user,
    id,
  );
  if (!row) return reply({}, 404);
  const revision = Number(row.revision);
  return reply(
    row.payload === purgedPayload
      ? { id, revision, purged: true }
      : { data: JSON.parse(row.payload), revision },
  );
}
