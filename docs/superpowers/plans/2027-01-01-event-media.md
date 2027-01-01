# Event photos on R2, the website gallery and the share kit: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An outdoor session gets several photos, stored on Cloudflare R2, in her order and framed for Instagram; the website shows them as a gallery; and the session's page drafts the caption so she can copy it and save the photos to post them herself.

**Architecture:** Her browser makes three files from each photo (1600 px, 600 px thumbnail, 4:5 JPEG for Instagram), asks the dashboard for signed PUT URLs and uploads straight to R2. The dashboard records each item in `session_media` after checking the objects exist, sends them to the website in `GET /site`, and drafts the caption from the session's own fields. Locally, a MinIO container stands in for R2 (same S3 API).

**Tech Stack:** Next.js 16 (App Router, server actions), Drizzle on Postgres, `aws4fetch` (new: SigV4 signing for R2), `motion` (`Reorder`), Vitest; the website is a Next.js static export (`jnaninyoga/jnaninyoga`).

**Spec:** [docs/specs/instagram-and-facebook-posts.md](../../specs/instagram-and-facebook-posts.md), sections 1, 5 (caption and crop), 8 and 11 (slice 1). Slices 2 to 5 (connection, posting, videos, clean-up) get their own plans.

## Global Constraints

- Keys: `events/<session-id>/<random-uuid>.<ext>`; a replaced item gets a new key; nothing is ever overwritten.
- A signed URL allows one PUT, to one new key, with a fixed content type and size, for 10 minutes.
- Accepted types in this slice: JPEG and WebP (MP4 and QuickTime come with videos, slice 4).
- Photos: 1600 px on the longest side (`lib/utils/photo.ts`), a 600 px thumbnail, and a 4:5 JPEG for Instagram of at most 1080 × 1350 (Meta: JPEG, at most 8 MB).
- Storage: R2's free tier, 10 GB. The page shows "1.2 GB of 10 GB used"; at 8 GB she's told before adding more.
- The media screen says that everything added there can be seen by anyone with its link.
- Caption: French, then English when the English title or description is written; prices as the website writes them ("350 Dh"); the day and time in the website's wording; hashtags `#yoga #marrakech #yogamarrakech #jnaninyoga`; Instagram: at most 2,200 characters and 30 hashtags, "lien en bio"; Facebook: the event's page link instead.
- Up to 10 items picked for a post, all ticked by default, in her order.
- Every server action starts with `await requireUser()`; helpers live in plain modules, never `"use server"` files; unexpected failures go through `logServerError` and return `{ error, ref }`; R2 keys never reach the browser or a log.
- Adding, removing or reordering media rebuilds the website when the event shows there (`requestSiteRebuild`).
- Never write to the production bucket from a developer's machine: outside the production deploy, the bucket's name must end in `-dev`.
- The migration reaches production before the code ships. The website ships first (final review): its CSP must allow `https://media.jnaninyoga.com` before the old photo route redirects there, and it reads `media` only when present, so it works on today's data.

## Rulings made while planning (from the spec, the code and production on 2027-01-01)

- **No move script.** Production has no outdoor session and no photo (checked 2027-01-01). The dashboard stops writing `session_photos`; the old public photo route redirects to the R2 cover and otherwise still answers from `session_photos`. Check the count again before merging; slice 5 drops the table. Cost if wrong: a photo added in between isn't in the new list (it still shows on the website).
- **The caption copies the website's wording** ("Samedi 27 juin, 8h – 10h", "Saturday 27 June, 8:00 – 10:00"), as the spec's rule says, not the "·" and "8am" of its example. A free session says "Gratuit" / "Free".
- **Hashtags are a constant until slice 2** puts them in Settings.
- **`bytes` counts all of an item's objects** (photo, thumbnail, 4:5), so the storage line is honest. At 10 GB adding is refused.
- **The share kit saves** each photo as Instagram gets it (4:5) for Instagram, and as the website shows it for Facebook. On a phone it opens the share sheet (Save to Photos, or straight into Instagram); on a computer it downloads.
- **The section is called "Photos"** until videos arrive (slice 4), then "Photos and videos".
- **Reordering is a vertical list** (`motion`'s `Reorder` can't reorder a grid), dragged by a handle so scrolling never starts a drag, with Move up / Move down for keyboards.

## Review Focus

