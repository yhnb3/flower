import { connect } from "@tursodatabase/serverless";
import { createClerkAuthenticator } from "./_auth.js";
import { createObjects } from "./_studio-objects.js";
import {
  validImage,
  validObjectProject,
  references,
} from "../shared/studio-objects.js";
import { studioLimit, validStudioId } from "../shared/studio-contract.js";

const reply = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

// A separate endpoint and table prevent a legacy client from reading or rewriting references.
export function objectHandler(authenticate, getDb, getObjects) {
  let ready;
  return async (request) => {
    try {
      const account = await authenticate(request);
      if (!account) return reply({}, 401);
      if (!account.userId || account.isAllowed !== true) return reply({}, 403);
      const user = account.userId;
      const objects = getObjects();
      const params = new URL(request.url).searchParams;
      const action = params.get("objects");
      const id = params.get("id");
      if (!["GET", "PUT"].includes(request.method)) return reply({}, 405);
      let body;
      if (request.method === "PUT") {
        if (!request.headers.get("content-type")?.includes("application/json"))
          return reply({}, 415);
        const bytes = await request.arrayBuffer();
        if (bytes.byteLength > (action ? 2048 : studioLimit))
          return reply({}, 413);
        try {
          body = JSON.parse(new TextDecoder().decode(bytes));
        } catch {
          return reply({}, 400);
        }
      }
      if (action) {
        if (
          !["read", "write"].includes(action) ||
          !Array.isArray(body) ||
          !body.length ||
          body.length > 3 ||
          !body.every(validImage)
        )
          return reply({}, 422);
        return reply(
          await Promise.all(
            body.map((ref) => objects.sign(user, ref, action === "write")),
          ),
        );
      }
      if ((id || request.method === "PUT") && !validStudioId(id))
        return reply({}, 400);
      const db = getDb();
      ready ??= db
        .run(
          "CREATE TABLE IF NOT EXISTS studio_r2_projects(user_id TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(user_id,id))",
        )
        .catch((e) => {
          ready = null;
          throw e;
        });
      await ready;
      if (request.method === "GET") {
        if (!id) {
          const rows = await db.all(
            "SELECT id,revision FROM studio_r2_projects WHERE user_id=?",
            user,
          );
          return reply(
            rows.map((row) => ({ id: row.id, revision: Number(row.revision) })),
          );
        }
        const row = await db.get(
          "SELECT payload,revision FROM studio_r2_projects WHERE user_id=? AND id=?",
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
      const { data, revision } = body ?? {};
      if (
        !validObjectProject(data) ||
        data.id !== id ||
        !Number.isSafeInteger(revision) ||
        revision < 0
      )
        return reply({}, 422);
      const payload = JSON.stringify(data);
      if (/data:image\//i.test(payload)) return reply({}, 422);
      const present = await Promise.all(
        references(data).map((ref) => objects.exists(user, ref)),
      );
      if (!present.every(Boolean)) return reply({}, 422);
      const row =
        revision === 0
          ? await db.get(
              "INSERT INTO studio_r2_projects VALUES(?,?,1,?) ON CONFLICT DO NOTHING RETURNING revision",
              user,
              id,
              payload,
            )
          : await db.get(
              "UPDATE studio_r2_projects SET payload=?, revision=revision+1 WHERE user_id=? AND id=? AND revision=? RETURNING revision",
              payload,
              user,
              id,
              revision,
            );
      return row ? reply({ revision: Number(row.revision) }) : reply({}, 409);
    } catch {
      return reply({}, 503);
    }
  };
}
let db, objects;
const handler = objectHandler(
  createClerkAuthenticator(),
  () =>
    (db ??= connect({
      url: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
    })),
  () => (objects ??= createObjects(process.env)),
);
export default {
  fetch(request) {
    return process.env.STUDIO_R2_ENABLED === "true"
      ? handler(request)
      : reply({}, 404);
  },
};
