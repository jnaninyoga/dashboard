# Design: send WhatsApp messages to a list of clients, from the dashboard

Status: built on `feat/whatsapp-messages` (2026-12-21), not released. Connecting her own number is built too, but nothing proves it until her business is verified with Meta.

This is one of two projects that share the studio's Meta setup. The other is [instagram-and-facebook-posts.md](instagram-and-facebook-posts.md). The two networks have separate jobs:

- **Instagram and Facebook announce events** to followers. That spec covers them.
- **WhatsApp reaches her clients**: one message, with an attachment, sent to a list of clients, each receiving it in their own chat with their own details filled in. This spec covers WhatsApp.

## Why

Ouarda asked for it (2026-12-10, through the developer): she wants WhatsApp to "broadcast her messages to her clients and get in touch with them". Her clients already live in the dashboard, with their phone, cards and visits. Today, reaching several of them means one of two things. She can use a broadcast list on her phone, which can't say each client's name or card and only reaches people who saved her number. Or she can open one chat at a time, as the dashboard's renewal reminders do now (`lib/domain/clients/renewal.ts`, through `wa.me` links).

## Goals

1. She writes a message once, and inserts a client's details from a handful of fields by tapping them: first name, card, sessions left, card end date, last visit.
2. She attaches one photo, video or PDF.
3. She picks the clients from simple presets, such as "Active card" or "Card ends soon", then unticks or adds people one by one. She can save a list and reuse it.
4. Before sending she sees the message as one real client will get it, how many clients it goes to, who is left out and why, and roughly what it costs.
5. She taps Send once. The message goes out as soon as WhatsApp has approved its wording, and she sees per phone whether it was delivered and read, and why any failed.
6. Messages come from her usual studio number, and clients' replies reach her in the WhatsApp Business app on her phone, as today.

## Non-goals

- **An inbox.** Reading and replying to clients stays in her WhatsApp Business app. The dashboard stores none of her conversations (owner, 2026-12-10: "very simple").
- **Writing a different text for each client.** One message is filled in per client with their fields. A quick personal note still goes through the WhatsApp button already on each client's card and profile, from her phone.
- **Scheduling a message for later.** It goes out when she taps Send, after approval.
- **Several attachments in one message.** WhatsApp allows one per message. A carousel of photos is a possible later step.
- **Moving the existing renewal reminders** (Dashboard → Renewals, `wa.me` with a pre-written text) onto the API. They stay free, from her phone.
- **WhatsApp Channels, Status and groups.** Meta offers no official way to post to them, and the unofficial gateways that do risk a ban on her number.
- **Asking for consent on the website's booking form.** That is a later change in the website repo; this spec records consent in the dashboard.
- **Charts or campaign analytics** (AGENTS.md: no KPI charts). Counts per message are enough.

## Anti-goals (failures even if it "works")

- **A phone getting the same message twice,** because of a double tap, a retry, a webhook arriving twice, or several clients sharing that phone.
- **Messaging someone who hasn't agreed,** or who asked to stop.
- **Her number getting restricted or banned** by Meta. That rules out unofficial gateways and sending to people who didn't agree.
- **Health notes or anything private leaving the dashboard.** The fields she can insert are only first name, card, sessions left, card end date and last visit.
- **Storing her chats.** Meta sends the dashboard copies of her conversations (see Constraints). They are read only for opt-outs and then dropped.
- **Sending to real clients, or from her real number, on a developer's machine.**
- **A message going out that she didn't see.** She sees the preview and confirms before anything goes out; approval only releases what she confirmed.
- **A token leaving the server**: in a log, an API response, a client bundle or a commit. The repository is public.

## Constraints

- **Templates.** WhatsApp lets a business start a conversation only with a *template*: wording that Meta reviews first. Review usually takes minutes and at most 24 hours. Templates are created and sent through the WhatsApp Cloud API (Graph API, the same Meta app as Instagram and Facebook).
  - A template's text can't start or end with a field. The body holds up to 1,024 characters.
  - The values filled into fields can't contain line breaks or tabs. Ours are short (a name, a card, a date).
  - A template can have one media header: an image, a video or a document. The template defines its *kind*; the actual file is given at send time. A template is therefore reusable with a new attachment of the same kind.
  - Meta classes each template as Marketing or Utility, and may change the class it was submitted with.
- **Attachments** are fetched by Meta from a public HTTPS link, or uploaded to Meta first.
  - Images: JPEG or PNG, at most 5 MB.
  - Videos: MP4 with H.264 video and AAC audio, at most 16 MB. An iPhone records HEVC by default, which WhatsApp's API refuses, and most phone videos are larger than 16 MB. The owner chose no video conversion (2026-11-19), so the dashboard says when a video can't be sent.
  - Documents: PDF, at most 100 MB.
