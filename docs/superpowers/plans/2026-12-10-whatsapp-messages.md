# WhatsApp messages to client lists: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ouarda writes one WhatsApp message with tap-to-insert fields and sends it, from the dashboard, to a list of clients who agreed, one message per phone. She sees per phone whether it was delivered and read.

**Architecture:**
- **Pure rules** (fields, text, consent, audience, delivery) live in `lib/domain/whatsapp/`.
- **Meta's Graph API** is called with plain `fetch`:
  - `services/meta/graph.ts` is shared with the coming Instagram work;
  - `services/whatsapp/` covers templates, messages and the webhook.
- **The server orchestration** is in `lib/whatsapp/`, as plain modules: the connection, templates, the send engine and webhook events.
- **The server actions** are in `lib/actions/whatsapp/`.
- **The webhook** is `app/api/whatsapp/webhook`.
- **Sending:** a send waits for Meta to approve its wording, then goes out in `after()`. The daily cron sweeps up anything left over.

**Tech stack:** Next.js 16 App Router, React 19, TypeScript 6, Drizzle on postgres.js, Vitest, Tailwind v4, `node:crypto`. No new dependency.

**Spec:** [docs/specs/whatsapp-messages.md](../../specs/whatsapp-messages.md). Read it with this plan. Read [AGENTS.md](../../../AGENTS.md) before any code.

**Scope:** spec slices 1 (agreement and connection) and 2 (messages, text only), as two PRs, plus Task 0 (the spike) and Task 18 (Embedded Signup, blocked on the spike). Slice 3 (attachments) needs the R2 work from the Instagram spec and gets its own plan.

## Global constraints

- Every server action starts with `await requireUser()`. Helpers live in plain modules, never in `"use server"` files.
- Unexpected failures: `logServerError(scope, error)` → `{ error, ref }`; the client shows `notifyActionError`. Never log a token or a client's phone.
- Format with `npx eslint --fix <files>` (tabs). Never run Prettier. Conditional JSX uses ternaries.
- Studio days come from `lib/utils/time.ts` (`studioDateString`, `addDays`). Never hard-code the offset. Tests use June 2026 dates.
- One migration for every table in this plan, generated with `pnpm db:generate` and applied to `jnanin-pg-dev` with `DATABASE_URL=postgres://postgres:dev@localhost:54329/jnanin pnpm db:migrate`. Never migrate production from this plan; the owner's go-ahead comes at PR time. `main` already has `0007_participant_words`, so this one is `0008`. If `main` has gained a `0008_*` by then, regenerate.
- The repo is public. Real phone numbers, tokens and Meta ids never go in a commit. The developer's test numbers go only in `.env.local` (`WHATSAPP_TEST_RECIPIENTS`).
- **Sending lock:** outside Vercel production (`process.env.VERCEL_ENV !== "production"`), nothing is sent to a phone missing from `WHATSAPP_TEST_RECIPIENTS`. `NODE_ENV` is not enough: a local `pnpm build && pnpm start` runs as production.
- UI copy is in English (her dashboard). Message copy (footer, buttons, auto-reply) is in the template's language and fixed by this plan.
- Run heavy tools one at a time: dev server, `tsc`, full lint, Playwright. Stop the dev server before `pnpm build`.

## Review focus

1. **Two clients on one phone, written two ways** ("06 61 28 64 64" and "+212661286464"). Expected: one message and one consent. Pinned in Task 8, Task 9 and Task 12.
2. **A webhook arriving twice, out of order, or before the `wamid` is stored.** Expected: the status never goes backwards, and an unknown `wamid` is ignored without error. Pinned in Task 4 and Task 8.
3. **A send whose function dies midway.** Expected: no phone gets it twice. Rows stuck in `sending` for more than 10 minutes become `failed` ("Not confirmed"), never re-sent. Pinned in Task 14.
4. **A client's phone or consent changing between the preview and Send.** Expected: the server regroups and refuses, rather than sending to someone left out. Pinned in Task 15.
5. **The connection lapsing mid-send (Meta error 190).** Expected: the connection is marked lapsed, unsent rows go back to `queued`, and she's told to reconnect. Resume finishes the send after reconnecting. Pinned in Task 14.

---

## PR 0 (no code): the spike

### Task 0: Prove Meta's side

The developer does this in their browser, on a **test Meta app in their own Business portfolio**. Claude in Chrome can drive it, and it doesn't wait for Ouarda. The webhook checks need Task 8 deployed to a preview, or running locally behind a `cloudflared` tunnel.

- [ ] **Create the test app:** at developers.facebook.com, app type Business, add the **WhatsApp** product. Note the test number's `phone_number_id` and the `waba_id` in `.env.local` (never in a commit).
- [ ] **Add a test recipient:** add the developer's personal WhatsApp number as a recipient of the test number (API Setup → To), and verify it by code.
- [ ] **Create a system user token:** create a System User with `whatsapp_business_management` and `whatsapp_business_messaging`, and generate a never-expiring token.
- [ ] **Create a template** through the Graph API Explorer, `POST /{waba_id}/message_templates`, with the body Task 5 builds (named fields, footer, Stop quick reply). Note the review time and the category Meta gave it.
- [ ] **Send it** to the personal number. Then tap **Stop**, and write "stop", and note both webhook payloads.
- [ ] **Check the messaging limit:** `GET /{phone_number_id}?fields=messaging_limit_tier,display_phone_number,verified_name`. Note what it returns.
- [ ] **Coexistence:** configure Embedded Signup (Facebook Login for Business configuration, WhatsApp, `featureType: "whatsapp_business_app_onboarding"`), and run it with the developer's WhatsApp Business number. Warn the developer first that the phone's broadcast lists become read-only and linked devices unlink. Record whether Meta lets a non-Tech-Provider app do this, and what it asks for if not.
- [ ] **Record the outcome** in the spec's section 0 as a "Spike outcome (date)" list, with no ids or numbers. Commit only that spec change.

---

## PR 1: Agreement and connection (spec slice 1)

### Task 1: Tables and migration

**Files:**
- Modify: `services/database/schema.ts` (append after `pushSubscriptions`, with relations)
- Create: `services/database/migrations/0008_whatsapp.sql` (generated) and its `meta/` snapshot

**Interfaces:**
- Produces these Drizzle tables and inferred types: `whatsappPhones`/`WhatsappPhone`, `whatsappConnection`/`WhatsappConnectionRow`, `whatsappTemplates`/`WhatsappTemplate`, `whatsappSends`/`WhatsappSend`, `whatsappMessages`/`WhatsappMessage`, `clientLists`/`ClientList`.
- Produces these enum value sets, used everywhere:

```ts
export const whatsappOkHowEnum = pgEnum("whatsapp_ok_how", ["in_person", "whatsapp", "form"]);
export const whatsappModeEnum = pgEnum("whatsapp_mode", ["own_number", "second_number"]);
export const whatsappLanguageEnum = pgEnum("whatsapp_language", ["fr", "en", "ar"]);
export const whatsappTemplateStatusEnum = pgEnum("whatsapp_template_status", ["pending", "approved", "rejected", "paused", "disabled"]);
export const whatsappCategoryEnum = pgEnum("whatsapp_category", ["marketing", "utility", "authentication"]);
export const whatsappSendStatusEnum = pgEnum("whatsapp_send_status", ["waiting_approval", "sending", "sent", "refused", "cancelled"]);
export const whatsappMessageStatusEnum = pgEnum("whatsapp_message_status", ["queued", "sending", "sent", "delivered", "read", "failed", "held_back"]);
```

`sending` on a message is an addition to the spec. It marks a row claimed by a worker, so a crash can't lead to a resend (Review focus 3). The spec's template `header` column and the send's `attachment_*` columns are left out until slice 3, which adds them in its own migration; this plan only sends text.

Columns, with names as in the spec section 1:

