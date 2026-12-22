"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Toaster } from "@sarunyu/system-one";
import type { Note } from "@/types/note";
import { useToasts } from "@/hooks/use-toasts";
import { useT } from "@/i18n/I18nProvider";
import { useEndpoint } from "@/lib/api/endpoint";
import { reportError } from "@/lib/report-error";
import {
  createNoteRequest,
  deleteNoteRequest,
  notePatch,
  seedNotesEndpoint,
  updateNoteRequest,
} from "@/features/notes/api/notes.api";

const NO_NOTES: Note[] = [];

/** Everything the caller supplies for a new note; id and timestamps are set here. */
export type NoteDraft = Omit<Note, "id" | "createdAt" | "updatedAt">;

type NotesContextValue = {
  notes: Note[];
  /**
   * The seed list hasn't arrived — from `seedNotesEndpoint`, the same seam
   * every other dataset uses. Every notes screen renders a skeleton
   * against it, so a real endpoint needs no screen changes.
   */
  isLoading: boolean;
  /** The first load of the notes failed; screens show `ErrorState`. */
  error: Error | null;
  /** Fetch the notes again. */
  retry: () => void;
  /**
   * `localId` lets a caller that was already showing the note under an id of its
   * own hand that id over instead of being given a new one. `NotesSplitView`
   * composes into a local draft and only creates the note once a character is
   * typed — if that create minted a fresh id, the row and the editor would both
   * change key mid-keystroke and remount, taking the caret with them.
   */
  addNote: (draft: NoteDraft, localId?: string) => Promise<Note>;
  editNote: (note: Note) => Promise<Note>;
  removeNote: (id: string) => Promise<void>;
};

const NotesContext = createContext<NotesContextValue | null>(null);

/**
 * Marks an id minted here — a note made in this browser. In http mode it keeps
 * that id on screen after the backend gives it its own (`NoteSync` maps one to
 * the other), so the row and the editor never change key mid-keystroke.
 *
 * Exported because it doubles as "this note appeared because someone clicked" —
 * exactly the set of rows `NotesSidebarList` animates in.
 */
export const LOCAL_ID_PREFIX = "local-";
let localIdSeq = 0;

/**
 * Single shared note list for the whole app — mounted once in the dashboard
 * layout so every screen (the Notes hub, a client's Notes tab, the Overview
 * Reminders card, the floating "New note" button) reads and writes the same
 * data. Without this, adding a note from one screen wouldn't appear on
 * another already-open screen until that screen remounted.
 *
 * The list comes from `seedNotesEndpoint`; this browser's writes are laid
 * over it (`Overlay`) and show at once. In mock mode that is all there is —
 * notes don't survive a reload. In http mode `NoteSync` also sends each write
 * to the BFF (`POST` / `PATCH` / `DELETE /notes`), in order per note.
 *
 * The mutators stay `async` and are awaited at every call site; they resolve
 * as soon as the screen has the change, not when the backend has it.
 */
export function NotesProvider({ children }: { children: ReactNode }) {
  // The mock resolves synchronously, so the seed is already here on the first
  // render. (TEMPORARY: it holds one demo note — see `seedNotesEndpoint`.)
  const {
    data: seed,
    isLoading,
    error,
    retry: refetch,
  } = useEndpoint(seedNotesEndpoint, [], { fallback: NO_NOTES });
  // What this browser changed, laid over the loaded list — not a copy of it,
  // because in http mode the list can arrive (or be re-read) after a write.
  const [overlay, setOverlay] = useState<Overlay>(NO_CHANGES);
  const [sync] = useState(() => new NoteSync());
  const notes = useMemo(() => applyOverlay(seed, overlay, sync), [seed, overlay, sync]);
  // Read by `editNote` (an event handler, after commit), so it keeps one identity.
  const notesRef = useRef(notes);
  useEffect(() => {
    notesRef.current = notes;
  });

  // A write that failed stays on screen — the text the IC typed is not thrown
  // away — and a toast says so, with a way to send it again (Q-NC-10).
  const { toasts, addToast, removeToast } = useToasts();
  const t = useT();
  useEffect(() => {
    sync.whenFailed(({ kind, retry: resend }) => {
      const id = addToast({
        status: "critical",
        message: kind === "save" ? t.planner.saveFailedKept : t.states.deleteError,
        actionLabel: t.states.retry,
        onActionClick: () => {
          removeToast(id);
          resend();
        },
      });
    });
  });

  const retry = useCallback(() => {
    setOverlay(NO_CHANGES);
    refetch();
  }, [refetch]);

  const addNote = useCallback(
    async (draft: NoteDraft, presetLocalId?: string) => {
      const now = new Date().toISOString();
      const note: Note = {
        ...draft,
        id: presetLocalId ?? `${LOCAL_ID_PREFIX}${++localIdSeq}`,
        createdAt: now,
        updatedAt: now,
      };
      setOverlay((o) => ({ ...o, added: [note, ...o.added] }));
      sync.save(note);
      return note;
    },
    [sync],
  );

  const editNote = useCallback(
    async (note: Note) => {
      const updated: Note = { ...note, updatedAt: new Date().toISOString() };
      const previous = notesRef.current.find((n) => n.id === note.id);
      setOverlay((o) =>
        o.added.some((n) => n.id === updated.id)
          ? { ...o, added: o.added.map((n) => (n.id === updated.id ? updated : n)) }
          : { ...o, changed: new Map(o.changed).set(updated.id, updated) },
      );
      sync.save(updated, previous);
      return updated;
    },
    [sync],
  );

  const removeNote = useCallback(
    async (id: string) => {
      setOverlay((o) =>
        o.added.some((n) => n.id === id)
          ? { ...o, added: o.added.filter((n) => n.id !== id) }
          : { ...o, removed: new Set(o.removed).add(id) },
      );
      sync.remove(id);
    },
    [sync],
  );

  return (
    <NotesContext.Provider
      value={{ notes, isLoading, error, retry, addNote, editNote, removeNote }}
    >
      {children}
      <Toaster items={toasts} onRemove={removeToast} />
    </NotesContext.Provider>
  );
}

