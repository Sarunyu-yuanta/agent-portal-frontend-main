/**
 * Swagger UI for the API contracts in `docs/api/openapi` — served by the
 * route handlers under `src/app/api-docs`. Server-side only.
 *
 * Off unless `API_DOCS_ENABLED=true` (a server variable, never `NEXT_PUBLIC_`).
 * The contracts describe internal systems: turn it on only where the audience
 * may see them. Production has it on since 2026-12-22, by the owner's decision,
 * so the page can be shared with the backend team. See docs/api/README.md.
 */

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

/**
 * The contracts, as listed in the Swagger UI's spec picker.
 *
 * Swagger UI gets each contract as ONE bundled document (`/api-docs/bundle/…`).
 * It can follow the multi-file `$ref`s itself (the raw files stay available
 * under `/api-docs/openapi/…`), but its resolver re-fetches and re-parses a
 * file for every path that points at it — about 400 requests and 30 s once
 * the Product Catalog was added. Bundling server-side takes ~0.5 s.
 */
export const API_SPECS = [
  { name: "Upstream API (Backend → BFF)", url: "/api-docs/bundle/upstream" },
  { name: "BFF API (BFF → Frontend)", url: "/api-docs/bundle/bff" },
] as const;

/** Spec names accepted by the bundle route → their root file. */
const BUNDLE_ROOTS: Record<string, string> = {
  upstream: "upstream/openapi.yaml",
  bff: "bff/openapi.yaml",
};

const OPENAPI_ROOT = path.join(process.cwd(), "docs", "api", "openapi");
/** `npm run build` bundles both contracts here first (`npm run api:bundle`). */
const DIST_ROOT = path.join(process.cwd(), "docs", "api", "dist");
const SWAGGER_UI_ROOT = path.join(process.cwd(), "node_modules", "swagger-ui-dist");

/** The only files of `swagger-ui-dist` the page loads. */
const SWAGGER_ASSETS: Record<string, string> = {
  "swagger-ui.css": "text/css; charset=utf-8",
  "swagger-ui-bundle.js": "text/javascript; charset=utf-8",
  "swagger-ui-standalone-preset.js": "text/javascript; charset=utf-8",
  "favicon-32x32.png": "image/png",
};

export function isApiDocsEnabled(): boolean {
  return process.env.API_DOCS_ENABLED === "true";
}

export const notFound = () => new Response("Not found", { status: 404 });

/**
 * Maps URL segments under `/api-docs/openapi/` to a `.yaml` file inside
 * `docs/api/openapi`, or `null` for anything else (other extensions,
 * `..` traversal, absolute paths).
 */
export function resolveSpecFile(segments: readonly string[]): string | null {
  if (segments.length === 0) return null;
  if (segments.some((s) => s === "" || s === "." || s === ".." || s.includes("\\"))) return null;
  const file = path.resolve(OPENAPI_ROOT, ...segments);
  if (!file.startsWith(OPENAPI_ROOT + path.sep)) return null;
  if (path.extname(file) !== ".yaml") return null;
  return file;
}

/** Reads a spec file, or `null` if it does not exist. */
export async function readSpecFile(segments: readonly string[]): Promise<string | null> {
  const file = resolveSpecFile(segments);
  if (!file) return null;
  try {
    return await readFile(file, "utf8");
  } catch {
    return null;
  }
}

const execFileAsync = promisify(execFile);

/**
 * One contract bundled into a single YAML document, or `null` for an unknown
 * name. In development runs the Redocly CLI (a devDependency) with a fixed
 * argument list, no shell; in production reads `docs/api/dist/<name>.yaml`.
 * Throws if bundling fails or the build's bundle is missing.
 */
export async function bundleSpec(name: string): Promise<string | null> {
  const root = Object.hasOwn(BUNDLE_ROOTS, name) ? BUNDLE_ROOTS[name] : undefined;
  if (!root) return null;
  // A production server (Vercel among them) has no CLI to run: it serves the
  // bundle the build made. Development bundles live, so an edit shows on reload.
  if (process.env.NODE_ENV === "production") {
    return readFile(path.join(DIST_ROOT, `${name}.yaml`), "utf8");
  }
  const cli = path.join(process.cwd(), "node_modules", ".bin", "redocly");
  const { stdout } = await execFileAsync(cli, ["bundle", path.join(OPENAPI_ROOT, root)], {
    cwd: process.cwd(),
    timeout: 20_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return stdout;
}

/** One allow-listed Swagger UI asset, or `null`. */
export async function readSwaggerAsset(
  name: string,
): Promise<{ body: Buffer; contentType: string } | null> {
  const contentType = SWAGGER_ASSETS[name];
  if (!contentType) return null;
  try {
    return { body: await readFile(path.join(SWAGGER_UI_ROOT, name)), contentType };
  } catch {
    return null;
  }
}

/** Starts Swagger UI. Served as a file, not inlined, so a nonce-based CSP keeps working. */
export const SWAGGER_INIT_JS = `window.addEventListener("load", function () {
  window.ui = SwaggerUIBundle({
    urls: ${JSON.stringify(API_SPECS)},
    "urls.primaryName": ${JSON.stringify(API_SPECS[0].name)},
    dom_id: "#swagger-ui",
    deepLinking: true,
    validatorUrl: null,
    displayRequestDuration: true,
    presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
    layout: "StandaloneLayout",
  });
});
`;

export const SWAGGER_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>IC Portal — API Contracts</title>
    <link rel="icon" type="image/png" href="/api-docs/assets/favicon-32x32.png" />
    <link rel="stylesheet" href="/api-docs/assets/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="/api-docs/assets/swagger-ui-bundle.js"></script>
    <script src="/api-docs/assets/swagger-ui-standalone-preset.js"></script>
    <script src="/api-docs/assets/swagger-init.js"></script>
  </body>
</html>
`;

/** Headers for every api-docs response: never cached, never indexed. */
export function docsHeaders(contentType: string): HeadersInit {
  return {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    "X-Robots-Tag": "noindex, nofollow",
  };
}