| Table | Columns |
| --- | --- |
| `whatsapp_phones` | `phone_key` text pk · `ok_at` timestamp · `ok_how` whatsapp_ok_how · `stop_at` timestamp · `auto_reply_at` timestamp (last automatic answer, second number) · `updated_at` timestamp not null default now |
| `whatsapp_connection` | `id` text pk default `'whatsapp'` · `mode` not null · `waba_id`, `phone_number_id`, `display_phone`, `display_name` text not null · `token` text not null (sealed) · `reply_phone` text · `connected_by` text → `users.id` set null · `connected_at` not null default now · `checked_at`, `broken_at` timestamp |
| `whatsapp_templates` | `id` uuid pk · `body` text not null · `language` not null · `fingerprint` text not null unique · `meta_name` text not null unique · `meta_id` text unique · `category` · `status` not null default `'pending'` · `rejected_reason` text · `created_at` not null default now · `decided_at` timestamp |
| `whatsapp_sends` | `id` uuid pk · `template_id` uuid not null → templates (restrict) · `text` text not null · `status` not null · `refused_reason` text · `created_by` text → `users.id` set null · `created_at` not null default now · `sent_at` timestamp |
| `whatsapp_messages` | `id` uuid pk · `send_id` uuid not null → sends (cascade) · `phone_key` text not null · `phone` text not null · `client_id` uuid → clients (set null) · `client_ids` uuid[] not null · `fields` jsonb not null · `wamid` text unique · `status` not null default `'queued'` · `error_code` integer · `error` text · `updated_at` not null default now |
| `client_lists` | `id` uuid pk · `name` text not null · `client_ids` uuid[] not null default `'{}'` · `created_at`, `updated_at` not null default now |

Indexes: unique `(send_id, phone_key)` on `whatsapp_messages`; index `(send_id, status)` on `whatsapp_messages`; index `(status)` on `whatsapp_sends`.

- [ ] **Step 1:** Add the enums, tables and relations above. Relations: `whatsappSends` → one template, many messages; `whatsappMessages` → one send.
- [ ] **Step 2:** Run `pnpm db:generate --name whatsapp`. Expected: a new `0008_whatsapp.sql` creating 7 enums and 6 tables. Read it: no `DROP`, no change to existing tables.
- [ ] **Step 3:** Apply it to the container: `DATABASE_URL=postgres://postgres:dev@localhost:54329/jnanin pnpm db:migrate`. Expected: success. Then `DATABASE_URL=postgres://postgres:dev@localhost:54329/jnanin pnpm db:check` reports no drift.
- [ ] **Step 4:** Run `pnpm typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): tables for consent, connection, templates and sends`.

### Task 2: Sealed tokens

**Files:**
- Create: `lib/crypto/token.ts`, `lib/crypto/token.test.ts`

**Interfaces:**
- Produces `sealToken(plain: string, keyBase64?: string): string` and `openToken(sealed: string, keyBase64?: string): string`. The key defaults to `process.env.META_TOKEN_KEY` (32 bytes, base64). The format is `v1:<iv>:<tag>:<ciphertext>`, base64url, AES-256-GCM with a 12-byte random IV.

- [ ] **Step 1: Write the failing tests**

```ts
const KEY = Buffer.alloc(32, 7).toString("base64");
test("round trip", () => expect(openToken(sealToken("EAAG-secret", KEY), KEY)).toBe("EAAG-secret"));
test("random IV: same input seals differently", () => expect(sealToken("x", KEY)).not.toBe(sealToken("x", KEY)));
test("sealed text never contains the token", () => expect(sealToken("EAAG-secret", KEY)).not.toContain("EAAG"));
test("tampered ciphertext is refused", () => {
	const [v, iv, tag, data] = sealToken("EAAG-secret", KEY).split(":");
	const flipped = data.slice(0, -2) + (data.at(-2) === "A" ? "B" : "A") + data.at(-1);
	expect(() => openToken([v, iv, tag, flipped].join(":"), KEY)).toThrow();
});
test("wrong key is refused", () => expect(() => openToken(sealToken("x", KEY), Buffer.alloc(32, 8).toString("base64"))).toThrow());
test("missing or short key is refused", () => expect(() => sealToken("x", Buffer.alloc(16).toString("base64"))).toThrow(/META_TOKEN_KEY/));
```

- [ ] **Step 2:** Run `pnpm vitest run lib/crypto/token.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with `createCipheriv("aes-256-gcm")` and `getAuthTag`/`setAuthTag`. Error messages name `META_TOKEN_KEY` and never echo input.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(meta): seal Meta tokens with AES-256-GCM`.

### Task 3: The Graph helper (shared with Instagram)

**Files:**
- Create: `services/meta/graph.ts`, `services/meta/graph.test.ts`

**Interfaces:**
- Produces:

```ts
export const GRAPH_VERSION: string; // "v27.0", the current version on 2026-12-21
export type GraphErrorKind = "lapsed" | "permission" | "refused" | "limit" | "blocked" | "unavailable" | "unknown";
export class GraphError extends Error { kind: GraphErrorKind; code?: number; subcode?: number }
export type GraphOptions = {
	token: string; method?: "GET" | "POST" | "DELETE"; query?: Record<string, string>; body?: unknown;
	fetch?: typeof fetch; timeoutMs?: number /* default 10_000 */; appSecret?: string /* default META_APP_SECRET */;
};
export function appSecretProof(token: string, appSecret: string): string; // HMAC-SHA256(token) keyed by the secret, hex
export function graphErrorKind(code?: number, subcode?: number): GraphErrorKind;
export async function graph<T>(path: string, options: GraphOptions): Promise<T>;
```

`graph` sends the token in an `Authorization: Bearer` header, never in the URL, and adds `appsecret_proof` to the query. A JSON body goes with `Content-Type: application/json`. On a non-2xx answer or `{ error }`, it throws `GraphError` with Meta's `error.message`. On abort or network failure, it throws kind `unavailable`.

Error kinds:

| Kind | Meta error codes |
| --- | --- |
| `lapsed` | 190 |
| `permission` | 10, 200–299 |
| `limit` | 4, 17, 32, 613, 80007, 130429, 131048, 131056 |
| `blocked` | 368, 131031 |
| `unavailable` | 1, 2, 131000, 131016, timeout |
| `refused` | 100, 132000–132999, 131008, 131009 |
| `unknown` | everything else |

- [ ] **Step 1: Write the failing tests** (fake `fetch` capturing the request):
  - the URL is `https://graph.facebook.com/${GRAPH_VERSION}/123/messages`, with `appsecret_proof` equal to `appSecretProof("tok", "sec")`;
  - the `Authorization` header is `Bearer tok`, and the URL doesn't contain `tok`;
  - `{ error: { code: 190, message: "Error validating access token" } }` → `GraphError` with kind `lapsed`, and `String(error)` doesn't contain `tok`;
  - a fetch that never resolves, with `timeoutMs: 5` → kind `unavailable`;
  - `graphErrorKind` matches the table above for 190, 200, 4, 368, 1, 132001, 999.
- [ ] **Step 2:** Run `pnpm vitest run services/meta/graph.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement as specified, using `AbortSignal.timeout(timeoutMs)`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(meta): Graph API helper with appsecret_proof, timeouts and error kinds`.

### Task 4: Consent and delivery rules

**Files:**
- Create: `lib/domain/whatsapp/consent.ts`, `lib/domain/whatsapp/delivery.ts`, and a `.test.ts` beside each

**Interfaces:**
- Produces in `consent.ts`:

```ts
export type ConsentState = "agreed" | "stopped" | "not_asked";
export function consentState(row: { okAt: Date | null; stopAt: Date | null } | undefined): ConsentState;
export function isStopWord(text: string): boolean;
```

  - A `stopAt` on or after `okAt` wins.
  - `isStopWord` trims, lowercases, strips accents, punctuation and emoji, then matches the whole text against `stop`, `arret`, `arreter`, `desabonner`, `unsubscribe`, `توقف`, `ايقاف`, `إيقاف`.
- Produces in `delivery.ts`:

