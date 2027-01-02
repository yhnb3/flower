// Use the same isolated configuration for Vite and the authenticated API handlers.
import { readFileSync, existsSync } from "node:fs";
import { parseEnv } from "node:util";
import { createServer, loadEnv } from "vite";
import { createObjects } from "../api/_studio-objects.js";

const dev = parseEnv(readFileSync(".env.development.local", "utf8"));
const env = loadEnv("development", process.cwd(), "");
const required = [
  "TURSO_DATABASE_URL",
  "TURSO_AUTH_TOKEN",
  "R2_ACCOUNT_ID",
  "R2_BUCKET",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "STUDIO_R2_ENABLED",
  "VITE_STUDIO_R2",
];
if (
  required.some((k) => !dev[k] || dev[k] !== env[k]) ||
  dev.STUDIO_R2_ENABLED !== "true" ||
  !["new", "existing"].includes(dev.VITE_STUDIO_R2) ||
  dev.R2_BUCKET !== "hwa-studio-dev" ||
  env.VITE_USE_LOCAL_PLANNER === "true" ||
  process.env.VERCEL_ENV === "production"
) {
  throw Error("개발 전용 R2 및 Turso 설정을 확인하세요.");
}
const target = new URL(dev.TURSO_DATABASE_URL);
if (
  !target.hostname.endsWith(".turso.io") ||
  !["libsql:", "https:"].includes(target.protocol)
)
  throw Error("테스트용 Turso 주소를 확인하세요.");
for (const path of [
  ".env",
  ".env.local",
  ".env.production",
  ".env.production.local",
  ".vercel/.env.development.local",
]) {
  if (!existsSync(path)) continue;
  const other = parseEnv(readFileSync(path, "utf8"));
  if (
    (other.TURSO_DATABASE_URL &&
      new URL(other.TURSO_DATABASE_URL).hostname === target.hostname) ||
    other.TURSO_AUTH_TOKEN === dev.TURSO_AUTH_TOKEN
  ) {
    throw Error("기존 DB와 분리된 테스트 전용 주소 및 키가 필요합니다.");
  }
}
createObjects(dev);
for (const k of [
  ...required,
  "CLERK_SECRET_KEY",
  "CLERK_PUBLISHABLE_KEY",
  "VITE_CLERK_PUBLISHABLE_KEY",
  "CLERK_AUTHORIZED_PARTIES",
  "ALLOWED_USER_EMAILS",
  "OWNER_CLERK_USER_ID",
]) {
  if (env[k]) process.env[k] = env[k];
}
const routes = new Map();
for (const name of ["planner", "weekly", "studio", "studio-r2"]) {
  routes.set("/api/" + name, (await import("../api/" + name + ".js")).default);
}
const server = await createServer({
  server: { host: "127.0.0.1", port: 3000, strictPort: true },
  plugins: [
    {
      name: "development-studio-api",
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          const url = new URL(req.url, "http://127.0.0.1:3000");
          const handler = routes.get(url.pathname);
          if (!handler) return next();
          if (
            !["127.0.0.1:3000", "localhost:3000"].includes(req.headers.host) ||
            (!["GET", "PUT"].includes(req.method) &&
              !(
                req.method === "DELETE" &&
                ["/api/studio", "/api/studio-r2"].includes(url.pathname)
              ))
          ) {
            res.writeHead(403).end();
            return;
          }
          try {
            const response = await handler.fetch(
              new Request(url, {
                method: req.method,
                headers: req.headers,
                ...(req.method === "PUT" ? { body: req, duplex: "half" } : {}),
              }),
            );
            res.writeHead(
              response.status,
              Object.fromEntries(response.headers),
            );
            res.end(Buffer.from(await response.arrayBuffer()));
          } catch {
            res.writeHead(500).end();
          }
        });
      },
    },
  ],
});
await server.listen();
server.printUrls();