1. A photo much wider than 1.91:1, taller than 4:5, or smaller than 1080 px wide: the 4:5 frame stays inside the photo and the JPEG is never upscaled (Task 2).
2. A key from another session, a key for a file never uploaded, or a file bigger than it declared, passed to `addMediaAction`: refused, nothing recorded (Task 4).
3. Two tabs: one removes a photo while the other reorders the old list: the reorder is refused with "The list changed", never a gap or a duplicate position (Task 4).
4. Storage at 10 GB: adding is refused in her words, and the files just uploaded are deleted (Task 4).
5. A session that isn't on the website, or was switched off, with photos: `/site` doesn't carry it and the old photo route doesn't redirect for it (Task 5).

---

### Task 1: The media store (R2 signing) and its local stand-in

**Files:**
- Create: `lib/media/r2.ts`, `lib/media/r2.test.ts`
- Modify: `package.json` (add `aws4fetch`), `.env.example`, `AGENTS.md` (Database section: the local stand-in)

**Interfaces:**
- Produces:
  - `class MediaNotConfigured extends Error`
  - `type MediaStore = { bucket: string; endpoint: string; publicUrl: string; client: AwsClient }`
  - `mediaStore(env: NodeJS.ProcessEnv = process.env): MediaStore`: reads `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `MEDIA_PUBLIC_URL` and the optional `R2_ENDPOINT` (default `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`); throws `MediaNotConfigured` when one is missing, or when `env.VERCEL_ENV !== "production"` and the bucket's name doesn't end in `-dev`.
  - `signUpload(key: string, type: string, size: number, store?: MediaStore, now?: Date): Promise<string>`: a presigned PUT to `<endpoint>/<bucket>/<key>`, `X-Amz-Expires=600`, signing `content-type` and `content-length` (`aws: { signQuery: true, allHeaders: true }`).
  - `readObject(key: string, store?: MediaStore): Promise<{ size: number; type: string } | null>`: HEAD; null on 404.
  - `deleteObjects(keys: string[], store?: MediaStore): Promise<void>`: one DELETE each; 404 counts as done; anything else throws.
  - `mediaUrl(key: string, base = process.env.MEDIA_PUBLIC_URL): string`: `<base without trailing slash>/<key>`.

- [ ] **Step 1: Write the failing tests** in `lib/media/r2.test.ts`:
  - `signs a PUT for one key, type and size, for ten minutes`: with `now = new Date("2026-06-27T07:00:00Z")` and a local env, the URL's path is `/jnanin-media-dev/events/s1/a.webp`, and its query has `X-Amz-Expires=600`, `X-Amz-Date=20260627T070000Z` and `X-Amz-SignedHeaders=content-length;content-type;host`.
  - `refuses a bucket not named -dev outside production`: `R2_BUCKET=jnaninyoga-media` with no `VERCEL_ENV` throws `MediaNotConfigured`; the same with `VERCEL_ENV=production` doesn't.
  - `says when storage isn't set up`: a missing `R2_SECRET_ACCESS_KEY` throws `MediaNotConfigured`.
  - `builds the public address`: `mediaUrl("events/s1/a.webp", "https://media.jnaninyoga.com/")` is `https://media.jnaninyoga.com/events/s1/a.webp`.
  - `reads an object's size and type, and null when it's missing`, and `deletes each object, taking a 404 as done`: with `globalThis.fetch` stubbed (`vi.stubGlobal`), which `aws4fetch` calls.
- [ ] **Step 2: Run** `pnpm vitest run lib/media/r2.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `lib/media/r2.ts` with `pnpm add aws4fetch`. Region `auto`, service `s3`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: The local stand-in.** Add to `.env.example` the section "Event media (Cloudflare R2; locally a MinIO container)" with the six names and one comment line each. In AGENTS.md, under Database, add how to start it:

  ```bash
  docker run -d --name jnanin-media-dev -p 59000:9000 -e MINIO_ROOT_USER=jnanin -e MINIO_ROOT_PASSWORD=jnanin-dev-secret -e MINIO_API_CORS_ALLOW_ORIGIN=http://localhost:3000 minio/minio server /data
  docker run --rm --network host --entrypoint sh minio/mc -c "mc alias set l http://localhost:59000 jnanin jnanin-dev-secret && mc mb -p l/jnanin-media-dev && mc anonymous set download l/jnanin-media-dev"
  ```

  the bucket's CORS on R2 (PUT and GET from the dashboard's origin only: PUT for uploads, GET so her browser can redraw a stored photo when she moves its frame), and the `.env.local` values: `R2_ENDPOINT=http://localhost:59000`, `R2_ACCOUNT_ID=local`, `R2_ACCESS_KEY_ID=jnanin`, `R2_SECRET_ACCESS_KEY=jnanin-dev-secret`, `R2_BUCKET=jnanin-media-dev`, `MEDIA_PUBLIC_URL=http://localhost:59000/jnanin-media-dev`.