```ts
export type MessageStatus = "queued" | "sending" | "sent" | "delivered" | "read" | "failed" | "held_back";
export function advanceStatus(current: MessageStatus, incoming: "sent" | "delivered" | "read" | "failed" | "held_back"): MessageStatus | null; // null = no change
export function messageFailure(code: number | undefined): { status: "failed" | "held_back"; reason: string; stopsPhone: boolean };
export function templateRefusal(reason: string | null | undefined): string;
```

  - Ranks: queued 0, sending 1, sent 2, delivered 3, read 4. A forward status applies only when its rank is higher. `failed`/`held_back` apply only from rank ≤ 2. Nothing leaves `failed`/`held_back`.
  - `messageFailure`:

    | Code | Status | Reason | `stopsPhone` |
    | --- | --- | --- | --- |
    | 131049, 130472 | `held_back` | "WhatsApp held it back: this person already gets many business messages. Not charged." | |
    | 131050 | `failed` | "They turned off marketing messages from the studio." | yes |
    | 131026 | `failed` | "This number isn't on WhatsApp, or can't receive it." | |
    | 131056 | `failed` | "Too many messages to this number just now." | |
    | 132000–132999 | `failed` | "WhatsApp refused the wording or a field." | |
    | anything else | `failed` | "WhatsApp couldn't deliver it (code N)." (N = the code, or "unknown") | |

  - `templateRefusal`:

    | Meta reason | Her words |
    | --- | --- |
    | `INVALID_FORMAT` | "WhatsApp found the format wrong: check the text doesn't start or end with a field." |
    | `TAG_CONTENT_MISMATCH` | "The text doesn't match the language you picked." |
    | `ABUSIVE_CONTENT`, `SCAM` | "WhatsApp judged the content against its rules." |
    | `INCORRECT_CATEGORY` | "WhatsApp classed it differently and refused it." |
    | anything else | "WhatsApp refused this wording." |

- [ ] **Step 1: Write the failing tests:**
  - `consentState(undefined)` → `not_asked`;
  - `{okAt: June 1, stopAt: null}` → `agreed`;
  - `{okAt: June 1, stopAt: June 2}` → `stopped`;
  - `{okAt: June 3, stopAt: June 2}` → `agreed`;
  - `isStopWord`: `" STOP! "`, `"Arrêter"`, `"توقف"` → true; `"stop the 5pm class?"`, `"merci"` → false;
  - `advanceStatus`: `("read","delivered")` → null; `("sent","read")` → `read`; `("delivered","failed")` → null; `("sending","failed")` → `failed`; `("failed","delivered")` → null;
  - `messageFailure(131049).status` → `held_back`; `messageFailure(131050).stopsPhone` → true; `messageFailure(undefined).reason` contains "unknown".
- [ ] **Step 2:** Run `pnpm vitest run lib/domain/whatsapp`. Expected: FAIL.
- [ ] **Step 3:** Implement both modules.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): consent, stop words and delivery status rules`.

### Task 5: Templates and messages on Meta

**Files:**
- Create: `lib/domain/whatsapp/copy.ts`, `services/whatsapp/templates.ts`, `services/whatsapp/messages.ts`, `services/whatsapp/whatsapp.test.ts`

**Interfaces:**
- Consumes: `graph`, `GraphError` (Task 3).
- Produces in `copy.ts` (pure):

```ts
export type Language = "fr" | "en" | "ar";
export const MESSAGE_COPY: Record<Language, { footer: string; stop: string; write: string; autoReply: (replyUrl: string) => string }>;
```

  | Language | `footer` | `stop` | `write` | `autoReply(url)` |
  | --- | --- | --- | --- | --- |
  | fr | "Pour ne plus recevoir ces messages, touchez Stop." | "Stop" | "Écrire à Ouarda" | `Ce numéro envoie seulement les annonces du studio. Pour écrire à Ouarda : ${url}` |
  | en | "To stop these messages, tap Stop." | "Stop" | "Message Ouarda" | `This number only sends the studio's announcements. To write to Ouarda: ${url}` |
  | ar | "لإيقاف هذه الرسائل، اضغطي على إيقاف." | "إيقاف" | "راسلي وردة" | `هذا الرقم يرسل إعلانات الاستوديو فقط. لمراسلة وردة: ${url}` |

  Ouarda checks the Arabic before launch (Task 17).
- Produces in `services/whatsapp/templates.ts`:

```ts
export type WaCredentials = { wabaId: string; phoneNumberId: string; token: string };
export type TemplateButton = { type: "quick_reply"; text: string } | { type: "url"; text: string; url: string };
export type TemplateDraft = { name: string; language: Language; body: string; examples: Record<string, string>; footer: string; buttons: TemplateButton[] };
export type MetaTemplateStatus = "pending" | "approved" | "rejected" | "paused" | "disabled";
export async function createTemplate(creds: WaCredentials, draft: TemplateDraft, deps?: { fetch?: typeof fetch }): Promise<{ id: string; status: MetaTemplateStatus; category: "marketing" | "utility" | "authentication" }>;
export async function readTemplate(creds: WaCredentials, metaId: string, deps?: { fetch?: typeof fetch }): Promise<{ status: MetaTemplateStatus; category: "marketing" | "utility" | "authentication"; rejectedReason: string | null }>;
```

- Produces in `services/whatsapp/messages.ts`:

```ts
export function maySendTo(digits: string): boolean; // true in Vercel production; else only numbers in WHATSAPP_TEST_RECIPIENTS (comma separated, compared as phoneKey)
export async function sendTemplate(creds: WaCredentials, msg: { to: string /* phoneKey digits */; template: string; language: Language; fields: Record<string, string> }, deps?: { fetch?: typeof fetch }): Promise<{ wamid: string }>;
export async function sendText(creds: WaCredentials, msg: { to: string; body: string }, deps?: { fetch?: typeof fetch }): Promise<{ wamid: string }>;
export async function readPhoneNumber(creds: WaCredentials, deps?: { fetch?: typeof fetch }): Promise<{ displayPhone: string; displayName: string; limitPerDay: number | null }>;
```

  - `sendTemplate` and `sendText` throw `GraphError("refused")` before any request when `maySendTo` is false.
  - `sendTemplate` always sends the Stop quick-reply payload `"STOP"` at button index 0.
  - `limitPerDay` maps `TIER_250` → 250, `TIER_1K` → 1000, `TIER_2K` → 2000, `TIER_10K` → 10000, `TIER_100K` → 100000, and anything else → null. Correct the mapping if the spike recorded different values.

- [ ] **Step 1: Write the failing tests** (fake `fetch` recording the body):
  - `createTemplate` posts to `/{wabaId}/message_templates` with this body:

    ```json
    { "name": "jy_abc", "language": "fr", "category": "MARKETING", "parameter_format": "NAMED",
      "components": [
        { "type": "BODY", "text": "Bonjour {{first_name}}, à bientôt.", "example": { "body_text_named_params": [{ "param_name": "first_name", "example": "Fatima" }] } },
        { "type": "FOOTER", "text": "Pour ne plus recevoir ces messages, touchez Stop." },
        { "type": "BUTTONS", "buttons": [{ "type": "QUICK_REPLY", "text": "Stop" }, { "type": "URL", "text": "Écrire à Ouarda", "url": "https://jnaninyoga.com/studio/" }] } ] }
    ```

  - `createTemplate` returns the lowercased `status` and `category`.
  - `sendTemplate` posts to `/{phoneNumberId}/messages` with:

    ```json
    { "messaging_product": "whatsapp", "recipient_type": "individual", "to": "212600000001", "type": "template",
      "template": { "name": "jy_abc", "language": { "code": "fr" }, "components": [
        { "type": "body", "parameters": [{ "type": "text", "parameter_name": "first_name", "text": "Fatima" }] },
        { "type": "button", "sub_type": "quick_reply", "index": "0", "parameters": [{ "type": "payload", "payload": "STOP" }] } ] } }
    ```

  - `sendTemplate` returns `messages[0].id` as `wamid`.
  - With `VERCEL_ENV` unset and `WHATSAPP_TEST_RECIPIENTS="212600000001"`: sending to `212600000002` throws and `fetch` is never called; sending to `212600000001` goes through. With `VERCEL_ENV="production"`, both go through. Use `vi.stubEnv`.
  - `readPhoneNumber` maps `messaging_limit_tier: "TIER_250"` → 250.