- **Cost.** Meta charges per delivered template message, by the recipient's country. For Morocco, from 1 October 2026, third-party rate cards give about $0.041 for Marketing and $0.023 for Utility; confirm against Meta's own rate card in the spike. Messages Meta holds back (below) aren't charged. A payment card must be on the WhatsApp account.
- **Meta's limits.**
  - A business can start conversations with a limited number of different people per 24 hours. New accounts typically start at 250, and the limit grows with use and business verification.
  - Meta also caps how many Marketing messages one person receives from all businesses, so some messages are not delivered (error 131049). The dashboard shows these as "WhatsApp held it back".
- **Consent.** Meta's policy requires that a person agreed to receive WhatsApp messages from the business, and Moroccan law 09-08 asks the same of direct marketing by electronic means. Each client's agreement is recorded, and every Marketing message carries a way to stop.
- **Keeping her number on her phone** ("coexistence"). Meta lets a number stay in the WhatsApp Business app while also connected to the Cloud API. Messages are mirrored both ways: what the dashboard sends appears in her chats, and her replies come back to the dashboard as copies. This is only offered through Meta's Embedded Signup, which Meta reserves for Solution Partners and Tech Providers. Whether a studio can connect its own number through its own app is not documented, so the spike tests it. Once connected:
  - her phone's broadcast lists become read-only, because the dashboard replaces them;
  - disappearing messages, view-once and live location are turned off in one-to-one chats;
  - groups, Status, Channels, calls, labels and quick replies stay as they are in the app;
  - linked devices are unlinked once and can be linked again (WhatsApp for Windows is not supported);
  - the number sends at most 20 messages a second;
  - the contacts sync (and, if she shares it, the chat history) must be started within 24 hours, or the connection has to be redone.
- **The server.** Vercel caps a request body at 4.5 MB, so an attachment goes up in 2 MB parts. The server puts them together, checks what they are, and uploads the file once to Meta, which gives back an id for every message. *Changed 2026-12-21:* the first design used Cloudflare R2, like Instagram. R2 has no bucket yet, Meta doesn't need a public link here, and a file meant for clients stays off the open web. All attachments together take at most 150 MB of the database, which bookings share; past that, a new one is refused. Sending 250 messages at a few per second fits in one function's time limit.
- **Production database and deploys** (AGENTS.md). Each slice's migration reaches production before its code ships. Develop against `jnanin-pg-dev`, Meta's free test number, and test recipients only.
- **Time and money.** Dates go through `lib/utils/time.ts`, in studio time. Meta's prices are in US dollars, so the estimate is shown in dollars ("about $1.60") and never mixed with MAD.

## Approaches considered

### How messages are sent

1. **WhatsApp's Cloud API, from the dashboard.** *Chosen by the owner (2026-12-10).* "Send to a list" is one tap, each client gets the message in their own chat, and the dashboard knows what was delivered. It costs per message, needs Meta's approval of each new wording, and needs consent per phone.
2. **Her phone, one client at a time.** The dashboard writes each client's message and she taps through `wa.me` links. It's free and needs no approval, but 80 clients means 80 round trips, and she attaches the file by hand each time. Rejected for lists; it stays for one-off notes.
3. **Her phone's own broadcast lists.** They can't personalise, they only reach clients who saved her number, they're capped at 256 people, and they're kept by hand on the phone. That's what this project improves on.

### Which number the messages come from

1. **Her own studio number, through the studio's own Meta app (coexistence).** *Chosen, if Meta allows it.* No monthly fee, clients recognise the number, and replies reach her phone. It may need Meta to verify the studio's business documents and to review the app, and her papers as a sole trader may or may not be accepted.
2. **Her own number, through an outside WhatsApp partner** (360dialog and others). It works without our app being a Tech Provider, but costs about €25–49 a month on top of Meta's fees, and messages pass through the partner. *Rejected by the owner (2026-12-10).*
3. **A second number only for these messages.** *The owner's fallback (2026-12-10)* if option 1 fails. Any number can be connected directly to the Cloud API, without partner status. Its drawback: the number lives only in the API, so clients' replies to it can't be read on her phone. Every message therefore carries a button, **Écrire à Ouarda**, that opens the website's Studio page, where a WhatsApp link opens a chat with her usual number. (Meta refuses a button that links straight to WhatsApp; see the spike outcome in section 0.)

## What the owner decided

