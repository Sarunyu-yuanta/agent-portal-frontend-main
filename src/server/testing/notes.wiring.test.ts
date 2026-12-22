// @vitest-environment node
/**
 * Notes, http mode: the FE's note calls (`seedNotesEndpoint`, create / patch /
 * delete) through the BFF routes and the mock backend.
 *
 * The list matches the mock-mode seed except (contract decision log 2026-12-14,
 * Notes round 1): no author (a note is always the signed-in IC's), the
 * created time is the last-saved time, and a reminder is a day — shown as
 * 09:00 Bangkok on that day.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetServerEnvForTests } from "@/server/env";
import { resetSessionStoreForTests } from "@/server/bff/session";
import { resetMockNotesForTests } from "@/server/be/mock/notes";
import * as sessionRoute from "@/app/api/v1/session/route";
import * as notesRoute from "@/app/api/v1/notes/route";
import * as noteRoute from "@/app/api/v1/notes/[noteId]/route";
import { expectContract } from "@/server/testing/contract";
import { MOCK_SEED_NOTES } from "@/mocks/notes-mock-data";
import type { Note } from "@/types/note";

type Handler = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

let cookie = "";
const sent: { method: string; path: string; body?: unknown; type?: string | null }[] = [];

async function browserFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(new URL(String(input), "http://localhost"), init);
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  if (cookie) headers.set("cookie", cookie);
  if (request.method !== "GET") headers.set("origin", "http://localhost");
  const text = request.method === "GET" ? undefined : await request.text();
  const forward = new Request(request.url, { method: request.method, headers, body: text });
  let handler: Handler | undefined;
  let params: Record<string, string> = {};
  if (url.pathname === "/api/v1/session") handler = sessionRoute.POST as Handler;
  else if (url.pathname === "/api/v1/notes") {
    handler = (notesRoute as unknown as Record<string, Handler>)[request.method];
  } else {
    const m = /^\/api\/v1\/notes\/([^/]+)$/.exec(url.pathname);
    if (m) {
      handler = (noteRoute as unknown as Record<string, Handler>)[request.method];
      params = { noteId: decodeURIComponent(m[1]!) };
    }
  }
  if (url.pathname !== "/api/v1/session") {
    sent.push({
      method: request.method,
      path: url.pathname,
      body: text ? JSON.parse(text) : undefined,
      type: request.headers.get("content-type"),
    });
  }
  if (!handler) return new Response(null, { status: 404 });
  const response = await handler(forward, { params: Promise.resolve(params) });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0] ?? "";
  return response;
}

async function signIn() {
  vi.resetModules();
  const auth = await import("@/features/auth/api/auth.api");
  await auth.signIn({ identifier: "100234", password: "correct-horse" });
  sent.length = 0;
  return import("@/features/notes/api/notes.api");
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_API_MODE", "http");
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
  vi.stubGlobal("fetch", browserFetch);
  cookie = "";
  resetServerEnvForTests();
  resetSessionStoreForTests();
  resetMockNotesForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const fields = { clientIds: ["110001"], title: "Call back", body: "", reminderAt: null };

describe("Notes round 1 — notes in http mode", () => {
  it("the list is the mock-mode seed", async () => {
    const api = await signIn();
    const notes = await api.seedNotesEndpoint.fetch([]);
    expect(notes).toEqual(
      MOCK_SEED_NOTES.map((n) => ({
        ...n,
        id: expect.any(String),
        author: "",
        createdAt: n.updatedAt,
      })),
    );
    const res = await fetch("/api/v1/notes");
    expectContract("bff", { path: "/notes", method: "get", status: 200 }, await res.json());
    const page = await (await fetch("/api/v1/notes?limit=1")).json();
    expectContract("bff", { path: "/notes", method: "get", status: 200 }, page);
    expect(page.data).toHaveLength(1);
  });

  it("creates, patches only what changed, and deletes", async () => {
    const api = await signIn();
    const reminder = new Date("2026-12-30T09:00:00+07:00").toISOString();
    const id = await api.createNoteRequest({ ...fields, reminderAt: reminder }, "key-note-0002");
    expect(sent.at(-1)).toMatchObject({
      method: "POST",
      body: { clientIds: ["110001"], title: "Call back", body: "", reminderDate: "2026-12-30" },
    });

    const after = { ...fields, body: "Discussed bonds", reminderAt: reminder };
    const patch = api.notePatch({ ...fields, reminderAt: reminder }, after);
    expect(patch).toEqual({ body: "Discussed bonds" });
    await api.updateNoteRequest(id, patch!);
    expect(sent.at(-1)).toMatchObject({
      method: "PATCH",
      body: { body: "Discussed bonds" },
      type: "application/merge-patch+json",
    });

    const listed = await api.seedNotesEndpoint.fetch([]);
    expect(listed[0]).toMatchObject({
      id,
      title: "Call back",
      body: "Discussed bonds",
      reminderAt: reminder,
    });

    await api.deleteNoteRequest(id);
    await api.deleteNoteRequest(id); // twice is fine
    expect((await api.seedNotesEndpoint.fetch([])).some((n) => n.id === id)).toBe(false);
  });

  it("a blank title is sent as null; nothing changed is no patch", async () => {
    const api = await signIn();
    expect(api.toNoteBody({ ...fields, title: "  " }).title).toBeNull();
    expect(api.notePatch(fields, { ...fields })).toBeNull();
  });

  it("an empty note and another desk's client are refused", async () => {
    const api = await signIn();
    const empty = await api
      .createNoteRequest({ ...fields, title: null }, "key-note-0003")
      .catch((e: unknown) => e);
    expect(empty).toMatchObject({ status: 422 });
    const outside = await api
      .createNoteRequest({ ...fields, clientIds: ["220101"] }, "key-note-0004")
      .catch((e: unknown) => e);
    expect(outside).toMatchObject({ status: 403 });
  });
});

describe("NoteSync — the provider's writes in http mode", () => {
  const settle = () => new Promise((r) => setTimeout(r, 50));
  const at = "2026-12-01T00:00:00.000Z";
  const note = (id: string, over: Partial<Note> = {}) => ({
    id,
    clientIds: [],
    title: null,
    body: "",
    author: "",
    createdAt: at,
    updatedAt: at,
    reminderAt: null,
    reminderDone: false,
    ...over,
  });

  it("creates, then patches and deletes under the backend's id, in order", async () => {
    await signIn();
    const { NoteSync } = await import("@/features/notes/store/notes-context");
    const sync = new NoteSync();
    const failed = vi.fn();
    sync.whenFailed(failed);

    sync.save(note("local-1")); // empty: not sent
    sync.save(note("local-1", { body: "H" }));
    sync.save(note("local-1", { body: "Hi" }), note("local-1", { body: "H" }));
    sync.remove("local-1");
    await settle();
    expect(failed).not.toHaveBeenCalled();
    expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual([
      "POST /api/v1/notes",
      expect.stringMatching(/^PATCH \/api\/v1\/notes\/nt-/),
      expect.stringMatching(/^DELETE \/api\/v1\/notes\/nt-/),
    ]);
    expect(sent[1]!.body).toEqual({ body: "Hi" });
  });

  it("a loaded note sends only what this edit changed; a failure is reported", async () => {
    const api = await signIn();
    const { NoteSync } = await import("@/features/notes/store/notes-context");
    const [loaded] = await api.seedNotesEndpoint.fetch([]);
    sent.length = 0;
    const sync = new NoteSync();
    const failed = vi.fn();
    sync.whenFailed(failed);
    sync.save({ ...loaded!, title: "New title" }, loaded);
    await settle();
    expect(sent).toMatchObject([{ method: "PATCH", body: { title: "New title" } }]);

    vi.spyOn(console, "error").mockImplementation(() => {});
    sync.save(note("nt-gone", { body: "x" }), note("nt-gone"));
    await settle();
    expect(failed).toHaveBeenCalledTimes(1);
    // The provider's toast offers "ลองใหม่": the same write goes out again (Q-NC-10).
    const [{ kind, retry }] = failed.mock.calls[0] as [{ kind: string; retry: () => void }];
    expect(kind).toBe("save");
    sent.length = 0;
    retry();
    await settle();
    expect(sent).toMatchObject([{ method: "PATCH", body: { body: "x" } }]);
    expect(failed).toHaveBeenCalledTimes(2);
  });
});