- [ ] **Step 2:** Run `pnpm vitest run services/whatsapp`. Expected: FAIL.
- [ ] **Step 3:** Implement the three modules. Body fields with no value are not sent.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): create templates and send template messages through the Cloud API`.

### Task 6: Webhook signature and parsing

**Files:**
- Create: `services/whatsapp/webhook.ts`, `services/whatsapp/webhook.test.ts`

**Interfaces:**
- Produces:

```ts
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean; // header "sha256=<hex>", timingSafeEqual
export type WebhookEvent =
	| { kind: "status"; wamid: string; status: "sent" | "delivered" | "read" | "failed"; errorCode?: number }
	| { kind: "template"; metaId: string; event: string; reason: string | null }
	| { kind: "category"; metaId: string; category: "marketing" | "utility" | "authentication" }
	| { kind: "button"; from: string; payload: string }
	| { kind: "text"; from: string; body: string }
	| { kind: "account"; event: string };
export function parseWebhook(payload: unknown): WebhookEvent[]; // never throws; unknown shapes are skipped
```

Field mapping:
- `entry[].changes[].field === "messages"` → `value.statuses[]` and `value.messages[]`, where `type` is `button` (→ `button.payload`) or `text` (→ `text.body`). `interactive` `button_reply` maps to `button` with its `id`.
- `"message_template_status_update"` → `template`.
- `"template_category_update"` → `category`, with `new_category` lowercased.
- `"account_update"` → `account`.
- `"smb_message_echoes"`, `"history"` and `"smb_app_state_sync"` → nothing.

- [ ] **Step 1: Write the failing tests:**
  - a valid signature passes; a tampered body fails; a missing header fails; a header of the wrong length fails without throwing;
  - a status fixture with `errors: [{ code: 131049 }]` gives `{ kind: "status", status: "failed", errorCode: 131049 }`;
  - a button fixture with `payload: "STOP"` gives `{ kind: "button", payload: "STOP" }`;
  - a template fixture with `event: "REJECTED"` and `reason: "INVALID_FORMAT"` gives that event and reason;
  - an `smb_message_echoes` fixture gives `[]`;
  - `parseWebhook("garbage")` gives `[]`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): verify and parse Meta's webhook`.

### Task 7: The connection, its script, and Settings → WhatsApp

**Files:**
- Create: `lib/whatsapp/connection.ts`, `scripts/whatsapp-connect.ts`, `lib/actions/whatsapp/connection.ts`, `app/(dashboard)/settings/whatsapp/page.tsx`, `components/whatsapp/connection-panel.tsx`
- Modify: `lib/config/dashboard.ts` (settings: `{ title: "WhatsApp", url: "/settings/whatsapp", icon: Whatsapp }`), `.env.example`

**Interfaces:**
- Consumes: `sealToken`/`openToken` (Task 2); `readPhoneNumber` (Task 5).
- Produces in `lib/whatsapp/connection.ts` (plain module):

```ts
export type WhatsappConnection = WaCredentials & { mode: "own_number" | "second_number"; displayPhone: string; displayName: string; replyPhone: string | null; brokenAt: Date | null };
export async function loadConnection(): Promise<WhatsappConnection | null>;
export async function saveConnection(input: Omit<WhatsappConnection, "brokenAt">, connectedBy: string | null): Promise<void>; // upsert id "whatsapp", seals token, clears broken_at
export async function markConnectionLapsed(): Promise<void>;
export async function deleteConnection(): Promise<void>;
```

- Produces in `lib/actions/whatsapp/connection.ts`:

```ts
export type WhatsappSettings = { connected: false } | { connected: true; mode: "own_number" | "second_number"; displayPhone: string; displayName: string; limitPerDay: number | null; lapsed: boolean };
export async function getWhatsappSettingsAction(): Promise<{ data?: WhatsappSettings; error?: string; ref?: string }>;
export async function disconnectWhatsappAction(): Promise<{ success?: true; error?: string; ref?: string }>;
```

  `limitPerDay` is read live through `readPhoneNumber`. If Meta refuses with `lapsed`, it calls `markConnectionLapsed()` and reports `lapsed: true`.