- WhatsApp is for **her clients**: one message, with one attachment, to a list of clients (2026-12-10).
- The message is **the same text filled in per client** from a small set of fields she taps to insert, never braces she has to type (2026-12-10).
- It's **sent from the dashboard through WhatsApp's API** (2026-12-10).
- **Her own number first. If Meta refuses, a second number for announcements**, with a button to her usual number. Not a paid partner (2026-12-10).
- **One message per phone** (2026-12-10). A mother and her two children on one phone get one message, filled in for one of them (section 3). Agreeing and stopping belong to the phone.
- *Spec author's call, open to correction:* if Meta allows her own number only after verifying the business and reviewing the app, **we wait for it** rather than go live on a second number and move later. Slices 1 and 2 are built and tested on Meta's test number meanwhile; only going live waits. Clients then never see the number change.
- Instagram and Facebook stay for **posting events** (2026-12-10).

## The design

### 0. First, prove it (spike, in the same session as the Instagram spike)

The spike runs on a test Meta app in the developer's own Business portfolio, so it doesn't wait for the studio's. The production app, owned by the studio's portfolio, later gets the same setup: the WhatsApp product next to Facebook Login for Business.

The developer plays both sides with two of their own numbers. They're kept only in the developer's `.env.local` (`WHATSAPP_TEST_RECIPIENTS`), never in the repository:

- **The studio:** a number on the WhatsApp Business app.
- **A client:** a number on regular WhatsApp. It is the test recipient, and it is where the Stop button and typed replies are tried.

Connecting the Business number through coexistence changes that phone as described in Constraints: broadcast lists read-only, linked devices unlinked once, disappearing messages off. It is undone in the app under Settings → Account → Business Platform → Disconnect.

With the app in Development mode, Meta's free test number, and the developer's numbers, confirm:

- **Coexistence through our own app.** Configure Embedded Signup with `featureType: "whatsapp_business_app_onboarding"`, and connect the developer's WhatsApp Business number. Find out whether this works without Tech Provider status, business verification or App Review. If it needs them, find out what Meta asks for and whether her sole-trader documents qualify.
  - If it can't be done, write that down: the design switches to the second number (Approaches, option 3), and nothing else changes.
