#!/usr/bin/env node
/**
 * Every field in the API contract says what it means, in English and Thai
 * (docs/api/conventions.md, "คำอธิบาย field").
 *
 * Walks the OpenAPI sources (docs/api/openapi/**): every schema property, at
 * any depth (inside allOf/oneOf/anyOf/items too), every parameter and every
 * response header needs a `description` with both Latin and Thai letters.
 * Prints `file:line  path` per gap and exits 1.
 *
 *   node scripts/check-api-descriptions.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";

const ROOT = path.join(process.cwd(), "docs/api/openapi");
const THAI = /[฀-๿]/;
const LATIN = /[A-Za-z]/;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "examples" ? [] : files(full);
    return entry.name.endsWith(".yaml") && entry.name !== "openapi.yaml" ? [full] : [];
  });
}

const gaps = [];

function lineOf(text, offset) {
  return text.slice(0, offset).split("\n").length;
}

function describe(node, file, text, where) {
  if (!isMap(node)) return;
  const description = node.get("description");
  const ok = typeof description === "string" && THAI.test(description) && LATIN.test(description);
  if (!ok) {
    const reason = typeof description !== "string" ? "no description" : "needs English + Thai";
    gaps.push(
      `${path.relative(process.cwd(), file)}:${lineOf(text, node.range[0])}  ${where}  (${reason})`,
    );
  }
}

/** Walks a node; `trail` is the human path, `key` the key that led here. */
function walk(node, file, text, trail, key) {
  if (isSeq(node)) {
    node.items.forEach((item, i) => {
      // A parameter list: each entry is a parameter unless it is a $ref.
      if (key === "parameters" && isMap(item) && !item.has("$ref")) {
        describe(item, file, text, `${trail}[${item.get("name") ?? i}]`);
      }
      walk(item, file, text, `${trail}[${i}]`, String(i));
    });
    return;
  }
  if (!isMap(node)) return;
  for (const pair of node.items) {
    const k = isScalar(pair.key) ? String(pair.key.value) : "";
    const value = pair.value;
    const here = trail ? `${trail}.${k}` : k;
    if (k === "examples" || k === "example") continue;
    if (k === "properties" && isMap(value)) {
      for (const prop of value.items) {
        const name = String(prop.key.value);
        describe(prop.value, file, text, `${here}.${name}`);
        walk(prop.value, file, text, `${here}.${name}`, name);
      }
      continue;
    }
    if (k === "headers" && isMap(value) && key !== "properties") {
      for (const header of value.items) {
        if (isMap(header.value) && !header.value.has("$ref")) {
          describe(header.value, file, text, `${here}.${header.key.value}`);
        }
      }
    }
    walk(value, file, text, here, k);
  }
}

for (const file of files(ROOT)) {
  const text = readFileSync(file, "utf8");
  const doc = parseDocument(text);
  const isParameterFile = file.endsWith(path.join("common", "parameters.yaml"));
  const isHeaderFile = file.endsWith(path.join("common", "headers.yaml"));
  if ((isParameterFile || isHeaderFile) && isMap(doc.contents)) {
    // Top-level entries are parameters / headers themselves.
    for (const pair of doc.contents.items) {
      describe(pair.value, file, text, String(pair.key.value));
    }
  }
  walk(doc.contents, file, text, "", "");
}

if (gaps.length > 0) {
  console.error(`${gaps.length} field(s) without an English + Thai description:\n`);
  console.error(gaps.join("\n"));
  process.exit(1);
}
console.log("Every field has an English + Thai description.");