- **The script:** `scripts/whatsapp-connect.ts` reads `WA_SETUP_TOKEN`, `WA_SETUP_WABA_ID`, `WA_SETUP_PHONE_NUMBER_ID`, `WA_SETUP_MODE` and `WA_SETUP_REPLY_PHONE` from the shell (documented in its header comment), calls `readPhoneNumber`, then `subscribeApp` (`POST /{wabaId}/subscribed_apps`, added to `services/whatsapp/messages.ts` here; without it Meta sends no webhook), then `saveConnection(..., null)`. It prints the display name and number only. Run: `npx tsx --env-file=.env.local scripts/whatsapp-connect.ts`.
- **`.env.example`:** add a section "Meta (Instagram, Facebook, WhatsApp)" with `META_APP_ID`, `META_APP_SECRET`, and `META_TOKEN_KEY` (`openssl rand -base64 32`). Add a section "WhatsApp" with `WHATSAPP_CONFIG_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, and `WHATSAPP_TEST_RECIPIENTS` (comma separated; only these receive anything outside Vercel production). Each gets a one-line comment.
- **The page:** `/settings/whatsapp` uses the Notifications page's header pattern. `ConnectionPanel` renders three states in one framed container:
  - **Not connected:** "Send messages to your clients from the dashboard, from your WhatsApp Business number." The connect button arrives in Task 18; until then, "Being set up".
  - **Connected:** the number and name; "Up to {limitPerDay} clients a day" when known; the note "Your phone's broadcast lists are read-only while the dashboard is connected" (own number only); **Disconnect** (`useConfirm`, with instructions to also disconnect in the app under Settings → Account → Business Platform).
  - **Lapsed:** "WhatsApp needs reconnecting", in the warning tone.

- [ ] **Step 1:** Write `lib/whatsapp/connection.ts`. Check it against the container with a scratch tsx harness: save, load (token round-trips), mark lapsed, delete. Not committed.
- [ ] **Step 2:** Write the actions, the page, the panel and the nav item. Add a `WhatsappDemo` to `app/dev/playground/` rendering `ConnectionPanel` in all three states.
- [ ] **Step 3:** With `pnpm dev` running, check `/dev/playground` at 320, 390 and 1280 px: no sideways scroll, ⋮ menu top-right, status beside the name. Stop the dev server.
- [ ] **Step 4:** Run `pnpm typecheck`, then `npx eslint --fix` on the changed files. Expected: clean.
- [ ] **Step 5:** Commit: `feat(whatsapp): connection store, setup script and Settings → WhatsApp`.

### Task 8: The webhook route (statuses, Stop, account)

**Files:**
- Create: `app/api/whatsapp/webhook/route.ts`, `lib/whatsapp/events.ts`
- Modify: `proxy.ts` (`isPublicRoute`: `path === "/api/whatsapp/webhook"`, with the comment "Meta's webhook; the route checks the signature itself")

**Interfaces:**
- Consumes: `verifySignature`, `parseWebhook` (Task 6); `advanceStatus`, `messageFailure`, `isStopWord` (Task 4); `loadConnection`, `markConnectionLapsed` (Task 7); `sendText`, `MESSAGE_COPY` (Task 5).
- Produces `handleWebhookEvents(events: WebhookEvent[], deps?: { fetch?: typeof fetch; now?: Date }): Promise<void>` in `lib/whatsapp/events.ts`. Template and category events are handled in Task 14, through a `onTemplateEvent` hook this task leaves as a no-op.

Behaviour:
- **`GET`:** returns `hub.challenge` as text when `hub.mode === "subscribe"` and `hub.verify_token === WHATSAPP_WEBHOOK_VERIFY_TOKEN`; otherwise 403.
- **`POST`:** reads `await request.text()` and checks it with `verifySignature(raw, request.headers.get("x-hub-signature-256"), META_APP_SECRET)`. It answers 401 on failure, otherwise 200 at once, and runs `handleWebhookEvents(parseWebhook(JSON.parse(raw)))` in `after()`. Errors are logged with `logServerError`, never with the payload.
- **`status`:** find the message by `wamid` (none → skip). Apply `advanceStatus`. For `failed`, store `error_code`, and the `messageFailure` reason and status. If `stopsPhone`, set `stop_at` on that `phone_key`.
- **`button` with payload `STOP`, or `text` where `isStopWord`:** upsert `whatsapp_phones` for `phoneKey(from)` with `stop_at = now`.
- **`text` in `second_number` mode, not a stop word:** if `auto_reply_at` is null or older than 24 h, `sendText` with `MESSAGE_COPY[lang].autoReply("https://wa.me/" + replyPhoneDigits)` and set `auto_reply_at`. `lang` is the language of the last template sent to that phone, defaulting to `fr`. The text itself is never stored or logged.
- **`account` with an event containing `DISCONNECTED`, or a 190 anywhere:** `markConnectionLapsed()`.

- [ ] **Step 1:** Write the route and `events.ts`.
- [ ] **Step 2:** Run a scratch harness against the container. Post `handleWebhookEvents` fixtures and assert:
  - `delivered` then `sent` leaves `delivered`;
  - an unknown `wamid` changes nothing and doesn't throw;
  - the same `read` twice gives one row in `read`;
  - STOP from "+212 6…" sets `stop_at` on the key that "06…" also maps to;
  - `131050` sets `stop_at`;
  - in `second_number` mode, two texts within an hour send one auto-reply. Use a fake `fetch` and count calls.
- [ ] **Step 3:** Exercise the route with `pnpm dev` and curl:
  - a `GET` with the right token returns the challenge;
  - a `POST` with a bad signature returns 401;
  - a signed `POST` (sign the body with `openssl dgst -sha256 -hmac "$META_APP_SECRET"`) returns 200.
  Stop the dev server.
- [ ] **Step 4:** Run `pnpm typecheck` and lint the changed files.
- [ ] **Step 5:** Commit: `feat(whatsapp): webhook for delivery statuses, Stop and account changes`.

### Task 9: Recording agreement (profile and client form)

**Files:**
- Create: `lib/actions/whatsapp/consent.ts`, `components/clients/profile/whatsapp.tsx`
- Modify: `app/(dashboard)/clients/[id]/page.tsx` (add the section after Visits), `components/clients/forms/personal-details.tsx`, `components/clients/form.tsx` (append `whatsappOk`, `whatsappOkHow` to the FormData), `lib/validators/client.ts` (two optional fields), `lib/actions/clients/mutations.ts` (create/update upsert consent for the saved phone when `whatsappOk` is present)

**Interfaces:**
- Consumes: `consentState` (Task 4), `phoneKey`.
- Produces:

```ts
export type ClientWhatsapp = {
	state: ConsentState; okAt: Date | null; okHow: "in_person" | "whatsapp" | "form" | null; stopAt: Date | null;
	sharedWith: { id: string; fullName: string }[]; // other clients on the same phone_key
	messages: { sendId: string; text: string; status: MessageStatus; updatedAt: Date }[]; // empty until PR 2
	phoneUsable: boolean;
};
export async function getClientWhatsappAction(clientId: string): Promise<{ data?: ClientWhatsapp; error?: string; ref?: string }>;
export async function setPhoneConsentAction(clientId: string, consent: { agreed: true; how: "in_person" | "whatsapp" | "form" } | { agreed: false; stopped: boolean }): Promise<{ success?: true; error?: string; ref?: string }>;
```

`setPhoneConsentAction` works on the client's phone key:
- `agreed: true` → `ok_at = now`, `ok_how = how`;
- `agreed: false, stopped: true` → `stop_at = now`;
- `agreed: false, stopped: false` → `ok_at = null`.

It revalidates `/clients/[id]` and `/messages`.

- **`WhatsappSection`:** uses `DocumentSection` with id `whatsapp` and title `"WhatsApp"`, and the agreement status on the right ("Agreed · 3 Dec, in person" / "Asked to stop · 5 Dec" / "Not asked").
  - **Actions:** **They agreed** (a small menu: In person / On WhatsApp / On a form), **They asked to stop**, and **Not asked any more** (clears the agreement).
  - **Shared phone:** "Shared with Yasmine, Adam" when the phone is shared.
  - **No usable phone:** "This phone can't receive WhatsApp".
  - **Messages:** the list renders from PR 2 and is hidden while empty.
- **Client form:** the personal-details step gets a `Switch`, "Agrees to WhatsApp messages", with a `Select` for how (default `in_person`) shown when on. An edit form loads the phone's current state.

- [ ] **Step 1:** Write the actions. With a scratch harness against the container, assert that two clients with "0661286464" and "+212 6 61 28 64 64" share one `whatsapp_phones` row after `setPhoneConsentAction` on either.
- [ ] **Step 2:** Build the section and the form switch. Add both to `WhatsappDemo`.
- [ ] **Step 3:** Check the playground at 320, 390 and 1280 px. Rate it against AGENTS.md's 9/10 bar and iterate. Stop the dev server.
- [ ] **Step 4:** Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:check`, then stop everything and run `pnpm build`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat(whatsapp): record who agreed, per phone, on the profile and client form`.
- [ ] **Step 6:** Open PR 1. Run `gh repo view --json visibility` first and scan the diff for numbers and ids. The PR body lists the production steps:
  - apply migration 0008 with the owner's go-ahead;
  - set the Vercel env vars;
  - point the Meta webhook at `https://dash.jnaninyoga.com/api/whatsapp/webhook`.

---

## PR 2: Messages, text only (spec slice 2)

### Task 10: The five fields

**Files:**
- Create: `lib/domain/whatsapp/fields.ts`, `lib/domain/whatsapp/fields.test.ts`

**Interfaces:**
- Consumes: `cardForCheckIn`, `cardState` (`lib/domain/clients/membership-sale.ts`), `studioDateString`.
- Produces:

```ts
export type FieldKey = "first_name" | "card" | "sessions_left" | "card_ends" | "last_visit";
export const FIELDS: { key: FieldKey; label: string; example: string }[]; // labels: First name, Card, Sessions left, Card ends, Last visit; examples: Fatima, Carte 10, 3, 15 janvier, 3 décembre
export type FieldClient = {
	fullName: string; birthDate: string;
	wallets: { status: string; remainingCredits: number; expiresOn: string | null; activatedAt: Date | string | null; lastUsedAt: Date | string | null; product: { name: string } | null }[];
	lastCheckIn: Date | null;
};
export function fieldValues(client: FieldClient, today: string): Partial<Record<FieldKey, string>>;
```

Values come from `card = cardForCheckIn(wallets, today)`:
- `first_name`: the first word of the trimmed name.
- `card`: `card.product?.name ?? "votre carte"`.
- `sessions_left`: `String(card.remainingCredits)`.
- `card_ends`: `card.expiresOn` in `fr-FR` as `{ day: "numeric", month: "long" }` on the noon UTC of that date.
- `last_visit`: `studioDateString(lastCheckIn)` in the same format.

Missing values are absent, never empty.

- [ ] **Step 1: Write the failing tests** (today `2026-06-15`):
  - "  Fatima  Bennani " → `first_name` "Fatima";
  - no wallets → only `first_name`;
  - one active card ending `2026-07-15` with 3 credits, product "Carte 10" → `card` "Carte 10", `sessions_left` "3", `card_ends` "15 juillet";
  - an expired card only → no `card`;
  - two active cards, ending `2026-08-01` and `2026-07-01` → the July card's name (the check-in card);
  - an active card with no product → `card` "votre carte";
  - an active card with no end → no `card_ends`;
  - `lastCheckIn` `2026-06-03T09:00:00Z` → `last_visit` "3 juin".
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): the five fields a message can use`.

### Task 11: The message text

**Files:**
- Create: `lib/domain/whatsapp/text.ts`, `lib/domain/whatsapp/text.test.ts`

**Interfaces:**
- Consumes: `FieldKey` (Task 10).
- Produces (the body is stored with Meta's named-field syntax, `{{first_name}}`):

```ts
export const MAX_BODY = 1024;
export type Segment = { type: "text"; text: string } | { type: "field"; key: FieldKey };
export function toSegments(body: string): Segment[];
export function fromSegments(segments: Segment[]): string;
export function fieldsUsed(body: string): FieldKey[]; // unique, in order of first use
export type TextProblem = "empty" | "starts_with_field" | "ends_with_field" | "too_long" | "unknown_field";
export function textProblem(body: string): TextProblem | null;
export const TEXT_PROBLEM: Record<TextProblem, string>; // her words; starts/ends → "Start and end with your own words"
export function fillText(body: string, values: Partial<Record<FieldKey, string>>): string;
```

`starts_with_field` and `ends_with_field` look at the body after trimming whitespace only. A field followed by a full stop is fine.

- [ ] **Step 1: Write the failing tests:**
  - `toSegments("Bonjour {{first_name}}, à bientôt.")` → text, field, text; `fromSegments` of that gives the input back;
  - `fieldsUsed("{{card}} {{first_name}} {{card}}")` → `["card","first_name"]`;
  - `textProblem("{{first_name}}, bonjour")` → `starts_with_field`;
  - `textProblem("Merci {{first_name}}")` → `ends_with_field`;
  - `textProblem("Merci {{first_name}}.")` → null;
  - `textProblem("   ")` → `empty`;
  - 1,025 characters → `too_long`;
  - `"Salut {{prenom}} !"` → `unknown_field`;
  - `fillText("Bonjour {{first_name}}.", { first_name: "Fatima" })` → "Bonjour Fatima.".
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): message text with fields, and its checks`.