- [ ] **Step 6: Commit** `feat(media): sign uploads to R2, with a local stand-in`.

### Task 2: The rules: what may be uploaded, where it goes, and the 4:5 frame

**Files:**
- Create: `lib/domain/events/media.ts`, `lib/domain/events/media.test.ts`, `lib/domain/social/crop.ts`, `lib/domain/social/crop.test.ts`

**Interfaces:**
- Produces (`lib/domain/events/media.ts`):
  - `type MediaRole = "main" | "thumb" | "social"`; `type UploadRequest = { role: MediaRole; type: string; size: number }`
  - `MEDIA_TYPES: Record<MediaRole, readonly string[]>` = main and thumb `["image/webp", "image/jpeg"]`, social `["image/jpeg"]`
  - `MEDIA_MAX_BYTES: Record<MediaRole, number>` = main 4 MB, thumb 1 MB, social 8 MB
  - `uploadProblem(request: UploadRequest): string | null`, in her words ("A photo in JPEG or WebP.", "This photo is too big, even resized. Try another.")
  - `mediaKey(sessionId: string, id: string, role: MediaRole, type: string): string`: `events/<sessionId>/<id>.webp|.jpg`, with `-thumb` or `-social` before the extension
  - `keyRole(key: string, sessionId: string): MediaRole | null`: the role of a key under this session's folder (`^events/<sessionId>/<uuid>(-thumb|-social)?\.(webp|jpg)$`), else null
  - `STORAGE_BYTES = 10 * 1024 ** 3`, `STORAGE_WARN_BYTES = 8 * 1024 ** 3`, `MAX_PICKED = 10`
  - `storageLine(usedBytes: number): { text: string; level: "ok" | "warn" | "full" }`: "1.2 GB of 10 GB used" (MB under 1 GB: "340 MB of 10 GB used")
- Produces (`lib/domain/social/crop.ts`):
  - `type Rect = { x: number; y: number; width: number; height: number }`; `INSTAGRAM_ASPECT = 4 / 5`; `SOCIAL_MAX = { width: 1080, height: 1350 }`
  - `cropRect(width: number, height: number, aspect: number, framing: number): Rect`: the largest `aspect` rectangle inside the photo, placed at `framing` (clamped to 0–1) along the side with room; integers.
  - `socialSize(crop: Rect): { width: number; height: number }`: scaled down to fit `SOCIAL_MAX`, never up.

- [ ] **Step 1: Write the failing tests.** `crop.test.ts`:
  - landscape 1600 × 1067: framing 0 gives `{ x: 0, y: 0, width: 854, height: 1067 }`, framing 1 gives `x: 746`, framing 0.5 gives `x: 373`;
  - portrait 1200 × 1600 (taller than 4:5): `{ x: 0, width: 1200, height: 1500 }` with `y` 0, 50 and 100 for framing 0, 0.5 and 1;
  - square 1600 × 1600: width 1280; exactly 1080 × 1350: the whole photo whatever the framing;
  - framing -1 and 2 behave as 0 and 1;
  - `socialSize` of a 1280 × 1600 crop is 1080 × 1350; of a 320 × 400 crop (a 600 × 400 photo) stays 320 × 400.

  `media.test.ts`:
  - `uploadProblem` accepts `{ role: "main", type: "image/webp", size: 600_000 }`, refuses a PNG, a social WebP, an empty file and a 5 MB main;
  - `mediaKey("s1", "u1", "thumb", "image/webp")` is `events/s1/u1-thumb.webp`, social gives `events/s1/u1-social.jpg`;
  - `keyRole` reads all three back, and returns null for `events/s2/u1.webp` asked about `s1`, for `events/s1/../x.webp` and for a `.png`;
  - `storageLine(1.2 * 1024 ** 3)` is `{ text: "1.2 GB of 10 GB used", level: "ok" }`, 8.5 GB is `warn`, 10 GB is `full`, 340 MB reads "340 MB of 10 GB used".