- **Templates:** create one with named fields (`parameter_format: "NAMED"`), an image header, and a quick-reply button. Note how long review took, which class Meta gave it, and how the example header file must be supplied (Meta's resumable upload).
- **Sending:** send it with the image as a link on `media.jnaninyoga.com`. Then try the same with an MP4 (H.264), a PDF and an HEVC video, and write down what Meta refuses.
- **Webhooks:** they reach a public URL and carry the `X-Hub-Signature-256` signature. Note the status sequence (`sent`, `delivered`, `read`, `failed`), the pricing fields, the template status update, and the button reply.
- **With coexistence:** that a message sent by the API shows in the app's chat, and what echoes and history the webhook receives.
- **The limits:** the per-day limit the test account starts at, and Meta's Morocco rates on its own rate card.

Record the outcome in this spec.

**Spike outcome so far (2026-12-10 and 2026-12-21, on Meta's test number, Graph `v25.0`, then `v27.0`, the app's current version):**

- **Templates work as designed:** named fields, the footer and the **Stop** quick reply were approved, classed Marketing. Review took more than 16 minutes and was finished when next checked on 2026-12-21. The screens must not promise minutes.
- **A button may not link to `wa.me`:** Meta refuses the template at creation (error 100, subcode 2388081). A button to `https://jnaninyoga.com/` was approved.
- **The app must be subscribed to the WhatsApp account** (`POST /{waba_id}/subscribed_apps`), or no webhook arrives, even with the callback verified. Connecting any number includes this step.
- **Statuses arrive out of order:** `delivered` came before `sent` for the same message. A status only ever moves forward.
- **Pricing comes with each status:** `billable`, `pricing_model` ("PMP"), and `category` ("marketing" or "utility").
- **The Stop button** arrives as a message of type `button`, with `button.payload` "STOP" and `context.id` holding the `wamid` it answers. Both identify the phone to stop: some countries' numbers come back written another way than the one we wrote to. **A typed "stop"** arrives as an ordinary `text` message.
- **The daily limit** starts at `TIER_250`.
- **The client's chat shows** "This business uses a secure service from Meta to manage this chat". Ouarda should know before going live.
- **Coexistence is refused for our test app (2026-12-21).** With Embedded Signup v5, Meta's window stops before asking for a number: "… can't onboard customers at the moment". Meta documents no cause for that screen. It fits its written rule that the app must belong to a Solution Partner or Tech Provider, and the test app's portfolio is neither verified nor a Tech Provider. So her own number needs, in this order: her business verified by Meta, App Review with advanced access to `whatsapp_business_management` and `whatsapp_business_messaging` (two screen recordings), then Tech Provider onboarding.
- **Embedded Signup is at v5:** `extras: { version: "v5" }`, where connecting a WhatsApp Business app is on by default. A request without a version is served as v4.
- **Not yet known:** whether her sole-trader documents pass business verification (Meta's list for Morocco couldn't be read), and whether the signup code can be exchanged: a request without `redirect_uri`, the form Meta documents, failed with error 100, subcode 36008, in a v4 window. The build uses the documented form; the first real connection proves it or not.
- **What Meta's window returns for a WhatsApp Business app number is only the account's id** (event `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`), so the number is read from `/{waba_id}/phone_numbers`. The number is never registered (`/register`): it already is.
- **The configuration decides how long the token lives.** The test one was made from the template whose tokens expire after 60 days, so the connection would lapse every two months. Make the studio's with tokens that never expire.
- **Attachments:** Meta took a photo and a PDF uploaded as media, and wordings with an image, a video and a document header, each with a real file as its example (2026-12-21). Their review is pending, so no message with an attachment has reached a phone yet.

### 1. Data

A phone is the unit for everything WhatsApp: the person holding it is who agrees, who stops, and who receives. Several clients can share one (a mother and her children), and `clients.phone` isn't unique. A phone is identified by `phoneKey` (`lib/domain/requests/phone.ts`), so "06 61…" and "+212 6 61…" are the same phone.

**`whatsapp_phones`**: agreement per phone.

| Column | Notes |
| --- | --- |
| `phone_key` | primary key: `phoneKey(phone)` |
| `ok_at` | when she recorded that the person agreed; null when not asked or not agreed |
| `ok_how` | enum `in_person`, `whatsapp`, `form`: how they agreed |
| `stop_at` | when the person asked to stop (the button, a stop word, or she recorded it). It overrides `ok_at` until she records a new agreement |
| `updated_at` | |

A phone with no row hasn't been asked. When she changes a client's phone, the new phone's agreement applies, because it is a different person's.

**`whatsapp_connection`**: the studio's single connection.

| Column | Notes |
| --- | --- |
| `id` | text primary key, always `"whatsapp"` |
| `mode` | enum `own_number`, `second_number` |
| `waba_id`, `phone_number_id` | Meta's WhatsApp account and number ids |
| `display_phone`, `display_name` | as Meta shows them, for Settings |
| `token` | the business token, **encrypted** with the same helper and key as the Instagram connection |
| `reply_phone` | `second_number` only: her usual number, for the automatic answer (section 6) |
| `connected_at`, `checked_at`, `broken_at` | as for Instagram |

The encryption key, `META_TOKEN_KEY`, is shared by both Meta connections (the Instagram spec called it `SOCIAL_TOKEN_KEY` before 2026-12-10).

**`whatsapp_templates`**: wordings submitted to Meta, reused when she sends the same text again.

| Column | Notes |
| --- | --- |
| `id` | uuid |
| `body` | the text with named fields (`{{first_name}}` …), as submitted |
| `header` | enum `none`, `image`, `video`, `document` |
| `language` | `fr` (see section 3) |
| `fingerprint` | hash of body, header, language and button; unique, so the same wording is submitted once |
| `meta_name`, `meta_id` | Meta's template name (`jy_<short id>`) and id |
| `category` | what Meta settled on: `marketing`, `utility` |
| `status` | enum `pending`, `approved`, `rejected`, `paused`, `disabled` |
| `rejected_reason` | Meta's reason, shown in her words |
| `created_at`, `decided_at` | |

**`whatsapp_sends`**: one per message she sends to a list.

| Column | Notes |
| --- | --- |
| `id` | uuid |
| `template_id` | references `whatsapp_templates` |
| `text` | the message as she wrote it, with her field chips, to show back to her |
| `file_id` | references `whatsapp_files`; null without an attachment |
| `status` | enum `waiting_approval`, `sending`, `sent`, `refused`, `cancelled` |
| `created_by`, `created_at`, `sent_at` | |

**`whatsapp_messages`**: one per phone in a send.

| Column | Notes |
| --- | --- |
| `id` | uuid |
| `send_id` | references `whatsapp_sends` (cascade) |
| `phone_key` | the phone it went to |
| `phone` | E.164 at send time (`toE164`) |
| `client_id` | the client it was filled in for (section 3); set null if that client is deleted |
| `client_ids` | uuid[]: every picked client on that phone, so each one's profile lists the message |
| `fields` | jsonb: the values filled in |
| `wamid` | Meta's message id, unique |
| `status` | enum `queued`, `sent`, `delivered`, `read`, `failed`, `held_back` |
| `error_code`, `error` | Meta's code, and the reason in her words |
| `updated_at` | |

A unique index on `(send_id, phone_key)` means a phone is in a send once. A row is only sent while it is `queued`, claimed with `UPDATE … WHERE status = 'queued' RETURNING`, so two workers or a retry never send the same row twice. A status from a webhook only moves forward (`sent` → `delivered` → `read`), so a late or repeated webhook never moves it back.

**`whatsapp_files`**: an attachment, complete and checked. Its kind, type, name, size, a small picture of a photo, and Meta's media id with the number and date it was made for. The row stays with the message.

**`whatsapp_file_parts`**: its bytes, in 2 MB parts, deleted after 30 days (when Meta forgets its copy too), or after a day when the file was never sent.

**`client_lists`**: lists she saves.

| Column | Notes |
| --- | --- |
| `id` | uuid |
| `name` | "Cours enfants mercredi" |
| `client_ids` | uuid[]: the clients she picked; a deleted client simply drops out |
| `created_at`, `updated_at` | |

### 2. The WhatsApp client (`services/whatsapp/`)

It sits beside `services/meta/` (Instagram and Facebook) and reuses its Graph helper: the same pinned version, `appsecret_proof`, timeout and error kinds. It uses plain `fetch` and no SDK, and takes a `fetch` so tests run without the network.

- `templates.ts`: create a template (body with named fields and examples, optional media header with an example file handle, optional footer, buttons), read its status, and delete it.
- `messages.ts`: send a template message to one number, with the header's uploaded media id and the named field values; returns the `wamid`.
- `media.ts`: upload a file for the number that sends it, or as the example of a new wording.
- `webhook.ts`: check the `X-Hub-Signature-256` signature (HMAC-SHA256 of the raw body with `META_APP_SECRET`, compared in constant time), then parse the events this project uses: message statuses, template status updates, button replies, and (coexistence) account updates. Everything else is acknowledged and dropped.
- `signup.ts` (own number): exchange the Embedded Signup code for the business token, subscribe the app to the WhatsApp account's webhooks, and start the contacts sync (and the history sync, whose payloads are dropped) within the 24 hours Meta allows.

Errors map to her words: the number isn't on WhatsApp (131026), WhatsApp held it back (131049), the connection lapsed (190), the daily limit is reached, the attachment was refused, WhatsApp is unavailable.

### 3. The message: fields, wording, language

The fields are defined once, in `lib/domain/whatsapp/fields.ts`, as pure functions of a client with their cards and visits:

| Chip she taps | Named field | Value (French, as the studio writes it) | Needs |
| --- | --- | --- | --- |
| First name | `first_name` | the first word of the client's name, as written ("Fatima") | always there |
| Card | `card` | the membership name of the card check-in would use (the usable card that ends soonest) | an active card |
| Sessions left | `sessions_left` | "3" | an active card |
| Card ends | `card_ends` | "15 janvier" | an active card with an end date |
| Last visit | `last_visit` | "3 décembre" | at least one check-in |

In the editor, a field shows as a chip inside the text, never as braces. The text is French by default. A Language picker (Français, English, العربية) sets the template's language, because Meta checks that the text matches it. All five values stay in French whatever the language: the studio writes dates and card names in French.

The editor stops her from sending when:

- the text starts or ends with a field. It says "Start and end with your own words", because WhatsApp refuses such a template;
- the text is longer than 1,024 characters;
- the text is empty.

Every message ends with a footer and one or two buttons that she doesn't type:

- Footer, for Marketing: "Pour ne plus recevoir ces messages, touchez Stop." (or the template language's equivalent).
- Button **Stop** (quick reply): sets `stop_at` on that phone.
- Button **Écrire à Ouarda** (URL `https://jnaninyoga.com/studio/`, or `/en/studio/` in English): only in `second_number` mode.

**Who a shared phone's message is filled in for.** When several picked clients share a phone, it gets one message (owner, 2026-12-10). It is filled in for the oldest of them (by `birth_date`) who has every field the text uses. That's usually the parent when she is a client herself, otherwise the eldest child. If none of them has every field, the phone is left out with "Missing a field". A card reminder therefore covers one card per phone; for a second child's card she sends another message to that child alone.

A child usually has a parent's phone. The preview then shows the message as the parent will read it, with the child's first name, so she can word it accordingly ("Bonjour, il reste à [First name]…").

### 4. Picking the clients

The "To" step starts from a preset, then she unticks clients or adds them by searching:

| Preset | Who |
| --- | --- |
| Everyone who agreed | every client whose phone has `ok_at` and no later `stop_at` |
| Active card | a card with credits left that hasn't ended |
| Card ends soon | the Renewals rule: an active card ending within `RENEW_WITHIN_DAYS` (7), or with `LOW_CREDITS` or fewer (`lib/domain/clients/renewal.ts`) |
| Card ended | no active card, and the last one ended in the past 3 months |
| Came recently | a check-in in the past 30 days |
| Children | under 16 on `birth_date` |
| A saved list | one of `client_lists` |

The picked clients are then grouped by phone: the count on Send is phones, not clients ("Send to 39 phones · 42 clients"). A shared phone shows as one line: "Amina, Yasmine, Adam · one message, for Amina".

The step always shows who is left out, in groups, with the reason:

- **Hasn't agreed:** each phone has **They agreed**, which records `ok_at` with how, for everyone on that phone. A note says "Only mark people who told you yes". There is no "mark everyone".
- **Asked to stop.**
- **Phone can't be used:** `phoneKey` returns nothing.
- **Missing a field:** for example, no client on that phone has an active card when the text uses [Card].

**Save as list** stores the clients currently ticked.

### 5. Sending (`lib/actions/whatsapp.ts`)

`sendWhatsappAction({ id, text, language, fileId, clientIds })`:

1. `await requireUser()`; validate (`lib/validators/whatsapp.ts`).
2. Refuse, in her words, when:
   - there is no connection, or it has lapsed;
   - the attachment is no longer kept (its type and size were checked when it went up);
   - a picked phone hasn't agreed or asked to stop, or no client on it has a field the text uses;
   - the phones exceed today's limit. She's told how many she can send today.
3. Find or create the template by its fingerprint. Group the picked clients by phone (section 3). Insert the send and one `queued` message per phone, with its field values, in one transaction.
4. **Approved template:** send now, in `after()`.
   **New template:** submit it. The send waits as `waiting_approval`, and she sees "WhatsApp is checking your message. It goes out as soon as it's approved." It can take up to a day. She can **Cancel** while it waits.
5. **When Meta approves it** (the template-status webhook, or the next check): send every waiting send that uses it.
   **When Meta refuses it:** mark them `refused`, notify her with the reason, and keep the text so she can edit and send again. An edit is a new wording and a new review.
6. Just before writing to a phone, its agreement is checked again: someone can stop while a message waits for approval. Sending claims queued rows a few at a time and posts each, staying under Meta's rate. The `wamid` is stored, and the send becomes `sent` when no row is queued. If the function stops midway, a morning cron (`/api/cron/whatsapp`, 9:00 UTC) and the send's page (**Resume sending**) pick up what's left. A message approved between 21:00 and 9:00 studio time, more than an hour after she wrote it, waits for that morning pass (or her **Send now**): no phone rings at night because Meta decided at night. The website's cron runs at 3:00, so it isn't used for this. *Added 2026-12-21:* a message goes out by itself on the day she wrote it or the next, never later. After that, "class is cancelled tomorrow" is no longer true, so an approved or paused message waits for her **Send now** or **Resume sending**. Batches of 10 leave at least 0.6 seconds apart, under the 20 messages a second her own number may send.
7. A phone notification (the existing push, `lib/notifications/push.ts`) says "Sent to 39 phones", why it was refused, why it paused, or that it was approved and waits for the morning or for her. The same reason is only told once.

An unexpected failure is logged with `logServerError(scope, error)`, never with the token or a client's phone, and returned as `{ error, ref }`.

### 6. The webhook (`app/api/whatsapp/webhook/route.ts`)

- `GET` answers Meta's verification with `hub.challenge` when `hub.verify_token` matches `WHATSAPP_WEBHOOK_VERIFY_TOKEN`.
- `POST` checks the signature on the raw body first and answers 401 if it fails. It then handles:
  - statuses (`wamid`): move the message's status forward; store the failure code and reason;
  - template status: update `whatsapp_templates`; release or refuse waiting sends (section 5);
  - the **Stop** button: set `stop_at` on the sender's phone (`phoneKey` of the `from` number), which stops every client on it;
  - a typed reply: if its whole text is a stop word ("stop", "arrêt", "arrêter", "désabonner", "unsubscribe", "توقف"), it counts as **Stop**. In `second_number` mode, any other typed reply gets one automatic answer, at most once per phone per day: "Ce numéro envoie seulement les annonces du studio. Pour écrire à Ouarda : `https://wa.me/<reply_phone>`". The reply's text is never stored. *(Spec author's call, 2026-12-10: nobody reads the second number, so a question must not vanish and a typed "stop" must count.)*
  - coexistence events: account updates mark the connection lapsed when disconnected. Echoes and history are dropped unread.
- It saves what Meta reports before answering, and answers 500 when that fails: Meta then sends it again, so a **Stop** survives a database outage. Every handler can run twice without harm. Sending the messages that waited for an approval runs in `after()`, because it takes longer than Meta waits.
- `proxy.ts` lets `/api/whatsapp/webhook` through signed out, as it does `/api/public/`. The route guards itself.

### 7. Screens

**Messages** (`/messages`, in the sidebar after Clients; "Message" in the **+** quick actions):

- the list of sends, newest first. Each shows the first line, the attachment's icon, the date, and "39 sent · 37 delivered · 21 read · 2 failed", or "Waiting for WhatsApp's approval", or "Refused: <reason>";
- **New message**.

**New message** (`FormSheet`, a drawer on her phone) has three steps on one scrolling form:

```text
Message
┌───────────────────────────────────────────────┐
│ Bonjour [First name], il vous reste           │
│ [Sessions left] séances sur [Card], valable   │
│ jusqu'au [Card ends]. À très vite au studio ! │
└───────────────────────────────────────────────┘
Insert:  [First name] [Card] [Sessions left] [Card ends] [Last visit]
Language: Français ▾        Attachment: 📎 planning-decembre.jpg  ✕

To: Active cards ▾                       42 clients · 40 phones
    ✓ Fatima B.   ✓ Salma E.   ✓ …            + Add a client
    ✓ Amina, Yasmine · one message, for Amina
    Left out (3): Hasn't agreed (2) · No active card (1)  ›

Preview for Fatima B.
    "Bonjour Fatima, il vous reste 3 séances sur Carte 10, …"
    Stop

[ Send to 37 phones · about $1.50 ]
```

**Send** opens `useConfirm()` with the phone count: "Send to 37 phones on WhatsApp? Each gets it in their own chat."

**A send's page** (`/messages/[id]`): the message as sent, then one row per phone (the client names on it, status, time, the reason for a failure), filterable by status. **Resume sending** appears when rows are still queued. A failed row offers nothing to retry automatically; she can include that client in a new message.

**On a client's profile**, a "WhatsApp" section (the shared section pattern) shows:

- their phone's agreement, with **They agreed** or **They asked to stop**, the date and how, and who else is on that phone ("Shared with Yasmine, Adam");
- the messages that reached their phone, with status;
- **Send a message**, which opens New message with this client picked.

The client form gets the same agreement switch, with "how". It sets the agreement of the phone typed in the form: typing a new number turns it off, because nobody asked that one yet. The form never undoes a Stop, whoever the phone is given to; only **They agreed again** on the profile does.

**Settings → WhatsApp** (`/settings/whatsapp`):

- **Not connected:** what it does, and **Connect my WhatsApp Business number** (Embedded Signup). In `second_number` mode, the developer connects with a script instead (section 9), and this page only shows the state.
- **Connected:** the number and name, the mode, today's limit, a reminder that her phone's broadcast lists are now read-only, and **Disconnect** (how to disconnect in the app, for coexistence).
- **Lapsed:** "WhatsApp needs reconnecting", with **Reconnect**.

Every state on every screen has a phone layout first, checked at 320 px, 390 px and desktop.

### 8. Development and testing safety

- Development uses its own Meta test WhatsApp account and Meta's free test number. That number only delivers to up to five verified numbers, so a real client can't receive a test.
- The developer tests both sides with their own two numbers (section 0): a WhatsApp Business number as the studio, and a regular WhatsApp number as a client. Local clients in `jnanin-pg-dev` carry those numbers, never real clients' numbers. The numbers live only in `.env.local`.
- Outside production, the sender refuses any phone that isn't in `WHATSAPP_TEST_RECIPIENTS`, as a second lock. This covers a developer whose `.env.local` points at a copy of real clients. A phone the lock refuses stays in line, and the message pauses, so nothing is lost if a preview deploy ever shares the production database.
- Webhooks reach a developer's machine through a tunnel (for example `cloudflared`), on its own Meta test app.

### 9. Security and privacy

- Every server action starts with `requireUser()`. The webhook checks Meta's signature before reading anything. The Embedded Signup callback is a server action called from the signed-in Settings page.
- The token is decrypted only inside `services/whatsapp/` calls, is never sent to the browser, and is never logged. Client phones are never logged either (`withoutVisitorData` style).
- What goes to Meta: each picked client's phone, the five field values, the message and its attachment. Nothing else from their record.
- In `second_number` mode, the developer stores the connection with a one-off script (`scripts/whatsapp-connect.ts`), using a System User token from the studio's Business portfolio. No token is ever typed into a page.
- `.env.example` gains a "WhatsApp" section: `WHATSAPP_CONFIG_ID` (Embedded Signup), `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_TEST_RECIPIENTS`. It shares `META_APP_ID`, `META_APP_SECRET` and `META_TOKEN_KEY` with the Instagram section.

### 10. Delivery order

Each slice is one PR. Its migration reaches production before its code ships.

0. **Spike** (section 0), with the Instagram spike. Nothing merged; the outcome is written into both specs.
1. **Agreement and connection.**
   - Data: `whatsapp_phones` (agreement per phone) and `whatsapp_connection`.
   - Client side: the agreement on the client form and profile.
   - WhatsApp side: `services/whatsapp/` (signature, templates, messages), the webhook with statuses, and Settings → WhatsApp.
   - Useful on its own: she can start recording who agreed before anything sends.
2. **Messages, text only.** The fields, the editor, presets and saved lists, templates and approval, sending, the send's page, the profile's message history, the Stop button, and notifications.
3. **Attachments.** Photo, video and PDF, through the dashboard and Meta (see Constraints). R2 comes with Instagram, which only fetches from public links.

Order across both projects: spike → WhatsApp 1, 2 and 3 → Instagram slices 1–5.

### 11. Verifying it

- **Unit tests** (Vitest):
  - each field's value for clients with no card, an expired card, two cards and no visits;
  - the text checks (starts or ends with a field, length) and the chip-to-named-field conversion both ways;
  - the fingerprint is the same for the same wording;
  - who each preset includes and who is left out, with the reason;
  - grouping by phone: one message per shared phone, filled in for the oldest client with every field, and left out when none has them;
  - the webhook's signature check (valid, tampered, missing) and status ordering (a late `delivered` after `read` changes nothing);
  - error mapping, with a fake `fetch`.
- **The local database harness** (AGENTS.md), with a fake Meta:
  - two workers sending one send, where each client gets one message;
  - a duplicated webhook;
  - approval releasing a waiting send;
  - a refusal;
  - Stop recording the opt-out.
- **The browser:** New message, a send's page, the profile section and Settings on `/dev/playground` at 320 px, 390 px and desktop, with no sideways scroll; reduced motion.
- **End to end, with the test number:** send to two test phones, with and without an attachment, and watch delivered and read arrive. Tap Stop and see the client left out next time.
- **CI:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:check`, `pnpm build`.
- **In production:** her first real message, to herself and one client who agreed, with her approval.

## What the owner needs to provide

- **Her studio number on the WhatsApp Business app** (version 2.24.17 or later), not regular WhatsApp. If it's on regular WhatsApp, she switches to the Business app first; her chats move with her.
- **The studio's Business portfolio** (shared with the Instagram spec), and her business documents if Meta asks to verify it.
- **A payment card on the WhatsApp account,** since Meta bills per message.
- **Her clients' agreement,** recorded as she asks them.
- **For the fallback only:** a second SIM number that has never been on WhatsApp, or has been removed from it, and approval of its display name, "Jnanin Yoga".
- Her approval of the **first real send**.

The developer provides the Meta app's WhatsApp setup, the Embedded Signup configuration, the test accounts, the webhook, and the Vercel variables.

## Left to the builder

- The chip editor's implementation (a contenteditable with atomic chips, or a textarea with tokens), as long as fields can't be half-deleted and screen readers read them.
- The send pace, and the batch size claimed per round.
- The exact wording of each error, in her words.
- The rate table used for the estimate, and how foreign numbers are estimated.
- The Graph API version pinned (shared with `services/meta/`).

## Sources

- [Meta: Embedded Signup, onboarding WhatsApp Business app users](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users) and [overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview)
- [Meta: template review](https://developers.secure.facebook.com/documentation/business-messaging/whatsapp/templates/template-review/)
- [Z-API: coexistence without a partner](https://omni.z-api.io/academy/articles/whatsapp-coexistence-without-bsp/)
- [Formbeep: WhatsApp rate card, Oct 2026](https://formbeep.com/whatsapp-api-pricing/) and [YCloud: pricing from 1 October 2026](https://www.ycloud.com/blog/whatsapp-api-message-pricing-update-effective-october-1-2026)
- [WabaCRM: no line breaks in field values](https://wabacrm.com/blog/whatsapp-template-parameter-newline-tab-error)
- [DEV: coexistence history sync and message echoes](https://dev.to/wapgrowai/whatsapp-coexistence-for-developers-history-sync-message-echoes-and-contacts-without-breaking-1111)
- [360dialog pricing](https://360dialog.com/pricing), for the approach not taken