### Task 12: Who gets it: presets and one message per phone

**Files:**
- Create: `lib/domain/whatsapp/audience.ts`, `lib/domain/whatsapp/audience.test.ts`

**Interfaces:**
- Consumes: `fieldValues`, `FieldClient`, `FieldKey` (Task 10); `consentState` (Task 4); `phoneKey`; `renewalFor` (`lib/domain/clients/renewal.ts`); `cardForCheckIn`, `cardState`.
- Produces:

```ts
export const CARD_ENDED_WITHIN_DAYS = 90;
export const CAME_RECENTLY_DAYS = 30;
export const CHILD_UNDER = 16;
export type Preset = "agreed" | "active_card" | "card_ends_soon" | "card_ended" | "came_recently" | "children" | { listId: string };
export const PRESET_LABELS: Record<Exclude<Preset, { listId: string }>, string>; // Everyone who agreed, Active card, Card ends soon, Card ended, Came recently, Children
export type Candidate = FieldClient & { id: string; phone: string };
export function matchesPreset(c: Candidate, preset: Exclude<Preset, { listId: string }>, today: string, consent: ConsentState): boolean;
export type Recipient = { phoneKey: string; phone: string; clientId: string; clientIds: string[]; names: string[]; fields: Partial<Record<FieldKey, string>> };
export type LeftOutReason = "not_agreed" | "stopped" | "bad_phone" | "missing_field";
export type LeftOut = { reason: LeftOutReason; phoneKey: string | null; clientIds: string[]; names: string[]; missing?: FieldKey };
export function groupByPhone(picked: Candidate[], consent: Map<string, { okAt: Date | null; stopAt: Date | null }>, used: FieldKey[], today: string): { recipients: Recipient[]; leftOut: LeftOut[] };
export function estimateCost(recipients: Recipient[]): { usd: number; foreign: number }; // Morocco (key starts "212"): 0.0414 each (marketing); other countries counted in `foreign`, not priced
```

Presets:
- `card_ends_soon` is `renewalFor(...)?.reason` ∈ {`ends`, `low`}.
- `card_ended`: no check-in card, and the newest non-cancelled card ended within `CARD_ENDED_WITHIN_DAYS`: expired with `expiresOn` in range, or empty with `lastUsedAt`'s studio day in range.
- `children`: age on `today` under `CHILD_UNDER`.
- `agreed`: `consent === "agreed"`.

`groupByPhone`:
- Phones with no key are left out as `bad_phone`, one entry per client.
- Clients are grouped by key. `not_asked` → `not_agreed`; `stopped` → `stopped`.
- Otherwise, take the clients oldest first (by `birthDate` ascending) and pick the first with every `used` field. None → `missing_field`, naming the oldest client's first missing field.
- `phone` is `"+" + key`. `fields` holds only the `used` keys plus `first_name`.

- [ ] **Step 1: Write the failing tests:**
  - a mother born 1985 with no card, and children born 2015 and 2017 with cards, all on "0661286464", "+212661286464" and "06 61 28 64 64" with `used = ["card"]` → one recipient for the 2015 child, `clientIds` holding all three;
  - the same with `used = ["first_name"]` → the mother;
  - stopped after agreeing → `stopped`;
  - no consent row → `not_agreed`;
  - phone "12" → `bad_phone`;
  - `used = ["card"]` with nobody holding a card → `missing_field` with `missing: "card"`;
  - `matchesPreset(child born 2011-06-16, "children", "2026-06-15", "agreed")` → true, and false for one born 2010-06-15;
  - `card_ended` for a card that expired on 2026-04-01 → true, and false for one that expired on 2026-01-01;
  - `estimateCost` for 3 Moroccan and 1 French recipient → `{ usd: 0.1242, foreign: 1 }`, compared with `toBeCloseTo`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): presets and one message per phone`.

### Task 13: Templates on our side

**Files:**
- Create: `lib/whatsapp/templates.ts`, `lib/whatsapp/templates.test.ts`

**Interfaces:**
- Consumes: `createTemplate`, `TemplateButton`, `MESSAGE_COPY` (Task 5); `templateRefusal` (Task 4); `FIELDS` (Task 10); `fieldsUsed` (Task 11); `WhatsappConnection` (Task 7).
- Produces:

```ts
export function templateButtons(conn: Pick<WhatsappConnection, "mode">, language: Language): TemplateButton[]; // Stop; plus, in second_number mode, the write button to https://jnaninyoga.com/studio/ (en: /en/studio/). Never wa.me: Meta refuses it (subcode 2388081)
export function templateFingerprint(input: { body: string; language: Language; footer: string; buttons: TemplateButton[] }): string; // sha256 hex of JSON.stringify(input)
export function templateName(fingerprint: string): string; // "jy_" + first 12 hex
export async function ensureTemplate(conn: WhatsappConnection, input: { body: string; language: Language }, deps?: { fetch?: typeof fetch }): Promise<WhatsappTemplate>;
```

`ensureTemplate`:
- Find the template by fingerprint. If it exists and isn't `rejected`, return it.
- If it was `rejected`, throw `new Refused(templateRefusal(row.rejectedReason))`. Export `class Refused extends Error` from this file.
- Otherwise insert a `pending` row, call `createTemplate` with an example per used field (`FIELDS[].example`), and store `meta_id`, `status` and `category`. If Meta throws, delete the row and rethrow. A concurrent insert of the same fingerprint returns the existing row (unique conflict → reselect).

- [ ] **Step 1: Write the failing tests** (pure parts):
  - same input → same fingerprint;
  - a different language → a different fingerprint;
  - `templateName` matches `/^jy_[0-9a-f]{12}$/`;
  - `templateButtons({ mode: "own_number" }, "fr")` → `[{ type: "quick_reply", text: "Stop" }]`;
  - in `second_number`, "fr" and "ar" → adds a URL button to `https://jnaninyoga.com/studio/`; "en" → `https://jnaninyoga.com/en/studio/`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Check `ensureTemplate` with a harness against the container and a fake `fetch`: twice with the same body gives one row and one Meta call.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(whatsapp): reuse approved templates by fingerprint`.

### Task 14: The send engine, notifications and the sweep

**Files:**
- Create: `lib/whatsapp/send.ts`, `lib/domain/whatsapp/notice.ts`, `lib/domain/whatsapp/notice.test.ts`
- Modify: `lib/notifications/push.ts` (extract `sendPush(payload: { title: string; body: string; url: string; tag: string }): Promise<void>`; `sendRequestPush` calls it), `lib/whatsapp/events.ts` (template and category events), `app/api/cron/rebuild-website/route.ts` (also `sweepSends()`, returned as `whatsapp`)

**Interfaces:**
- Consumes: `sendTemplate`, `readTemplate` (Task 5); `loadConnection`, `markConnectionLapsed` (Task 7); `messageFailure`, `templateRefusal` (Task 4); `GraphError`.
- Produces:

```ts
export async function deliverSend(sendId: string, deps?: { fetch?: typeof fetch; batch?: number /* 10 */ }): Promise<{ sent: number; failed: number; left: number; lapsed: boolean }>;
export async function releaseTemplate(templateId: string): Promise<void>; // approved: its waiting_approval sends → sending → deliverSend
export async function refuseTemplate(templateId: string, reason: string | null): Promise<void>; // its waiting sends → refused with templateRefusal(reason); push
export async function sweepSends(now?: Date): Promise<{ resumed: number; unconfirmed: number; checked: number }>;
export function whatsappPushPayload(send: { id: string; status: "sent" | "refused"; phones: number; reason?: string | null }): { title: string; body: string; url: string; tag: string };
```