- [ ] **Step 2: Run** `pnpm vitest run lib/domain/events/media.test.ts lib/domain/social/crop.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** both modules. The uuid in `keyRole`'s pattern is the canonical 8-4-4-4-12 hex form.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(media): what a photo may be, where it goes, and its 4:5 frame`.

### Task 3: The `session_media` table and its reader

**Files:**
- Modify: `services/database/schema.ts`
- Create: `services/database/migrations/0011_session_media.sql` (generated), `lib/events/media.ts`

**Interfaces:**
- Produces:
  - `mediaKind = pgEnum("media_kind", ["photo", "video"])`
  - `sessionMedia = pgTable("session_media", …)`: `id` uuid pk (random), `session_id` uuid not null → `studio_sessions.id` on delete cascade, `kind` not null, `position` integer not null, `key` text not null unique, `thumb_key` text not null, `social_key` text, `framing` real not null default 0.5, `width` and `height` integer not null, `bytes` bigint (mode number) not null, `duration_ms` integer, `created_at` timestamp not null default now; index `session_media_session_idx` on `(session_id, position)`.
  - `type MediaItem = { id: string; kind: "photo" | "video"; position: number; url: string; thumbUrl: string; socialUrl: string | null; framing: number; width: number; height: number; bytes: number; durationMs: number | null; createdAt: Date }` in `lib/events/media.ts` (plain server module, never `"use server"`).
  - `mediaBySession(sessionIds: string[]): Promise<Map<string, MediaItem[]>>`: ordered by `position`, then `created_at`; URLs through `mediaUrl`; an empty list answers without a query.
  - `storageUsed(): Promise<number>`: the sum of `bytes`.

- [ ] **Step 1: Add the table and enum** to `schema.ts`, with the comment "An outdoor session's photos and videos, in her order (slice 1: photos). Stored on R2; the first photo is the cover."
- [ ] **Step 2: Generate** with `pnpm db:generate --name session_media`. Expected: `0011_session_media.sql` with `CREATE TYPE "public"."media_kind"`, `CREATE TABLE "session_media"`, the foreign key and the index, nothing else.
- [ ] **Step 3: Write** `lib/events/media.ts`.
- [ ] **Step 4: Run** `pnpm typecheck` and `pnpm db:check`. Expected: both pass (commit the migration first for `db:check`).
- [ ] **Step 5: Commit** `feat(media): a session's photos, in order`.

### Task 4: The actions: add, reorder, reframe, remove

**Files:**
- Create: `lib/actions/event-media.ts`, `lib/validators/media.ts`, `tests/db/media.test.ts`, `tests/db/stubs/r2.ts`
- Modify: `vitest.db.config.mts` (alias `@/lib/media/r2` to the stub, before `@`)

**Interfaces:**
- Consumes: Task 1 (`signUpload`, `readObject`, `deleteObjects`, `MediaNotConfigured`), Task 2 (`uploadProblem`, `mediaKey`, `keyRole`, `STORAGE_BYTES`), Task 3 (`sessionMedia`, `storageUsed`), `lockSession` (`lib/events/store.ts`), `isListed`, `requestSiteRebuild`.
- Produces (`"use server"`, each starting with `await requireUser()`):
  - `prepareMediaUploadAction(sessionId: string, files: UploadRequest[]): Promise<{ data?: { id: string; uploads: { role: MediaRole; key: string; url: string }[] }; error?: string; ref?: string }>`: one new uuid for all the files; each file checked by `uploadProblem`; the session must exist and be outdoor; `MediaNotConfigured` answers "Photo storage isn't set up yet."
  - `addMediaAction(sessionId: string, item: { id: string; width: number; height: number; framing: number }): Promise<Result>`: the three keys are rebuilt from `id` (`mediaKey`), never taken from the browser; each must exist (`readObject`) with a size within `MEDIA_MAX_BYTES` and the type its extension says; `bytes` is their sum; if `storageUsed() + bytes > STORAGE_BYTES`, delete them and answer "Storage is full (10 GB). Remove photos you no longer need."; otherwise, under `lockSession`, insert at `max(position) + 1`.
  - `reorderMediaAction(sessionId: string, ids: string[]): Promise<Result>`: `ids` must be exactly the session's items, or "The list changed. Reload the page and try again."; positions become 0…n-1 in one transaction.
  - `reframeMediaAction(mediaId: string, change: { framing: number; id: string }): Promise<Result>`: the new 4:5 JPEG is `mediaKey(sessionId, change.id, "social", "image/jpeg")`, checked like above; the row gets the new `social_key`, `framing` and `bytes`; the old social object is deleted after the update.
  - `removeMediaAction(mediaId: string): Promise<Result>`: the row goes first, then its objects (a storage failure is logged, not shown).
  - `type Result = { success?: true; error?: string; ref?: string; website?: RebuildOutcome }`; add, reorder and remove ask `requestSiteRebuild("a session's photos")` when `isListed(session)`, and `revalidatePath` the session's page. Reframing doesn't touch the website.
  - `tests/db/stubs/r2.ts`: the same exports as `lib/media/r2.ts`, over an in-memory `Map<string, { size: number; type: string }>` exported as `objects`, with `signUpload` returning `memory://<key>`, and a `failNextDelete()` switch.

