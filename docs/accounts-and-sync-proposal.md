# Proposal: Accounts and Document Synchronization for the Compio PWA

Status: Draft · Date: 2026-12-16

## 1. Summary

Add optional accounts to the PWA so that a user's documents are backed up and available on every device they sign in on.

**Auth + database: [Supabase](https://supabase.com)** (hosted Postgres + Supabase Auth). It handles Google sign-in out of the box. Apple or Facebook can be added later with configuration only. Row Level Security (RLS) enforces ownership in the database itself, and everything is managed from one dashboard.

* **The app stays local-first.** IndexedDB remains the source the editor reads and writes. Sync is a background process that reconciles IndexedDB with the server. The app keeps working offline and without an account, exactly as today.
* **Client-generated IDs are kept.** Today's `crypto.randomUUID()` IDs become the server IDs. The server key is `(user_id, id)`, so one user's document ID can never collide with or reveal another user's.
* **Conflicts never lose data.** If the same document was edited on two devices since the last sync, both versions survive and one becomes a *conflicted copy*. No merging.
* **Migration is a no-op on deploy.** Existing documents stay in IndexedDB untouched. When a user signs up, every local document is uploaded to their new account on the first sync.

## 2. Goals and non-goals

**Goals (MVP)**

1. Sign up and sign in with Google. No Apple or email sign-in in the MVP.
2. Sync the document list and document contents across devices for a signed-in user.
3. Upload all existing local documents to the account on first sign-in.
4. Resolve conflicts simply, by keeping both versions.
5. Enforce ownership on the server: a user can only read and write their own documents.
6. A sync prompt in the document drawer for signed-out users.

**Non-goals (MVP)**

* Real-time collaboration, shared documents, or character-level merging (CRDT/OT).
* Version history beyond the conflict copies.
* Live push of changes between open devices. Polling and focus-triggered sync are enough for now; Supabase Realtime can be added later.
* Billing. `docs/distribution-features.md` lists cloud sync as a paid feature. Section 11 covers this, but payments are out of scope here.

## 3. Current state (relevant facts)

From `apps/pwa/src/documents/`:

| Aspect         | Today                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| Storage        | IndexedDB database `compio-documents` v1, stores `documents` (key `id`) and `meta` (key `key`)        |
| Record         | `{ id, content, title?, createdAt, updatedAt }`                                                       |
| IDs            | `crypto.randomUUID()`, or any string taken from the `#doc=<id>` hash                                  |
| Saving         | Debounced 120 ms after each edit (`persist-document.ts`)                                              |
| Deletion       | Hard delete. An emptied document is deleted on save.                                                  |
| Quota handling | `putWithEviction` deletes the **oldest documents** when the quota is exceeded                         |
| Hosting        | Cloudflare Worker with static assets. The app lives at `/app/`, and the service worker has scope `/`. |

Two of these facts matter for sync:

* **Hard deletes** have to become **tombstones** for synced documents. Otherwise a deletion on one device would look like a "new document" to the other device's next sync.
* **Quota eviction** must never be synced as a user deletion. Otherwise running out of space on a phone could wipe documents from the account (see 7.6).

## 4. Choosing the stack

### 4.1 Options considered

|                           | **Supabase** (recommended)                      | Firebase (Auth + Firestore)    | Cloudflare Worker + D1 + Better Auth         | Clerk + any DB |
| ------------------------- | ----------------------------------------------- | ------------------------------ | -------------------------------------------- | -------------- |
| Google / Apple / Facebook | Built in                                        | Built in                       | Built in (library)                           | Built in       |
| Database                  | Postgres (SQL, standard, portable)              | Firestore (NoSQL, proprietary) | SQLite (D1)                                  | Bring your own |
| Ownership enforcement     | RLS policies in SQL                             | Security rules                 | Hand-written in the Worker                   | Hand-written   |
| Backend code we own       | \~1 SQL migration + 1 SQL function              | Rules file                     | Full API + auth endpoints + session handling | API + DB       |
| Ops / dashboard           | One dashboard for users, tables, logs           | One dashboard                  | Two systems, more code                       | Two vendors    |
| Lock-in                   | Low (it's Postgres; auth users can be exported) | High                           | Low                                          | Medium         |
| Fits current hosting      | Separate service, called from the browser       | Separate service               | Same Worker as today                         | Separate       |

### 4.2 Recommendation: Supabase

* It's the most direct fit for "popular database, easy to manage, social sign-in": one product covers auth, the database, and the admin UI.
* RLS lets the database enforce ownership, so the sync API can't skip the check by accident.
* It's plain Postgres, so leaving later means `pg_dump`, not a rewrite.
* No server code is needed in our Cloudflare Worker. The PWA calls Supabase directly with the user's JWT.

**Runner-up:** Worker + D1 + Better Auth, if we want a single vendor and are willing to own the auth and API code. The sync algorithm below works unchanged on either stack. Only the `SyncRemote` adapter would differ.

### 4.3 Identity providers

| Provider                | Recommendation | Notes                                                                                                                                                                                                                                            |
| ----------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Google**              | MVP            | Needs an OAuth client in Google Cloud and a published consent screen.                                                                                                                                                                            |
| **Apple**               | Defer          | Needs the Apple Developer Program ($99/yr), a Services ID, and a signing key. The client secret generated from the key **expires every 6 months**. Adding it later means Supabase configuration plus one button; no sync or data changes.        |
| **Email one-time code** | Defer          | Would cover users without a Google account and needs no redirect, but makes us responsible for email delivery: an SMTP provider, SPF/DKIM/DMARC on compio.app, templates and abuse protection. Revisit if users ask or if 6.2 proves unreliable. |
| **Meta (Facebook)**     | Defer          | Supabase supports it, but Meta requires app review and business verification, and it adds little for a productivity tool. Add later if users ask.                                                                                                |
| Passkeys                | Later          | Worth considering once accounts exist.                                                                                                                                                                                                           |

With Google as the only provider, each person has exactly one account. When more providers are added, Supabase links accounts that share a verified email automatically. The exception is Apple's "Hide My Email", which would create a separate account.

**Accepted MVP limitation:** people without a Google account can't sign up. Their documents keep working locally as today; they just don't sync.

## 5. Data model

### 5.1 Server (Postgres)

```sql
create table public.documents (
  user_id      uuid        not null references auth.users(id) on delete cascade,
  id           text        not null,            -- client-generated, kept as-is
  content      text        not null default '',
  title        text        not null default '',
  created_at   timestamptz not null,            -- from the client record
  updated_at   timestamptz not null,            -- client edit time, for display
  revision     bigint      not null default 1,  -- bumped by the server on every write
  deleted_at   timestamptz,                     -- tombstone; null = live
  server_updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint id_length check (char_length(id) between 1 and 128),
  constraint content_size check (octet_length(content) <= 1048576)  -- 1 MiB
);

alter table public.documents enable row level security;

create policy "owner can read"   on public.documents for select using (user_id = auth.uid());
create policy "owner can insert" on public.documents for insert with check (user_id = auth.uid());
create policy "owner can update" on public.documents for update using (user_id = auth.uid())
                                                                 with check (user_id = auth.uid());
-- No delete policy: deletion is a tombstone (update). Hard deletes happen only via
-- account deletion (cascade) or a scheduled tombstone purge.
```

Design notes:

* **Composite primary key `(user_id, id)`.** This keeps client IDs and makes ownership structural. If two users ever have the same ID (a shared `#doc=` link, a copied IndexedDB, or a malicious client), they still have two separate rows. Neither can see that the other exists.
* **`revision`** is a per-document counter, assigned only by the server. It is the basis for conflict detection. Client clocks are never trusted for ordering.
* **`updated_at`** is kept for display in the drawer only.
* Tombstones keep `id`, `revision` and `deleted_at`. `content` is cleared. A monthly job can purge tombstones older than about 90 days. A device that has been offline longer than that will re-upload a document deleted elsewhere, which is harmless.

### 5.2 Writes go through one function

Writes from the client go through a single Postgres function, so each write is one atomic compare-and-set:

```sql
create function public.push_document(
  p_id text, p_base_revision bigint,     -- null = "I believe this is new"
  p_content text, p_title text,
  p_created_at timestamptz, p_updated_at timestamptz,
  p_deleted boolean
) returns table (status text, revision bigint)
language plpgsql security invoker as $$ ... $$;
```

Behavior (`user_id` is always `auth.uid()`; the client never sends it):

| Server row     | `p_base_revision` | Result                                            |
| -------------- | ----------------- | ------------------------------------------------- |
| does not exist | null              | insert with `revision = 1` → `ok`                 |
| exists         | equals `revision` | update, `revision += 1` → `ok`                    |
| exists         | null or different | no write → `conflict` (client pulls and resolves) |
| does not exist | not null          | insert (the server row was purged) → `ok`         |

Because it is `security invoker`, RLS still applies inside the function.

### 5.3 Client (IndexedDB v2)

Bump `DB_VERSION` to 2 and add sync fields to `DocumentRecord`:

```ts
export type DocumentRecord = {
  id: string
  content: string
  title?: string
  createdAt: number
  updatedAt: number
  // new in v2
  ownerId?: string | null        // account the record belongs to; null = local/anonymous
  syncedRevision?: number | null // server revision this content is based on; null = never synced
  dirty?: boolean                // has local changes not yet pushed
  deletedAt?: number | null      // local tombstone waiting to be pushed
}
```

The upgrade only adds fields. Existing records are read as `ownerId: null, syncedRevision: null, dirty: true`, and nothing is rewritten on upgrade. `meta` gets `syncUserId` (the account the local database is bound to) and `lastSyncAt`.

`DocumentRepository` changes:

* `saveDocument` sets `dirty: true`.
* `deleteDocument` on a record with `syncedRevision != null` writes a tombstone (`deletedAt`, `dirty: true`, empty content) instead of deleting. Never-synced records are still hard-deleted.
* `listDocumentsByUpdatedDesc` / `getDocument` hide tombstones.
* New methods for the sync engine: `listForSync()`, `applyRemote(record)`, `markSynced(id, revision, expectedContent)`.

## 6. Authentication flow in the PWA

### 6.1 Wiring

* Add `@supabase/supabase-js` to `apps/pwa`. **Lazy-load it**: users who never sign in don't download it, and the app shell stays small for offline-first startup.
* Use the **PKCE** flow (`flowType: 'pkce'`). The OAuth callback then comes back as `?code=…` in the query string and doesn't clash with our `#doc=<id>` hash routing. The implicit flow puts tokens in the hash and would break routing.
* Redirect URL: `https://compio.app/app/?auth=callback`. It's under `/app/`, so the service worker serves the app shell for it. Restore `#doc=` from `sessionStorage` after the callback.
* The Supabase client persists its session in `localStorage` and refreshes tokens automatically.
* Optional, recommended before launch: a Supabase **custom domain** (e.g. `auth.compio.app`), so the Google consent screen shows our domain instead of `xyz.supabase.co`.

### 6.2 Installed iOS PWA caveat

In a standalone iOS PWA, a redirect to an external OAuth page can open in an in-app browser that doesn't share storage with the PWA. The user then finishes signing in but returns to a different context. Mitigations, in order of preference:

1. **Sign in with Google via ID token** (Google Identity Services button) and then `supabase.auth.signInWithIdToken(...)`. No full-page redirect.
2. Plain redirect OAuth as the fallback.

With email one-time codes deferred, there is no redirect-free fallback. If neither flow works reliably in the installed iOS PWA, the options are to add email codes after all, or to ask iOS users to sign in once in Safari. The session doesn't carry over to the installed app, so the second option is weak.

**Prototype this on a real iPhone (installed PWA) and an Android device before building the rest.** It's the riskiest part of the plan.

### 6.3 Account lifecycle

* **Sign out**: stop sync. If the device has unpushed changes (`dirty`), warn first. Then offer *"Keep documents on this device"* or *"Remove them from this device"*. The default is to remove on shared devices. MVP choice: always ask.
* **Different account on the same device**: local records are tagged with `ownerId`. Records owned by account A are **never** pushed to account B. On switching, A's records are removed from IndexedDB, after the warning above. Only anonymous (`ownerId: null`) records are adopted by whichever account signs in first.
* **Delete account** (required by GDPR, and by Apple once Sign in with Apple is added): a Supabase Edge Function using the service role deletes the auth user, and the `on delete cascade` removes their documents. Local documents stay on the device as anonymous documents.

## 7. Sync algorithm

The engine lives in `apps/pwa/src/sync/` as plain TypeScript behind two interfaces: the existing `DocumentStorage` and a new `SyncRemote` (Supabase adapter plus an in-memory fake for tests). No DOM.

### 7.1 When it runs

* On app start, if signed in.
* Right after sign-in or sign-up (this is the migration upload).
* About 2 s after the last local edit (debounced, separate from the 120 ms IndexedDB save).
* On the `online` event and when `visibilitychange` becomes visible.
* Every 60 s while the app is visible.
* Only one sync runs at a time. A request that arrives during a run schedules one more run.

### 7.2 One sync run

```
1. PULL MANIFEST
   remote = select id, revision, deleted_at from documents   -- RLS limits to my rows
   (Document counts are small, so a full manifest each run is simpler and safer
    than a change cursor. Add a cursor on server_updated_at later if needed.)

2. RECONCILE each id in (remote ∪ local)
   L = local record (may be missing), R = remote entry (may be missing)

   a. R only                         → fetch content, insert locally (clean)
   b. L only, L.syncedRevision null  → will be pushed (new document)
   c. L only, L.syncedRevision set   → server row was purged; treat as new (push)
   d. both, R.revision == L.syncedRevision
        L clean → nothing to do
        L dirty → will be pushed
   e. both, R.revision >  L.syncedRevision (someone else changed it)
        L clean → fetch R, overwrite local (or delete locally if R is a tombstone)
        L dirty → CONFLICT (7.3)

3. PUSH every dirty local record via push_document(id, L.syncedRevision, ...)
     ok       → markSynced(id, newRevision, pushedContent)   (7.5)
     conflict → leave dirty; the next run (scheduled immediately) handles it in 2e

4. Save lastSyncAt, update the drawer if open.
```

### 7.3 Conflict resolution: keep both

A conflict means the document changed both here and on the server since this device last synced. Rule:

> **The first sync keeps the document ID. The server version (R) stays the original document. The local version (L) moves to a new document whose text starts with a comment line explaining the conflict.**

This matches what Dropbox and Google Drive do: the version that reached the server first is never pushed aside by a later one.

Steps:

1. Fetch R's content. If it equals L's content, it isn't a real conflict: set `L.syncedRevision = R.revision` and mark clean.
2. Otherwise create a new local document with a fresh UUID, `syncedRevision: null` and `dirty: true`. Its content is L's content with this line prepended:

   ```
   // Conflicted copy, 2026-12-17 14:32. Another device saved a different version first; it is in the original document.
   ```

   The copy is pushed as a new document in the same run.
3. Overwrite the original local record with R (content and `syncedRevision = R.revision`), clean. If R is a tombstone, see the deletion rules below.

Why a comment line rather than a stored flag:

* `//` lines are comments in the calculator grammar, so the line doesn't affect any results.
* The drawer title is the first non-empty line (`buildDocumentTitle`), so the copy shows up in the list as "// Conflicted copy, 2026-12-17 14:32…" without any new UI or schema field.
* It cleans itself up. When the user decides the copy is the right version, they delete that line (and the original, if they like), and it becomes an ordinary document. There is no flag left behind.
* Nothing extra to sync: the marker is part of the content.

Every device converges. The device that detected the conflict pushes the copy as a new document, and other devices download it as an ordinary new document. The original stays at R everywhere.

If the copy itself later conflicts, it gets another such line. That is rare and harmless.

**Remote deleted, local edited:** the edit wins. Push L under the original ID with base = R.revision, which clears the tombstone. No copy is needed because there is no other version to keep. A deleted document coming back is a better failure than losing edits.

**Local deleted, remote edited:** the remote edit wins. Drop the local tombstone and download R. Same principle: edits beat deletes.

### 7.4 Updating the open document

**Remote update, no local edits.** If step 2e overwrites the document that's open in the editor (local was clean):

* Replace the editor contents with a CodeMirror transaction that keeps the selection as close as possible, clamped to the new length.
* Don't record it as a user change, so it doesn't re-trigger a save. Also exclude it from undo history (the `addToHistory: false` annotation).

Because the open document only takes remote content when it has no unsynced local edits, this can't overwrite anything the user typed.

**Conflict on the open document.** The user's text must not disappear from under them, so the editor follows the copy:

* Switch the active document to the copy's ID (`#doc=` changes; `lastOpenDocumentId` updates). The editor keeps its contents, so the user keeps typing in the same text.
* Insert the conflict comment line at the top with a CodeMirror transaction. Positions are mapped through the change, so the cursor stays on the same text. Leave it out of undo history.
* Any keystrokes typed between reading L and switching are saved to the copy, not the original. The switch and the write of the copy happen before the next debounced save.

The original document now holds R and is one tap away in the drawer.

### 7.5 Edits that happen during a sync

The user can keep typing while a push is in flight. `markSynced(id, revision, expectedContent)` runs in a single IndexedDB transaction. It sets `dirty: false` **only if the stored content still equals the content that was pushed**. Otherwise it only updates `syncedRevision`, and the record stays dirty for the next run. This rules out the "pushed v1, user typed v2, marked clean, lost v2" race.

### 7.6 Quota eviction

`putWithEviction` currently deletes the oldest documents. With sync:

* Eviction must **hard-delete the local copy only** and never create a tombstone, so nothing is deleted on the server.
* Only evict records that are clean and synced. Never-synced or dirty records are the user's only copy.
* Add an `evicted` id list in `meta` so the next pull doesn't immediately re-download them. Opening one from the drawer fetches it on demand.

For MVP, it's acceptable to keep the evicted list simple, or to skip re-download protection and just stop evicting synced documents when signed in. The hard rule is: **never propagate eviction as deletion.**

### 7.7 Starter document

Each new device creates the welcome document (`default-document.txt`). Without care, every device would push its own copy. Fix: don't push a document whose content equals the untouched starter content. It stays local and dirty until the user edits it.

## 8. Migration of existing users

No migration step runs at deploy time. The flow is:

1. The new app version loads. IndexedDB upgrades v1 → v2 by adding fields only. All existing documents are `ownerId: null, syncedRevision: null`.
2. The app works exactly as before. A signed-out user sees no difference except the sync prompt.
3. The user taps the prompt in the drawer and signs up or signs in.
4. The first sync adopts all anonymous local documents (`ownerId := userId`) and pushes them as new documents with their **original IDs**. Existing `#doc=` links and bookmarks keep working.
5. The same user signing in on a second device that also has local documents: those are pushed too, and the account holds the union. Different UUIDs mean no collisions and no conflicts. Starter-document copies are skipped (7.7).

Edge cases:

* **ID collision within the same account** (e.g. the same `#doc=` link opened on two devices before either synced): the second push returns `conflict` and is handled by 7.3. Nothing is lost.
* **ID used by another account**: impossible to observe, because of the composite key.
* **Large documents / many documents**: push in batches of about 20 with a progress indicator ("Syncing 12 of 40…"). The 1 MiB per-document limit is far above realistic calculator sheets. Documents over the limit stay local, with a visible notice.

## 9. UI

**Drawer prompt (signed out).** A dismissible card at the top of `#documents-list`:

> **Keep your documents everywhere** Sign in to back up your documents and open them on your other devices. \[ Continue with Google \] *Not now*

* Show it once the user has at least 1 document. After *Not now*, hide it for 14 days (store this in `app-preferences-store`).
* Wording on the sign-in sheet should make clear that existing local documents will be uploaded.

**Signed in.**

* An account row in the drawer footer: avatar or initial, email, and a sync status line ("Synced · 2 min ago", "Syncing…", "Offline, changes saved on this device", "Sync error · Retry").
* Conflicted copies appear as normal documents. Their first line is the `// Conflicted copy, …` comment, which also becomes their title in the drawer, so no modal is needed.
* Account sheet: sign out, delete account.

Styling follows the repo's cascade-layer rules: new components in the `components` layer, and tokens from `theme`.

## 10. Code layout

```
apps/pwa/src/
  account/          auth service (lazy Supabase client), sign-in sheet, account sheet
  sync/
    sync-engine.ts          reconcile/push/pull, pure logic
    sync-engine.spec.ts     scenario tests against in-memory storage + fake remote
    sync-remote.ts          SyncRemote interface
    supabase-remote.ts      Supabase adapter
    sync-scheduler.ts       triggers, single-flight, backoff
  documents/        storage v2, repository changes (tombstones, dirty, markSynced)
supabase/
  migrations/       SQL: table, RLS, push_document, purge job
  config.toml       local dev via `supabase start`
```

* Supabase URL and anon key come in as Vite env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`). The anon key is public by design, and RLS is what protects data.
* The service worker must **not** cache Supabase requests. The current `sw.ts` routes only `/app/`, `/` and Frankfurter, so no change is needed. Keep it that way.
* If a CSP is added to `deploy/_headers` later, `connect-src` must include the Supabase (or custom auth) domain and the Google identity script origin.

## 11. Open questions

1. **Paid feature?** `distribution-features.md` marks cloud sync and cross-device access as paid, and caps the free plan at 3 documents. Options: (a) launch sync free to all signed-in users and add billing later; (b) free accounts get *backup* of up to 3 documents, paid gets unlimited sync. Migration of existing users with more than 3 documents needs a decision either way. Recommendation: (a) for MVP, to validate the flow.
2. **Sign-out default:** keep local documents or remove them?
3. **Next provider after Google:** Apple (needs the developer membership), email codes (needs an email provider), or Meta (needs app review). Decide based on how many users ask for sign-in without Google.
4. **Region and data residency:** pick the Supabase region (EU if most users are in Europe) and update the privacy policy.
5. **Supabase plan:** the free tier pauses inactive projects and has no backups. Production should be on the Pro plan. Check current pricing.

## 12. Delivery plan

| Phase               | Scope                                                                                             | Exit criteria                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 0. Spike (2–3 days) | Supabase project, Google sign-in in an installed PWA on iOS and Android                           | Sign-in works reliably in standalone mode on both platforms                |
| 1. Local groundwork | IndexedDB v2, tombstones, `dirty`, `markSynced`, eviction rule, starter-doc rule                  | All existing tests pass, new repository specs, no visible change for users |
| 2. Server           | SQL migration, RLS, `push_document`, RLS tests (user A can't read, write or detect user B's rows) | Migration applies cleanly locally and in staging                           |
| 3. Sync engine      | Engine + fake remote + scenario specs (see 13)                                                    | All scenarios green                                                        |
| 4. UI               | Drawer prompt, sign-in sheet, status row, account sheet, delete account                           | Manual QA on desktop, iOS and Android                                      |
| 5. Rollout          | Behind a flag (`meta`/URL param) for internal users, then everyone                                | A week of internal use without data-loss reports                           |

## 13. Test scenarios (sync-engine specs)

* First sign-in uploads N anonymous documents with the same IDs, and they come back identical on a second device.
* Edit on A and sync, then edit on B without syncing, then sync B: the original ID keeps A's version, B's version becomes a new document starting with the `// Conflicted copy` line, and both devices end up with both.
* The same conflict while the document is open on B: B's editor switches to the copy without losing text or cursor position, and typing continues in the copy.
* Identical concurrent edits produce no conflict copy.
* Delete on A while editing on B: the document survives with B's content.
* Edit on A while deleting on B: the document survives with A's content.
* A user types during a push: the record stays dirty, and the next run pushes the newer text.
* Quota eviction while signed in: nothing is deleted on the server.
* Account switch: account A's documents are never pushed to account B.
* The starter document is not uploaded unless edited.
* Server: user B calling `push_document` with user A's document ID creates B's own row. A's row is unchanged and invisible to B.
* Offline: edits accumulate, and one sync after reconnect pushes them all.
