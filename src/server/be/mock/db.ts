/**
 * Mock DB — where the fictional backend keeps what callers change (notes,
 * bookings, acknowledgements, tokens), so it behaves like a backend with a
 * database behind it.
 *
 * Each stateful mock module declares a table with {@link mockTable}: a name and
 * a seed (the fixtures from src/mocks). The table lives on `globalThis`, so
 * every route bundle in one server sees the same data.
 *
 * - `MOCK_DB_DIR` unset (tests, Vercel): in memory only; a restart reseeds.
 * - `MOCK_DB_DIR=.mock-db`: each table is also a JSON file there, written
 *   after every change ({@link flushMockDb}) and read back on the next start.
 *
 * {@link resetMockDb} puts every table back to its seed (`POST /mock-be/reset`).
 */

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

type TableOptions<T> = {
  /** Fields not written to the file (live handles such as timers). */
  transient?: readonly (keyof T & string)[];
  /** After the table is read back from its file — restore transient fields, restart work. */
  afterLoad?: (value: T) => void;
  /** Before the table goes back to its seed — stop anything still running for it. */
  beforeReset?: (value: T) => void;
  /** After a fresh seed (first start, or a reset). */
  afterSeed?: (value: T) => void;
};

type Table = {
  seed: () => unknown;
  options: TableOptions<never>;
  value?: unknown;
};

type Db = { tables: Map<string, Table> };

const globalDb = globalThis as typeof globalThis & { __mockDb?: Db };
const db = (globalDb.__mockDb ??= { tables: new Map() });

/** The folder tables are written to, or undefined when the Mock DB is memory only. */
export function mockDbDir(): string | undefined {
  const dir = process.env.MOCK_DB_DIR?.trim();
  return dir ? path.resolve(dir) : undefined;
}

const fileOf = (dir: string, name: string) => path.join(dir, `${name}.json`);

// JSON has no Map or Set: tag them so they come back as what they were.
function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Map) return { $map: [...value.entries()] };
  if (value instanceof Set) return { $set: [...value.values()] };
  return value;
}

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const v = value as { $map?: [unknown, unknown][]; $set?: unknown[] };
    if (Array.isArray(v.$map) && Object.keys(v).length === 1) return new Map(v.$map);
    if (Array.isArray(v.$set) && Object.keys(v).length === 1) return new Set(v.$set);
  }
  return value;
}

function load(name: string, table: Table): unknown {
  const dir = mockDbDir();
  if (dir) {
    try {
      const value = JSON.parse(readFileSync(fileOf(dir, name), "utf8"), reviver);
      // Set before the hook: it may read the table itself.
      table.value = value;
      (table.options.afterLoad as ((v: unknown) => void) | undefined)?.(value);
      return value;
    } catch (_error) {
      // No file yet, or one this version cannot read: start from the seed.
    }
  }
  const value = table.seed();
  table.value = value;
  (table.options.afterSeed as ((v: unknown) => void) | undefined)?.(value);
  return value;
}

/**
 * Declares a table and returns its accessor. The first call reads the file
 * (or seeds); later calls return the same object, which callers change in place.
 */
export function mockTable<T>(name: string, seed: () => T, options: TableOptions<T> = {}) {
  let table = db.tables.get(name);
  if (!table) {
    table = { seed, options: options as TableOptions<never> };
    db.tables.set(name, table);
  } else {
    // Hot reload: keep the data, take the new code.
    table.seed = seed;
    table.options = options as TableOptions<never>;
  }
  const entry = table;
  return (): T => {
    if (entry.value === undefined) entry.value = load(name, entry);
    return entry.value as T;
  };
}

/** Writes every table that has been used to `MOCK_DB_DIR` (no-op when memory only). */
export function flushMockDb(): void {
  const dir = mockDbDir();
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const [name, table] of db.tables) {
    if (table.value === undefined) continue;
    const transient = new Set<string>(table.options.transient ?? []);
    const json = JSON.stringify(
      table.value,
      function (this: unknown, key, value) {
        // Only the table's own top-level fields can be transient.
        if (this === table.value && transient.has(key)) return undefined;
        return replacer(key, value);
      },
      2,
    );
    const file = fileOf(dir, name);
    // Write then rename, so a crash never leaves half a file.
    writeFileSync(`${file}.tmp`, json);
    renameSync(`${file}.tmp`, file);
  }
}

/** Every table back to its seed; the files are removed. */
export function resetMockDb(): void {
  const dir = mockDbDir();
  for (const [name, table] of db.tables) {
    if (table.value !== undefined) {
      (table.options.beforeReset as ((v: unknown) => void) | undefined)?.(table.value);
      table.value = undefined;
    }
    if (dir) rmSync(fileOf(dir, name), { force: true });
  }
}

/** One table back to its seed (tests). */
export function resetMockTable(name: string): void {
  const table = db.tables.get(name);
  if (!table || table.value === undefined) return;
  (table.options.beforeReset as ((v: unknown) => void) | undefined)?.(table.value);
  table.value = undefined;
}

/** Tests only: forget what is in memory, as a restart would (files stay). */
export function dropMockDbFromMemoryForTests(): void {
  for (const table of db.tables.values()) {
    if (table.value === undefined) continue;
    (table.options.beforeReset as ((v: unknown) => void) | undefined)?.(table.value);
    table.value = undefined;
  }
}
