/**
 * Test helper: checks a value against the contract (docs/api/dist/*.yaml,
 * built by `npm run api:bundle` — `npm run check` bundles before testing).
 *
 *   expectContract("bff", { path: "/clients", method: "get", status: 200 }, body);
 *   expectSchema("upstream", "Problem", body);
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import Ajv2020, { type ValidateFunction } from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { parse as parseYaml } from "yaml";

type Spec = "upstream" | "bff";
type OpenApi = {
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
  components: { responses?: Record<string, unknown> };
};

const docs = new Map<Spec, OpenApi>();
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
// OpenAPI-only format names: any string is fine.
ajv.addFormat("password", true);

function load(spec: Spec): OpenApi {
  let doc = docs.get(spec);
  if (!doc) {
    const file = path.join(process.cwd(), "docs/api/dist", `${spec}.yaml`);
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (_error) {
      throw new Error(`${file} is missing — run \`npm run api:bundle\` first.`);
    }
    doc = parseYaml(text) as OpenApi;
    ajv.addSchema(doc as object, spec);
    docs.set(spec, doc);
  }
  return doc;
}

const compiled = new Map<string, ValidateFunction>();

function validator(spec: Spec, pointer: string): ValidateFunction {
  load(spec);
  const key = `${spec}#${pointer}`;
  let fn = compiled.get(key);
  if (!fn) {
    fn = ajv.compile({ $ref: key });
    compiled.set(key, fn);
  }
  return fn;
}

function check(fn: ValidateFunction, value: unknown, label: string) {
  if (!fn(value)) {
    const issues = (fn.errors ?? [])
      .map((e) => `  ${e.instancePath || "(root)"} ${e.message} ${JSON.stringify(e.params)}`)
      .join("\n");
    throw new Error(`${label} does not match the contract:\n${issues}`);
  }
}

const escape = (segment: string) => segment.replace(/~/g, "~0").replace(/\//g, "~1");

/** `value` must match `components.schemas[name]` of `spec`. */
export function expectSchema(spec: Spec, name: string, value: unknown) {
  check(validator(spec, `/components/schemas/${name}`), value, `${spec} ${name}`);
}

/** `value` must match the documented response body of an operation. */
export function expectContract(
  spec: Spec,
  op: { path: string; method: string; status: number; contentType?: string },
  value: unknown,
) {
  const doc = load(spec);
  const operation = doc.paths[op.path]?.[op.method];
  if (!operation) throw new Error(`${spec}: no ${op.method.toUpperCase()} ${op.path}`);
  const status = String(op.status);
  let response = operation.responses[status] as { $ref?: string } | undefined;
  if (!response) throw new Error(`${spec}: ${op.method} ${op.path} documents no ${status}`);
  let pointer = `/paths/${escape(op.path)}/${op.method}/responses/${status}`;
  if (response.$ref) {
    pointer = response.$ref.slice(1);
    response = doc.components.responses?.[response.$ref.split("/").pop() ?? ""] as
      { $ref?: string } | undefined;
  }
  const contentType =
    op.contentType ?? (op.status >= 400 ? "application/problem+json" : "application/json");
  check(
    validator(spec, `${pointer}/content/${escape(contentType)}/schema`),
    value,
    `${spec} ${op.method.toUpperCase()} ${op.path} ${status}`,
  );
}
