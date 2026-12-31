# WhatsApp attachments: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a WhatsApp message can carry one photo, one video or one PDF, picked in New message, previewed as it arrives, and sent to the whole list.

**Architecture:** her browser prepares the file and sends it to the dashboard in 2 MB parts, kept in Postgres. When all parts are in, the server checks what the bytes really are, uploads the file once to Meta and keeps Meta's media id. A wording is reviewed with the *kind* of its header and this file as the example; each message then carries the media id. A daily pass deletes files after 30 days, as Meta does.

**Tech stack:** as the main plan. No new dependency.

**Spec:** [docs/specs/whatsapp-messages.md](../../specs/whatsapp-messages.md), slice 3. This plan replaces its storage: **Postgres and Meta's media upload instead of Cloudflare R2.** R2 has no bucket yet and would block this on an account to set up. Nothing here needs a public link: Meta takes the file directly, which also keeps an attachment meant for clients off the open web. Instagram still needs R2, because it only fetches from public links.

## Global constraints

- Those of [the main plan](2026-12-10-whatsapp-messages.md).
- Vercel caps a request body at 4.5 MB: a part is at most 2 MB (`PART_BYTES = 2_097_152`).
- One attachment per message. At most 16 MB, whatever the kind. A photo becomes a JPEG of at most 2048 px in her browser.
- A video goes as it is (owner, 2026-11-19: no conversion). WhatsApp takes MP4 with H.264 and AAC, one sound track at most. Anything else is refused before the upload, with a way out.
- Uploads use route handlers, not server actions: Next runs a page's actions one after another, so a 16 MB upload would freeze the client picker.

## Review focus

1. **A file whose name or type lies** (a HEIC named `.jpg`, a MOV named `.mp4`): decided on its bytes, in the browser and again on the server. Task A1, A3.
2. **A part lost or sent twice on a bad connection:** each part can be sent again; the file only exists once every byte is there. Task A3.
3. **The same words with a photo, then without:** two wordings for Meta, never mixed up. Task A1.
4. **A message approved after the media id expired, or after the number changed:** the file is uploaded again from our copy. Task A3.
5. **She removes or changes the attachment while it uploads:** the old upload stops, and Send waits for the new one. Task A4.

---

### Task A1: What can be attached

**Files:** Create `lib/domain/whatsapp/attachment.ts` + test. Modify `lib/domain/whatsapp/wording.ts` + test, `lib/utils/photo.ts` + test.

**Produces:**

```ts
export type AttachmentKind = "image" | "video" | "document";
export const MAX_FILE_BYTES = 16 * 1024 * 1024;
export const PART_BYTES = 2 * 1024 * 1024;
export type AttachmentProblem = "empty" | "too_big" | "video_too_big" | "video_format" | "unknown";
export const ATTACHMENT_PROBLEM: Record<AttachmentProblem, string>;
export function inspectFile(bytes: Uint8Array): { kind: AttachmentKind; mime: "image/jpeg" | "image/png" | "video/mp4" | "application/pdf" } | { problem: AttachmentProblem };
export function fileName(raw: string, kind: AttachmentKind): string; // what a client sees on a PDF: no path, no control character, right extension, 100 characters
export function partsOf(size: number): number;
// wording.ts: templateFingerprint takes `header?: AttachmentKind`; without one the hash is what it was
// photo.ts: resizePhoto(file, longSide?, format: "web" | "jpeg" = "web"); "jpeg" fills transparency with white
```

- [ ] Tests first: JPEG, PNG, PDF and MP4 by their bytes; MP4 with `avc1`+`mp4a` or no sound passes; `hvc1`, two sound tracks, a `qt  ` brand or a missing `moov` is `video_format`; a truncated or hostile box size never loops or throws; over 16 MB is `video_too_big` for a video and `too_big` otherwise; HEIC, GIF and text are `unknown`.

### Task A2: Storage and Meta