- **The claim, one statement per batch:**

  ```sql
  UPDATE whatsapp_messages SET status = 'sending', updated_at = now()
  WHERE id IN (SELECT id FROM whatsapp_messages WHERE send_id = $1 AND status = 'queued' ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED)
  RETURNING *
  ```

- **Each claimed row:**
  - success → `wamid`, and `status = 'sent'` only `WHERE status = 'sending'`;
  - `GraphError` kind `lapsed` → `markConnectionLapsed()`, every `sending` row of this send goes back to `queued`, and it stops with `lapsed: true`;
  - any other error → `messageFailure(code)` onto the row.
- **When no row is `queued` or `sending`:** the send becomes `sent` with `sent_at`, and `sendPush(whatsappPushPayload(...))` runs. A push failure is only logged.
- **`sweepSends`:**
  - `sending` rows older than 10 minutes → `failed`, reason "Not confirmed: check in WhatsApp whether it arrived.";
  - `sending` sends with queued rows → `deliverSend`;
  - `pending` templates older than 5 minutes → `readTemplate`, then release or refuse.
- **`whatsappPushPayload`:** `sent` → `{ title: "WhatsApp", body: "Sent to 39 phones", url: "/messages/<id>", tag: "wa-<id>" }`. `refused` → body `"Not sent: <reason>"`.
- **`events.ts`:**
  - `template` `APPROVED` → update the row (`approved`, `decided_at`), then `releaseTemplate`;
  - `REJECTED` → `rejected` + `rejected_reason`, then `refuseTemplate`;
  - `PAUSED`/`DISABLED` → status only;
  - `category` → update `category`.

- [ ] **Step 1: Write the failing test** for `whatsappPushPayload`: one phone gives "Sent to 1 phone"; refused gives "Not sent: …".
- [ ] **Step 2:** Run it. Expected: FAIL. Implement `notice.ts`. Run again. Expected: PASS.
- [ ] **Step 3:** Implement `send.ts`, the push refactor, the events and the cron.
- [ ] **Step 4:** Harness against the container, with a fake `fetch`, a warmed pool, and 25 queued rows:
  - `Promise.all([deliverSend(id), deliverSend(id)])` → exactly 25 fake sends, none twice;
  - a fake answering 190 on the 5th → connection lapsed, the rest `queued`, and the send not `sent`;
  - a row left `sending` with `updated_at` 11 minutes ago → `sweepSends` marks it `failed` and never calls `fetch` for it;
  - an `APPROVED` event releases a waiting send.
- [ ] **Step 5:** Run `pnpm test` and `pnpm typecheck`. Expected: PASS. Commit: `feat(whatsapp): send engine, approval release, notifications and daily sweep`.

### Task 15: Message actions

**Files:**
- Create: `lib/actions/whatsapp/messages.ts`, `lib/actions/whatsapp/lists.ts`, `lib/whatsapp/audience-data.ts`
- Modify: `lib/actions/whatsapp/consent.ts` (`getClientWhatsappAction` fills `messages`)

**Interfaces:**
- Consumes: Tasks 10–14.
- Produces in `lib/whatsapp/audience-data.ts` (plain):

```ts
export async function loadCandidates(ids?: string[]): Promise<Candidate[]>; // clients with non-cancelled wallets (+ product name) and last non-cancelled check-in (max check_in_time over their wallets)
export async function loadConsent(keys: string[]): Promise<Map<string, { okAt: Date | null; stopAt: Date | null }>>;
```

- Produces in `lib/actions/whatsapp/messages.ts`:

```ts
export type ClientChoice = { id: string; fullName: string; phone: string };
export type AudiencePreview = { recipients: Recipient[]; leftOut: LeftOut[]; clientCount: number; cost: { usd: number; foreign: number }; limitPerDay: number | null; sentToday: number };
export async function getPresetClientsAction(preset: Preset): Promise<{ data?: ClientChoice[]; error?: string; ref?: string }>;
export async function searchClientsAction(query: string): Promise<{ data?: ClientChoice[]; error?: string; ref?: string }>; // ilike name or digits of phone, limit 10
export async function previewAudienceAction(input: { clientIds: string[]; text: string }): Promise<{ data?: AudiencePreview; error?: string; ref?: string }>;
export async function sendWhatsappAction(input: { text: string; language: Language; clientIds: string[] }): Promise<{ data?: { sendId: string; status: "waiting_approval" | "sending" }; error?: string; ref?: string }>;
export async function cancelSendAction(sendId: string): Promise<{ success?: true; error?: string; ref?: string }>; // only while waiting_approval
export async function resumeSendAction(sendId: string): Promise<{ success?: true; error?: string; ref?: string }>; // after() deliverSend
export type SendSummary = { id: string; firstLine: string; status: WhatsappSend["status"]; createdAt: Date; counts: Record<MessageStatus, number>; refusedReason: string | null };
export async function getSendsAction(): Promise<{ data?: SendSummary[]; error?: string; ref?: string }>;
export async function getSendAction(id: string): Promise<{ data?: SendSummary & { text: string; rows: { id: string; names: string[]; phone: string; status: MessageStatus; error: string | null; updatedAt: Date }[] }; error?: string; ref?: string }>;
```

- Produces in `lists.ts`: `getClientListsAction()`, `saveClientListAction({ id?: string; name: string; clientIds: string[] })`, `deleteClientListAction(id: string)`. A deleted client is filtered out when a list is read.

`sendWhatsappAction`:
1. Validate with `lib/validators/whatsapp.ts` (zod): `textProblem` null, `language` in the enum, 1–1000 `clientIds`.
2. Load the connection; missing or lapsed → "Connect WhatsApp in Settings first".
3. Regroup on the server with `groupByPhone`. Any `leftOut` → refuse "Some clients changed since the preview. Check the list again." This is Review focus 4: the server never sends to a left-out phone.
4. `limitPerDay` minus phones messaged in the last 24 h (distinct `phone_key` with status not in `queued`) below `recipients.length` → refuse "WhatsApp lets you reach {n} more phones today."
5. `ensureTemplate` (a `Refused` becomes her words).
6. In one transaction, insert the send (`waiting_approval`, or `sending` when the template is approved) and one `queued` message per recipient.
7. If `sending`, `after(() => deliverSend(id))`.

- [ ] **Step 1: Write a failing test** for the zod schema in `lib/validators/whatsapp.test.ts`: a valid input passes; the body "{{first_name}}" fails with the starts/ends message; zero `clientIds` fails.
- [ ] **Step 2:** Run it. Expected: FAIL. Implement the validator. Run again. Expected: PASS.
- [ ] **Step 3:** Implement the actions.
- [ ] **Step 4:** Harness:
  - preview, then set `stop_at` on one phone, then send → refused, with no rows inserted;
  - a happy path with an approved template and a fake `fetch` → the send ends `sent`, one row per phone.
- [ ] **Step 5:** Run `pnpm test` and `pnpm typecheck`. Commit: `feat(whatsapp): actions to preview, send, cancel and resume messages, and saved lists`.

### Task 16: The screens

**Files:**
- Create:
  - `components/whatsapp/field-editor.tsx`
  - `components/whatsapp/audience-picker.tsx`
  - `components/whatsapp/new-message-sheet.tsx`
  - `components/whatsapp/send-row.tsx`
  - `app/(dashboard)/messages/page.tsx`, `loading.tsx`, `error.tsx`
  - `app/(dashboard)/messages/[id]/page.tsx`
- Modify:
  - `lib/config/dashboard.ts` (Studio section after Clients: `{ title: "Messages", url: "/messages", icon: Message }`)
  - `components/quick-actions.tsx` (`MessageAdd`, title "Message", hint "WhatsApp to a list of clients", href `/messages?new=1`)
  - `components/clients/profile/whatsapp.tsx` (messages list, and **Send a message** → `/messages?new=1&to=<clientId>`)
  - `app/dev/playground/whatsapp-demo.tsx`