export function useNotes() {
  const ctx = useContext(NotesContext);
  if (!ctx) throw new Error("useNotes must be used within a NotesProvider");
  return ctx;
}

/** This browser's writes: notes made here (newest first), edits and deletes of loaded ones. */
type Overlay = { added: Note[]; changed: Map<string, Note>; removed: Set<string> };

const NO_CHANGES: Overlay = { added: [], changed: new Map(), removed: new Set() };

/**
 * The list on screen: notes made here on top, then the loaded ones with this
 * browser's edits and deletes applied — the order the list always had. A
 * loaded note that is the backend's copy of one made here (the list was
 * re-read after the create) is left out; the one made here is already shown.
 */
function applyOverlay(seed: Note[], o: Overlay, sync: NoteSync): Note[] {
  if (o === NO_CHANGES) return seed;
  const madeHere = sync.serverIdsOf(o.added);
  return [
    ...o.added,
    ...seed
      .filter((n) => !o.removed.has(n.id) && !madeHere.has(n.id))
      .map((n) => o.changed.get(n.id) ?? n),
  ];
}

/** A write the backend did not take: which kind, and how to send it again. */
export type NoteSyncFailure = { kind: "save" | "remove"; retry: () => void };

const isEmpty = (note: Note) => !note.title?.trim() && !note.body.trim();

/**
 * http mode: mirrors the list's writes to the backend, one note at a time in
 * order (create → patches → delete), so a quick edit can't overtake the create
 * it depends on. A note keeps the id it was shown under; the backend's id is
 * looked up here. In mock mode every call does nothing.
 *
 * - A note with no title and no text is not saved (the contract refuses one,
 *   422 `NOTE_EMPTY`); the editor deletes such a note when it is left.
 * - Each save sends only what changed since the last save that went through.
 */
export class NoteSync {
  /** Screen id → backend id, for notes created here. Loaded notes use their own. */
  private serverId = new Map<string, string>();
  /** Screen id → the note as last saved (what the next patch is worked out from). */
  private saved = new Map<string, Note>();
  /** Screen id → the tail of that note's queue. */
  private queue = new Map<string, Promise<void>>();

  /** Called after a write fails, with a way to send that write again. */
  private onFailed: (failure: NoteSyncFailure) => void = () => {};

  whenFailed(handler: (failure: NoteSyncFailure) => void) {
    this.onFailed = handler;
  }

  /** `previous`: the note as the screen held it before this edit (absent for a new note). */
  save(note: Note, previous?: Note) {
    if (seedNotesEndpoint.isMock) return;
    this.enqueue(note.id, "save", async () => {
      if (isEmpty(note)) return;
      const local = note.id.startsWith(LOCAL_ID_PREFIX);
      if (local && !this.serverId.has(note.id)) {
        this.serverId.set(note.id, await createNoteRequest(note, crypto.randomUUID()));
      } else {
        // Patched against the last version that went through — for a note
        // loaded from the backend and not saved since, the one it was loaded as.
        const before = this.saved.get(note.id) ?? previous;
        const patch = before ? notePatch(before, note) : null;
        if (patch) await updateNoteRequest(this.serverId.get(note.id) ?? note.id, patch);
      }
      this.saved.set(note.id, note);
    });
  }

  /** The backend ids of these notes, for those already created. */
  serverIdsOf(notes: Note[]): Set<string> {
    const ids = new Set<string>();
    for (const n of notes) {
      const id = this.serverId.get(n.id);
      if (id) ids.add(id);
    }
    return ids;
  }

  remove(id: string) {
    if (seedNotesEndpoint.isMock) return;
    this.enqueue(id, "remove", async () => {
      const serverId = id.startsWith(LOCAL_ID_PREFIX) ? this.serverId.get(id) : id;
      if (serverId) await deleteNoteRequest(serverId);
      this.saved.delete(id);
      this.serverId.delete(id);
    });
  }

  private enqueue(id: string, kind: NoteSyncFailure["kind"], job: () => Promise<void>) {
    const next = (this.queue.get(id) ?? Promise.resolve()).then(job).catch((error: unknown) => {
      reportError(`notes: ${kind}`, error);
      // Sent again behind whatever was queued for the note since.
      this.onFailed({ kind, retry: () => this.enqueue(id, kind, job) });
    });
    this.queue.set(id, next);
  }
}
