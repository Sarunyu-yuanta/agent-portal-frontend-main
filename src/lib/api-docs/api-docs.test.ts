import { afterEach, describe, expect, it, vi } from "vitest";
import {
  API_SPECS,
  bundleSpec,
  isApiDocsEnabled,
  readSpecFile,
  readSwaggerAsset,
  resolveSpecFile,
} from "./api-docs";

describe("resolveSpecFile", () => {
  it("accepts a yaml file inside docs/api/openapi", () => {
    expect(resolveSpecFile(["upstream", "openapi.yaml"])).toMatch(
      /docs[/\\]api[/\\]openapi[/\\]upstream[/\\]openapi\.yaml$/,
    );
  });

  it.each([
    [[]],
    [["..", "..", "package.json"]],
    [["upstream", "..", "..", "README.md"]],
    [["upstream", "openapi.json"]],
    [["/etc/passwd"]],
    [["upstream", ""]],
  ])("rejects %j", (segments) => {
    expect(resolveSpecFile(segments)).toBeNull();
  });
});

describe("readSpecFile", () => {
  it("reads both root specs", async () => {
    expect(await readSpecFile(["upstream", "openapi.yaml"])).toContain("openapi: 3.1.0");
    expect(await readSpecFile(["bff", "openapi.yaml"])).toContain("openapi: 3.1.0");
  });

  it("returns null for a missing file", async () => {
    expect(await readSpecFile(["upstream", "missing.yaml"])).toBeNull();
  });
});

describe("bundleSpec", () => {
  it("bundles each listed contract into one document", async () => {
    for (const name of ["upstream", "bff"]) {
      const doc = await bundleSpec(name);
      expect(doc).toMatch(/^openapi: 3\.1\.0/);
      // No cross-file refs left for Swagger UI to resolve.
      expect(doc).not.toMatch(/\$ref: ['"]?\.\.?\//);
    }
    expect(API_SPECS.map((s) => s.url)).toEqual([
      "/api-docs/bundle/upstream",
      "/api-docs/bundle/bff",
    ]);
  }, 30_000);

  it("refuses names that are not a contract", async () => {
    for (const name of ["nope", "../upstream", "toString", "__proto__"]) {
      expect(await bundleSpec(name)).toBeNull();
    }
  });

  it("serves the build's bundle in production (no CLI on the server)", async () => {
    const { readFile } = await import("node:fs/promises");
    vi.stubEnv("NODE_ENV", "production");
    try {
      for (const name of ["upstream", "bff"]) {
        const built = await readFile(`docs/api/dist/${name}.yaml`, "utf8");
        expect(await bundleSpec(name)).toBe(built);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("readSwaggerAsset", () => {
  it("serves only allow-listed files", async () => {
    expect(await readSwaggerAsset("swagger-ui.css")).not.toBeNull();
    expect(await readSwaggerAsset("package.json")).toBeNull();
    expect(await readSwaggerAsset("../swagger-ui-dist/index.js")).toBeNull();
  });
});

describe("isApiDocsEnabled", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless API_DOCS_ENABLED is exactly 'true'", () => {
    vi.stubEnv("API_DOCS_ENABLED", "");
    expect(isApiDocsEnabled()).toBe(false);
    vi.stubEnv("API_DOCS_ENABLED", "1");
    expect(isApiDocsEnabled()).toBe(false);
    vi.stubEnv("API_DOCS_ENABLED", "true");
    expect(isApiDocsEnabled()).toBe(true);
  });
});