**Interfaces:**
- Consumes: Task 15 actions; `toSegments`/`fromSegments`/`textProblem`/`TEXT_PROBLEM`/`fillText` (Task 11); `FIELDS` (Task 10); `PRESET_LABELS` (Task 12).
- Produces `FieldEditor({ value, onChange, id }: { value: string; onChange: (body: string) => void; id: string })`. It is a `contenteditable` div whose field chips are `contenteditable="false"` spans with `data-field`, so Backspace removes a whole chip. It serializes through `fromSegments`, and the chips have `aria-label="Field: First name"`. Below it, the chip row "Insert:" lists the `FIELDS` labels as buttons that insert at the caret. A paste is inserted as plain text.

- **New message:** a `FormSheet`, laid out as in the spec section 7 sketch.
  - **Message:** the editor; the problem in her words under it; Language as a `Select` (Français, English, العربية).
  - **To:**
    - a preset `Select` (the presets, then saved lists);
    - the clients as ticked chips, with **+ Add a client** (`searchClientsAction`);
    - shared phones as one line, "Amina, Yasmine · one message, for Amina";
    - a **Left out (n)** disclosure grouped by reason, where each not-agreed phone has **They agreed** (calls `setPhoneConsentAction`, then refreshes the preview), under the note "Only mark people who told you yes";
    - **Save as list**.
  - **Preview:** for the first recipient, `fillText`, then the footer and button labels from `MESSAGE_COPY`.
  - **The Send button:** "Send to {n} phones · about ${usd}". With foreign numbers, it reads "about ${usd} + {foreign} abroad".
  - **Disabled with the reason** when the text has a problem, the count is 0, or the daily limit is exceeded.
  - **Send flow:** `useConfirm()` with "Send to {n} phones on WhatsApp? Each gets it in their own chat." Then `sendWhatsappAction`.
  - **Toasts:** `waiting_approval` → `notify` "WhatsApp is checking your message. It usually takes a few minutes. You'll get a notification when it's sent." `sending` → "Sending to {n} phones".
  - **Preview refresh:** `previewAudienceAction` runs when the ticks or the fields used change, debounced by 400 ms.
- **`/messages`:** `EmptyState` when there's nothing ("No messages yet"). Otherwise a list of `SendRow`s: first line, date, the status line "39 sent · 37 delivered · 21 read · 2 failed" (`counts`), "Waiting for WhatsApp's approval" (with **Cancel**), or "Not sent: {reason}". **New message** sits top-right. `?new=1` opens the sheet, and `&to=` preselects that client.
- **`/messages/[id]`:** the text with filled chips shown as chips; one row per phone (names, status chip, time, error), using `DataTable`, which becomes cards on a phone; a status filter; **Resume sending** when any row is `queued`.

- [ ] **Step 1:** Build `FieldEditor` and check it in the playground with a keyboard: insert a chip; Backspace removes it whole; arrows move across it; a screen reader announces "Field: First name".
- [ ] **Step 2:** Build the sheet, the pages, the nav item and the quick action. `WhatsappDemo` gets the sheet with fake data, in every state: no connection, text problem, left-out phones, shared phone, foreign numbers, over the limit, waiting, refused.
- [ ] **Step 3:** Check `/dev/playground` at 320, 390 and 1280 px, with reduced motion on. No sideways scroll; the drawer fits a 553 px-tall phone. Rate against AGENTS.md's 9/10 bar and iterate. Stop the dev server.
- [ ] **Step 4:** Run `pnpm lint`, then `pnpm typecheck`, then `pnpm test`. Expected: clean.
- [ ] **Step 5:** Commit: `feat(whatsapp): Messages, New message with fields and lists, and a send's page`.

### Task 17: End to end, docs and PR 2

**Files:**
- Modify: `AGENTS.md` (Business rules: a **WhatsApp messages** paragraph; Public API: the webhook line), `docs/specs/whatsapp-messages.md` (status line: built, with the PR numbers)

- [ ] **Step 1:** Connect the dev database to Meta's test number with `scripts/whatsapp-connect.ts`, mode `second_number`, reply phone = the developer's Business number. Put the developer's personal number in `WHATSAPP_TEST_RECIPIENTS` in `.env.local`.
- [ ] **Step 2:** Set up the test clients. In `jnanin-pg-dev`, create two test clients on the developer's personal number (one adult with a card, one child) and record that they agreed. Run `pnpm dev`, then point the test app's webhook at a `cloudflared` tunnel to `localhost:3001/api/whatsapp/webhook`.
- [ ] **Step 3:** Send "Bonjour {{first_name}}, il vous reste {{sessions_left}} séances sur {{card}}. À très vite !" to them. Expected:
  - one message on the personal phone;
  - "Waiting for approval", then a push and `sent`;
  - delivered and read appear on the send's page;
  - tapping **Stop** puts both clients in "Asked to stop";
  - typing "Bonjour ?" gets one automatic answer.
- [ ] **Step 4:** Write the AGENTS.md paragraph:
  - consent and messages are per phone (`phoneKey`);
  - one message per phone, filled for the oldest client with every field;
  - the sending lock (`VERCEL_ENV` + `WHATSAPP_TEST_RECIPIENTS`);
  - tokens are sealed with `META_TOKEN_KEY`;
  - the webhook checks `X-Hub-Signature-256`;
  - templates are reused by fingerprint and released on approval;
  - the daily cron sweeps sends.
- [ ] **Step 5:** Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:check`, then stop everything and run `pnpm build`. Expected: all pass.
- [ ] **Step 6:** Check `gh repo view --json visibility`, scan the diff for numbers, ids and tokens, commit, push, and open PR 2. Its body lists the go-live steps: Meta approval of the production app, the payment card on the WhatsApp account, the connection (Task 18 or the script), Ouarda checking the Arabic copy, and the first real send to herself and one client, with her approval.

---

## PR 3: Her own number (blocked on Task 0's outcome)

### Task 18: Embedded Signup with coexistence

Build this only if the spike showed the studio's own app can onboard her WhatsApp Business number. Otherwise skip it: the fallback connects through `scripts/whatsapp-connect.ts` in `second_number` mode, and nothing else changes.

**Files:**
- Create: `services/whatsapp/signup.ts`, `components/whatsapp/connect-button.tsx`
- Modify: `lib/actions/whatsapp/connection.ts`, `components/whatsapp/connection-panel.tsx`

**Interfaces:**
- Produces:

```ts
export async function exchangeCode(code: string, deps?: { fetch?: typeof fetch }): Promise<{ token: string }>; // GET /oauth/access_token with META_APP_ID, META_APP_SECRET
// subscribeApp comes from Task 7
export async function startCoexistenceSync(creds: WaCredentials, deps?): Promise<void>; // POST /{phoneNumberId}/smb_app_data, sync_type "smb_app_state_sync" then "history"
export async function completeSignupAction(input: { code: string; wabaId: string; phoneNumberId: string }): Promise<{ success?: true; error?: string; ref?: string }>;
```

`ConnectButton` loads Meta's JS SDK, then calls `FB.login` with `config_id: WHATSAPP_CONFIG_ID`, `response_type: "code"`, `override_default_response_type: true`, and `extras: { version: "v5" }` (coexistence is on by default in v5). It reads `waba_id` and `phone_number_id` from the `message` event whose origin ends in `facebook.com` and whose `type` is `WA_EMBEDDED_SIGNUP`. `completeSignupAction` then:
1. exchanges the code;
2. reads the number;
3. calls `saveConnection` in `own_number` mode;
4. subscribes the app;
5. starts the sync. That must happen within Meta's 24 hours; if it fails, the panel says "Connect again".

Confirm every field and event name against the spike notes before writing the code.

- [ ] **Step 1: Write the failing tests** with a fake `fetch`:
  - `exchangeCode` calls `/oauth/access_token` with `client_id`, `client_secret` and `code`;
  - `startCoexistenceSync` posts `sync_type: "smb_app_state_sync"` before `"history"`.
- [ ] **Step 2:** Run them. Expected: FAIL. Implement the services. Run again. Expected: PASS.
- [ ] **Step 3:** Build the button and the action, and replace "Being set up" in the panel.
- [ ] **Step 4:** Connect the developer's Business number with the test app. Send from the dashboard and see the message in the WhatsApp Business app's chat. Reply from the app and see that nothing is stored.
- [ ] **Step 5:** Run CI's checks, check visibility, and open PR 3.
