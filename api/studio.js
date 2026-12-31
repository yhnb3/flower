import { connect } from "@tursodatabase/serverless";
import { createClerkAuthenticator } from "./_auth.js";
import {
  assetPartSize,
  maxAssetParts,
  validAsset,
  studioLimit,
  validStudio,
  validStudioId,
} from "../shared/studio-contract.js";

let connection;
function database() {
  return (connection ??= connect({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN,
  }));
}
function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
async function handleImage(db, user, params, request) {
  const asset = params.get("asset");
  if (!validAsset(asset)) return reply({}, 400);
  await db.run(
    "CREATE TABLE IF NOT EXISTS studio_images(user_id TEXT NOT NULL,asset TEXT NOT NULL,part INTEGER NOT NULL,chunk TEXT NOT NULL,PRIMARY KEY(user_id,asset,part))",
  );
  if (!params.has("part") && request.method === "GET") {
    const rows = await db.all(
      "SELECT part FROM studio_images WHERE user_id=? AND asset=?",
      user,
      asset,
    );
    return reply(rows.map((r) => Number(r.part)));
  }
  const part = Number(params.get("part"));
  if (
    !params.has("part") ||
    !Number.isInteger(part) ||
    part < 0 ||
    part >= maxAssetParts
  )
    return reply({}, 400);
  if (request.method === "GET") {
    const row = await db.get(
      "SELECT chunk FROM studio_images WHERE user_id=? AND asset=? AND part=?",
      user,
      asset,
      part,
    );
    return row ? reply({ chunk: row.chunk }) : reply({}, 404);
  }
  if (request.method !== "PUT") return reply({}, 405);
  if (!request.headers.get("content-type")?.includes("application/json"))
    return reply({}, 415);
  const input = await request.json().catch(() => null);
  if (
    typeof input?.chunk !== "string" ||
    input.chunk.length > assetPartSize ||
    !input.chunk.length
  )
    return reply({}, 422);
  await db.run(
    "INSERT INTO studio_images VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
    user,
    asset,
    part,
    input.chunk,
  );
  return reply({ ok: true });
}
export function studioHandler(authenticate, getDb) {
  let ready;
  return async (request) => {
    try {
      const account = await authenticate(request);
      if (!account) return reply({}, 401);
      if (!account.userId || account.isAllowed !== true) return reply({}, 403);
      const user = account.userId;
      const db = getDb();
      ready ??= db
        .run(
          "CREATE TABLE IF NOT EXISTS studio_projects(user_id TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(user_id,id))",
        )
        .catch((e) => {
          ready = null;
          throw e;
        });
      await ready;
      const params = new URL(request.url).searchParams;
      if (params.has("asset"))
        return await handleImage(db, user, params, request);
      const id = params.get("id");
      if (request.method === "GET" && !id) {
        const rows = await db.all(
          "SELECT id,revision FROM studio_projects WHERE user_id=?",
          user,
        );
        return reply(
          rows.map((r) => ({ id: r.id, revision: Number(r.revision) })),
        );
      }
      if (!validStudioId(id)) return reply({}, 400);
      if (request.method === "GET") {
        const row = await db.get(
          "SELECT payload,revision FROM studio_projects WHERE user_id=? AND id=?",
          user,
          id,
        );
        return row
          ? reply({
              data: JSON.parse(row.payload),
              revision: Number(row.revision),
            })
          : reply({}, 404);
      }
      if (request.method !== "PUT") return reply({}, 405);
      if (!request.headers.get("content-type")?.includes("application/json"))
        return reply({}, 415);
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > studioLimit) return reply({}, 413);
      let body;
      try {
        body = JSON.parse(new TextDecoder().decode(bytes));
      } catch {
        return reply({}, 400);
      }
      if (
        !validStudio(body?.data) ||
        body.data.id !== id ||
        !Number.isSafeInteger(body.revision) ||
        body.revision < 0
      )
        return reply({}, 422);
      for (const layer of body.data.doc.layers) {
        if (!layer?.asset) continue;
        const parts = await db.get(
          "SELECT count(*) AS total FROM studio_images WHERE user_id=? AND asset=? AND part<?",
          user,
          layer.asset,
          layer.count,
        );
        if (Number(parts.total) !== layer.count) return reply({}, 422);
      }
      const payload = JSON.stringify(body.data);
      const row =
        body.revision === 0
          ? await db.get(
              "INSERT INTO studio_projects VALUES(?,?,1,?) ON CONFLICT DO NOTHING RETURNING revision",
              user,
              id,
              payload,
            )
          : await db.get(
              "UPDATE studio_projects SET payload=?,revision=revision+1 WHERE user_id=? AND id=? AND revision=? RETURNING revision",
              payload,
              user,
              id,
              body.revision,
            );
      return row ? reply({ revision: Number(row.revision) }) : reply({}, 409);
    } catch {
      return reply({}, 500);
    }
  };
}
export default { fetch: studioHandler(createClerkAuthenticator(), database) };