- [ ] **Step 1: Write the failing tests** in `tests/db/media.test.ts` (reset the tables, make an outdoor session on the website, put objects in the stub's map as the browser would):
  - `a photo is added once its three files are there, at the end`: two adds give positions 0 and 1, `bytes` is the sum of the three sizes, the answer carries `website`;
  - `nothing is recorded for a file never uploaded, too big, or of another type`: missing thumb, a 9 MB social, a main whose stored type is `image/png`: each refused, no row;
  - `keys come from the id, so another session's files can't be claimed`: `prepareMediaUploadAction("s2", …)` then `addMediaAction("s1", { id })` is refused;
  - `full storage refuses, and removes what was uploaded`: with an existing row of 10 GB − 1 KB, adding is refused with "Storage is full", and the three objects are gone from the map;
  - `reordering needs the whole list`: after removing one of three items, reordering with the old three ids is refused and positions are unchanged; with the two current ids in reverse, positions are 0 and 1 swapped;
  - `reframing swaps the 4:5 photo and deletes the old one`;
  - `removing deletes the row even when storage fails`: with `failNextDelete()`, the row is gone and the answer is a success;
  - `a session that isn't outdoor, or gone, is refused`.
- [ ] **Step 2: Run** `pnpm test:db tests/db/media.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `lib/validators/media.ts` (zod: uuid ids, framing 0–1, width and height 1–10,000, at most three files) and `lib/actions/event-media.ts`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(media): add, reorder, frame and remove a session's photos`.

### Task 5: The website's data and the old photo address

**Files:**
- Modify: `lib/domain/events/rules.ts` (`SiteEvent`, `siteEvents`), `lib/domain/events/rules.test.ts`, `lib/website/site-data.ts`, `lib/events/store.ts` (`publicPhotoBySlug`), `app/api/public/v1/events/[slug]/photo/route.ts`, `lib/actions/outdoor.ts` (`getOutdoorSession`, `OutdoorSession`)

**Interfaces:**
- Consumes: Task 3 (`mediaBySession`, `storageUsed`, `MediaItem`).
- Produces:
  - `SiteEvent.media: SiteMedia[]`, with `type SiteMedia = { kind: "photo" | "video"; url: string; thumbUrl: string; width: number; height: number; durationMs?: number }`
  - `siteEvents(rows, words = new Map(), media: ReadonlyMap<string, MediaItem[]> = new Map())`: `photo` is true when the event has a photo in `media`, or the old `photoUpdatedAt`; `photoVersion` is the first photo's `createdAt` in ms, else the old one.
  - `publicPhotoBySlug(slug)` returns `{ session, cover: MediaItem | null, mime, data, updatedAt }`; the route answers `302` to `cover.url` (`Cache-Control: public, max-age=300`) when there's a cover, else the old bytes, else 404, for sessions the website shows only.
  - `OutdoorSession` gains `media: MediaItem[]` and `storageUsed: number` (Task 8 removes `hasPhoto`, `photoVersion` and `uploadOutdoorPhotoAction` with the old section, so every commit builds).

- [ ] **Step 1: Write the failing tests** in `rules.test.ts`:
  - `sends the event's media in her order`: two photos map to `{ kind, url, thumbUrl, width, height }` in position order, without `bytes`, keys or `socialUrl`;
  - `the first photo is the cover`: `photo: true`, `photoVersion` equals its `createdAt`;
  - `an event with neither keeps no cover`: `photo: false`, `photoVersion: null`, `media: []`;
  - `a hidden event carries nothing`: an event with `onWebsite` off and media isn't in the list.
- [ ] **Step 2: Run** `pnpm vitest run lib/domain/events/rules.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the changes listed above. `loadSitePayload` reads `mediaBySession` with the words.
- [ ] **Step 4: Run** `pnpm vitest run lib/domain/events/rules.test.ts` and `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(media): the website gets each event's photos`.

### Task 6: The caption

**Files:**
- Create: `lib/domain/social/caption.ts`, `lib/domain/social/caption.test.ts`, `lib/validators/social.ts`, `lib/validators/social.test.ts`

**Interfaces:**
- Produces:
  - `type CaptionSession = { title: string; titleEn: string | null; descriptionFr: string; descriptionEn: string | null; startsAt: Date; endsAt: Date; placeName: string; price: number; capacity: number | null; slug: string }`
  - `DEFAULT_HASHTAGS = "#yoga #marrakech #yogamarrakech #jnaninyoga"`
  - `eventWhen(startsAt: Date, endsAt: Date, lang: "fr" | "en"): string`: the website's `eventWhen` (`src/content/events.ts`), in `STUDIO_TIME_ZONE`
  - `eventCaption(session: CaptionSession, options: { network: "instagram" | "facebook"; hashtags: string; siteUrl: string }): string`
  - in `lib/validators/social.ts` (slice 3 adds the post's zod schema there): `INSTAGRAM_CAPTION_MAX = 2200`, `INSTAGRAM_HASHTAGS_MAX = 30`, `captionProblem(text: string, network: "instagram" | "facebook"): string | null`: Instagram over 2,200 characters ("Instagram takes 2,200 characters at most: 2,341 here.") or over 30 hashtags ("Instagram takes 30 hashtags at most: 31 here.").

- [ ] **Step 1: Write the failing tests.** With `startsAt` 2026-06-27T07:00:00Z, `endsAt` 09:00Z (a Saturday, 8h–10h in Marrakech; a date every time-zone version agrees on), price 350, capacity 12, the Agafay title, place and descriptions from the spec, the Instagram caption is exactly:

  ```text
  Yoga au lever du soleil à l'Agafay
  Samedi 27 juin, 8h – 10h
  📍 Désert d'Agafay
  350 Dh par personne · places limitées

  Deux heures de yoga doux face aux dunes de pierre de l'Agafay, au lever du soleil. Thé à la menthe offert après la séance. Tapis fournis.

  Réservation : lien en bio.

  —

  Sunrise yoga in the Agafay desert
  Saturday 27 June, 8:00 – 10:00
  350 Dh per person · limited places

  Two hours of gentle yoga facing the Agafay's stone dunes at sunrise. Mint tea after the session. Mats provided.

  Booking: link in bio.

  #yoga #marrakech #yogamarrakech #jnaninyoga
  ```

  and also:
  - Facebook puts `Réservation : https://jnaninyoga.com/evenements/lever-agafay/` and `Booking: https://jnaninyoga.com/en/events/lever-agafay/` in place of "lien en bio" / "link in bio";
  - without English title and description, it stops after the French booking line and the hashtags follow it;
  - without a limit, the price line is `350 Dh par personne`; at price 0, `Gratuit` / `Free`;
  - a session over two days reads `Du samedi 27 juin, 8h, au dimanche 28 juin, 17h`;
  - (`social.test.ts`) `captionProblem` is null at 2,200 characters, a sentence at 2,201, and a sentence at 31 hashtags; Facebook has no limit.
- [ ] **Step 2: Run** `pnpm vitest run lib/domain/social/caption.test.ts lib/validators/social.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** `caption.ts` and `social.ts`. A price with cents writes `350,50 Dh` in French and `350.50 Dh` in English.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(social): the caption, drafted from the session`.

### Task 7: In her browser: the three files, the upload and saving them

**Files:**
- Create: `lib/media/browser.ts`, `lib/media/browser.test.ts`

**Interfaces:**
- Consumes: `resizePhoto`/`encodePhoto` (`lib/utils/photo.ts`), Task 2 (`cropRect`, `socialSize`, `INSTAGRAM_ASPECT`).
- Produces (browser only; no server import):
  - `makePhotoFiles(file: File, framing = 0.5): Promise<{ main: Blob; thumb: Blob; social: Blob; width: number; height: number }>`: main 1600 px (WebP, or JPEG on an iPhone), thumb 600 px, social the 4:5 JPEG from `cropRect` and `socialSize` of the 1600 px version.
  - `makeSocialFromUrl(url: string, framing: number): Promise<Blob>`: loads the stored photo with `crossOrigin = "anonymous"` and makes the 4:5 JPEG.
  - `putFile(url: string, blob: Blob, onProgress?: (fraction: number) => void): Promise<void>`: an `XMLHttpRequest` PUT with `Content-Type`, rejecting on a non-2xx.
  - `saveFiles(files: File[], share = navigator): Promise<"shared" | "downloaded" | "cancelled">`: `navigator.share({ files })` when `canShare({ files })`; otherwise one `<a download>` per file; an `AbortError` is `"cancelled"`.
  - `savedName(slug: string, index: number, network: "instagram" | "facebook", type: string): string`: `jnaninyoga-<slug>-1-instagram.jpg`.

- [ ] **Step 1: Write the failing tests** (Vitest, node): `savedName("lever-agafay", 0, "instagram", "image/jpeg")` is `jnaninyoga-lever-agafay-1-instagram.jpg`, with `.webp` for a WebP; `saveFiles` with a fake navigator that can share calls `share` once with every file and answers `"shared"`, and answers `"cancelled"` when `share` rejects with an `AbortError`.
- [ ] **Step 2: Run** `pnpm vitest run lib/media/browser.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `browser.ts`. The canvas work is checked in the browser in Task 10.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(media): make, upload and save photos in her browser`.

### Task 8: The Photos section on the session's page

**Files:**
- Create: `components/events/event-media.tsx`, `components/events/photo-framing.tsx`
- Delete: `components/events/event-photo.tsx`, `uploadOutdoorPhotoAction` and `OutdoorSession`'s `hasPhoto` and `photoVersion` (`lib/actions/outdoor.ts`)
- Modify: `app/(dashboard)/schedule/outdoor/[eventId]/page.tsx`

**Interfaces:**
- Consumes: Tasks 4 (actions), 5 (`OutdoorSession.media`, `storageUsed`), 7 (`makePhotoFiles`, `makeSocialFromUrl`, `putFile`), 2 (`storageLine`, `cropRect`).
- Produces: `EventMedia({ sessionId, items, storageUsed, cancelled }: { sessionId: string; items: MediaItem[]; storageUsed: number; cancelled: boolean })`.

- [ ] **Step 1: The section** (`DocumentSection`, id `media`, title "Photos", aside: **Add photos**, a multiple file input, `accept="image/*"`). One framed container:
  - an empty state ("No photos yet. The first one is the cover on the website and on Instagram.");
  - a vertical `Reorder.Group` (`motion/react`): each row has a 72 px thumbnail, "Cover" on the first photo, a drag handle (`dragListener={false}`, `useDragControls`), and a ⋮ menu: Move up, Move down, Frame for Instagram, Remove (`useConfirm`: "Remove this photo? It leaves the website too."). A drop saves the order with `reorderMediaAction`; a refusal puts the old order back and shows the error.
  - while adding, one line per file: "Adding 2 of 5…" with its progress, then `notify.success`.
  - under the list, the storage line (`storageLine`; amber at `warn`; at `full`, Add is disabled with the reason), and "Everything added here is public: anyone with its link can see it."
  - Adding: for each file, in order: `makePhotoFiles`, `prepareMediaUploadAction`, three `putFile`, `addMediaAction`; an unreadable file says "This photo can't be read. Try a JPEG." and the next one goes on. `notifyWebsite(result.website)` once at the end.
- [ ] **Step 2: Framing** (`photo-framing.tsx`) in a `FormSheet` titled "Frame for Instagram": the photo with the 4:5 frame over it (outside dimmed), dragged along its free side, and a range input labelled "Position" for keyboards; **Save** makes the JPEG (`makeSocialFromUrl`), prepares one social upload, puts it and calls `reframeMediaAction`.
- [ ] **Step 3: The page.** The form takes the full width; after it come "Photos" (`EventMedia`) and "Instagram & Facebook" (Task 9), then Participants' words. Delete `event-photo.tsx`.
- [ ] **Step 4: Run** `pnpm typecheck` and `npx eslint --fix` on the changed files. Expected: clean.
- [ ] **Step 5: Commit** `feat(media): several photos on a session's page, in her order and framed`.

### Task 9: The share kit

**Files:**
- Create: `components/events/share-kit.tsx`
- Modify: `app/(dashboard)/schedule/outdoor/[eventId]/page.tsx`

**Interfaces:**
- Consumes: Tasks 6 (`eventCaption`, `DEFAULT_HASHTAGS`, and `captionProblem` from `lib/validators/social.ts`), 7 (`saveFiles`, `savedName`), 2 (`MAX_PICKED`).
- Produces: `ShareKit({ session, items }: { session: CaptionSession & { listed: boolean }; items: MediaItem[] })`; the page builds `session` from the `OutdoorSession`.

- [ ] **Step 1: The section** (`DocumentSection`, id `share`, title "Instagram & Facebook"), in one framed container:
  - not on the website: "Once this session is on the website, you can share it."; no photos: "Add a photo first.";
  - an Instagram | Facebook choice; each keeps its own caption, drafted by `eventCaption` with `siteUrl` `NEXT_PUBLIC_WEBSITE_URL` and `DEFAULT_HASHTAGS`, edited freely;
  - the picked photos as a row of thumbnails, all ticked in her order up to `MAX_PICKED`, a tap unticks;
  - the caption in a textarea with its count for Instagram ("1,234 / 2,200") and `captionProblem` under it in amber;
  - **Copy caption** (`navigator.clipboard.writeText`, then "Caption copied") and **Save photos** (Instagram: the 4:5 JPEGs; Facebook: the photos as the website shows them), through `saveFiles` with `savedName`;
  - one line: "Copy the caption and save the photos, then post them from Instagram or Facebook."
- [ ] **Step 2: Run** `pnpm typecheck` and `npx eslint --fix` on the file. Expected: clean.
- [ ] **Step 3: Commit** `feat(social): copy the caption and save the photos`.

### Task 10: Checked in the browser, documented

**Files:**
- Modify: `app/dev/playground/events-demo.tsx` (the two sections with sample items and every state), `AGENTS.md` (Outdoor events: `session_media`, R2, the share kit; Public API: `/site` carries `media`, the old photo route redirects), `docs/specs/instagram-and-facebook-posts.md` (status: slice 1 built, with this plan's rulings)

- [ ] **Step 1: The playground** shows: empty, three photos, storage at `warn` and `full`, adding in progress; the share kit not on the website, with no photo, and ready, for both networks.
- [ ] **Step 2: In Chrome, at 320, 390 and 1280 px,** on `/dev/playground` and on a real local session with the MinIO stand-in: add three photos (a landscape, a portrait, a square), reorder by handle and by menu, frame one, remove one, copy the caption, save the photos; no sideways scroll, no console error; reduced motion respected. The objects appear in the bucket with the planned keys, and a removed item's objects are gone.
- [ ] **Step 3: Run the whole suite:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:db`, `pnpm db:check`, `pnpm build` (one at a time with the dev server stopped). Expected: all pass.
- [ ] **Step 4: Commit** `docs: event photos on R2 and the share kit`.

### Task 11: The website shows the photos (`jnaninyoga/jnaninyoga`, its own PR)

**Files (website repo, from `origin/main` in its own worktree):**
- Modify: `src/content/events.ts` (`SiteEvent.media?: SiteMedia[]`), the event page's view (`src/views/EventsViews.tsx`), `public/_headers` (CSP `img-src` gains `https://media.jnaninyoga.com`)

- [ ] **Step 1:** `SiteEvent` reads `media` when present; without it the site works as today. `photoUrl(e)` prefers the first photo's `url`.
- [ ] **Step 2:** On the event's page, the photos after the first follow the description as a gallery in her order: `thumbUrl` in the grid with `width`/`height` set (no layout shift), `url` when opened full size, keyboard and reduced motion respected, following `DESIGN.md`. Lists and the marquee keep the cover only.
- [ ] **Step 3:** `npm run lint`, `npm run typecheck`, `npm run build` with a `live.json` holding an event with three photos; check the page at 390 and 1280 px.
- [ ] **Step 4:** Commit `feat(events): each outing's photos, from the dashboard`; its PR ships before the dashboard's (final review: the live site's CSP would block covers on R2).
