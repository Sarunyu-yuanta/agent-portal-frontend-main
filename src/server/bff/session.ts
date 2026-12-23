import "server-only";
import { randomBytes } from "node:crypto";
import { serverEnv } from "@/server/env";
import type { CurrentIc } from "@/server/bff/sign-in-types";

/** The browser holds only this cookie; the tokens stay on the server (conventions §7). */
export const SESSION_COOKIE = "ic_session";

/** What the BFF keeps per signed-in browser. Never sent to the browser as is. */
export type Session = {
  id: string;
  /** Upstream `icId` — which events on the SSE stream belong to this session. */
  icId: string;
  ic: CurrentIc;
  accessToken: string;
  /** Epoch ms. Refreshed a little before this. */
  accessExpiresAt: number;
  refreshToken: string;
  /** Epoch ms. The session ends here; `Session.expiresAt` in the contract. */
  expiresAt: number;
};

/**
 * Where sessions live. In-memory works for one BFF instance only — several
 * instances need a shared store (Redis) behind this same interface (see the
 * Decision log in docs/api/contracts/auth-session.md).
 */
export interface SessionStore {
  get(id: string): Promise<Session | undefined>;
  set(session: Session): Promise<void>;
  delete(id: string): Promise<void>;
}

class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, Session>();

  async get(id: string) {
    const session = this.sessions.get(id);
    if (session && session.expiresAt <= Date.now()) {
      this.sessions.delete(id);
      return undefined;
    }
    return session;
  }

  async set(session: Session) {
    this.sessions.set(session.id, session);
    // Expired sessions are dropped on read; also sweep now and then so an
    // abandoned one does not live in memory forever.
    if (this.sessions.size % 100 === 0) this.sweep();
  }

  async delete(id: string) {
    this.sessions.delete(id);
  }

  private sweep() {
    const now = Date.now();
    for (const [id, session] of this.sessions)
      if (session.expiresAt <= now) this.sessions.delete(id);
  }
}

// One store per server process, surviving dev hot reloads.
const globalStore = globalThis as typeof globalThis & { __icSessionStore?: SessionStore };
let store: SessionStore = (globalStore.__icSessionStore ??= new MemorySessionStore());

export function sessionStore(): SessionStore {
  return store;
}

/** Tests only: start from an empty store. */
export function resetSessionStoreForTests() {
  store = globalStore.__icSessionStore = new MemorySessionStore();
}

/** 256 random bits — unguessable, and says nothing about the IC. */
export function newSessionId(): string {
  return randomBytes(32).toString("base64url");
}

/** `Set-Cookie` value for a session (HttpOnly; Secure; SameSite=Lax; Path=/). */
export function sessionCookie(id: string, expiresAt: number): string {
  const maxAge = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
  return cookie(id, maxAge);
}

/** `Set-Cookie` value that removes the session cookie. */
export function clearedSessionCookie(): string {
  return cookie("", 0);
}

function cookie(value: string, maxAge: number): string {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  // `Secure` everywhere but plain-http local development.
  if (serverEnv().secureCookies) parts.push("Secure");
  return parts.join("; ");
}

/** The session id from a request's `Cookie` header, if any. */
export function readSessionId(request: Request): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return rest.join("=") || undefined;
  }
  return undefined;
}