**Files:** Modify `services/database/schema.ts` (migration `0009`), `services/meta/graph.ts`, `services/whatsapp/templates.ts`, `services/whatsapp/messages.ts` + tests. Create `services/whatsapp/media.ts` + test.

- `whatsapp_files`: `id` uuid (made in the browser), `kind` enum `whatsapp_file_kind`, `mime`, `name`, `size`, `thumb` bytea null, `media_id`, `media_phone_id`, `media_at`, `created_at`. A row means the file is complete and checked.
- `whatsapp_file_parts`: primary key (`file_id`, `part`), `data`, `created_at`. No foreign key: parts arrive first.
- `whatsapp_templates.header` (the kind, null for none) and `.file_id` (the example Meta reviews); `whatsapp_sends.file_id`; both `on delete set null`.

```ts
export function uploadMedia(creds: WaCredentials, file: { bytes: Buffer; mime: string; name: string }, deps?): Promise<{ mediaId: string }>; // POST /{phone}/media, multipart
export function uploadSample(token: string, file, deps?): Promise<{ handle: string }>; // POST /{app}/uploads, then the bytes with `Authorization: OAuth` and `file_offset: 0`
// createTemplate: draft.header?: { kind: AttachmentKind; handle: string } → first component { type: "HEADER", format, example: { header_handle: [handle] } }
// sendTemplate: message.header?: { kind; mediaId; name } → first component { type: "header", parameters: [{ type: kind, [kind]: { id, filename? } }] }
```

- [ ] Tests first, with a fake `fetch`, on those exact shapes. The timeout for bytes is 60 s.

### Task A3: From her phone to every client

**Files:** Create `lib/whatsapp/files.ts`, `app/api/whatsapp/files/[id]/route.ts`. Modify `lib/whatsapp/templates.ts`, `lib/whatsapp/send.ts`, `lib/actions/whatsapp/messages.ts`, `lib/validators/whatsapp.ts`.

```ts
savePart(fileId, part, bytes); finishFile(fileId, { name, size, thumb }, connection, deps); // checks the bytes, uploads to Meta, stores the row
mediaFor(connection, file, deps): Promise<string>; // the media id, uploaded again when it's over 25 days old or from another number
dropOldFiles(now); // parts over 30 days, files never sent and half uploads over a day
```

- Route: `PUT ?part=n` (raw bytes), `POST` (finish, JSON), `GET` (the thumbnail, private). All start with `requireUser()`.
- `ensureTemplate(conn, { body, language, file })`; `sendWhatsappAction` takes `fileId`; `Composer.start`, `SendSummary` and `SendDetail` get `file: { id, kind, name, size, hasThumb } | null`; **Use again** keeps a file that's still there.
- `deliverSend` gets the media id once per run, before claiming phones. If our copy is gone too, the phones left fail with "The attachment is no longer kept. Send a new message with it."
- [ ] Harness `t20`: parts out of order and twice; a missing part; bytes that aren't what they claim; one upload to Meta for many phones; an expired media id; the sample goes with a new wording only; cleaning.

### Task A4: New message, and what she sees after

**Files:** Create `components/whatsapp/attachment-field.tsx`, `components/whatsapp/upload.ts`, `components/whatsapp/attachment-view.tsx`. Modify the composer, the bubble, the list, the message's page, `api.ts`, the playground demo.

- Under the message: **Add a photo, video or PDF**. Picked: its picture or icon, name, size, progress, and **Remove**. A refused file says why where she picked it, and her words stay.
- The preview and the message's page show the attachment where WhatsApp puts it, above the text.
- The list shows its icon before her words.
- Send waits for the upload: "Uploading…".
- [ ] Browser checks at 320, 390 and 1280 px, in Chrome and WebKit: pick each kind, refuse a HEVC video, remove during the upload, lose the connection once, send.

### Task A5: Proof with Meta, docs

- [ ] A real photo and a real PDF through the form to the test number, once Meta approves their wordings.
- [ ] `AGENTS.md`, the spec (storage, status, spike results), the ledger. Full checks and a build.
