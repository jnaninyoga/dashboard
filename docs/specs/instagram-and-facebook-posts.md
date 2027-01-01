# Design: post an outdoor session, with its photos and videos, to the website, Instagram and Facebook

Status: approved 2026-11-19, with the owner's answers below (scope widened the same day to several photos and videos). Slice 1 (photos) built 2027-01-01 ([plan](../superpowers/plans/2027-01-01-event-media.md)); slices 0 and 2–5 are not. Slice 1's calls, against what follows:

- No move script: production had no outdoor session and no photo on 2027-01-01. The old photo address only sends the website to the R2 cover; a photo saved in the database the old way is never shown again (owner's call, 2027-01-01: photos don't live in the 500 MB database), and the table is dropped right after slice 1 deploys.
- The caption's wording follows the website exactly ("Samedi 27 juin, 8h – 10h", "350 Dh"), not the "·" and "8am" of the example in section 5.
- Until slice 2, hashtags are the default set, and the section offers **Copy caption** and **Save photos** (the phone's share sheet, or a download): Instagram gets the 4:5 JPEGs, Facebook the website's photos as JPEG.
- Adding several photos rebuilds the website once, at the end.
- Locally, RustFS stands in for R2 (MinIO's images are gone); `scripts/media-bucket.ts` sets the bucket's CORS (PUT and GET from the dashboard only; GET lets her browser redraw a photo she reframes).
- The dashboard reads a stored photo at an address of its own (`?for=dashboard`), so a copy cached without the CORS header (by her browser, or by Cloudflare for the website's visitors) never meets it.
- Instagram's 4:5 copy is drawn from the photo as taken when she adds it (a phone's landscape gives 1080 × 1350). Reframed later, it comes from the stored 1600 px, so a landscape's is smaller (960 × 1200 for 4:3), never enlarged. The frame rounds toward wider, never under 4:5.
- An upload that stops moving for 30 seconds is given up, with a message.
- **Rollout, in this order** (final review): (1) the website's PR, whose CSP allows `https://media.jnaninyoga.com` before the old photo address redirects there (it reads `media` only when present, so it works on today's data); (2) the production bucket `events-media` (created 2027-01-01) on the studio's Cloudflare account, public on the custom domain `media.jnaninyoga.com`, with its CORS rule pasted in its settings (AGENTS.md) and an Object Read & Write token for it alone; (3) slice 0's storage checks on real R2: an upload from her iPhone, a wrong-size upload refused, and reframe and **Save photos** for Facebook after the website has shown the photo; (4) a recheck that production still has no `session_photos` row (one would no longer show, and her Photos section can't see it); (5) migration 0011 on production; (6) the five `R2_`/`MEDIA_` variables in Vercel; (7) merge and deploy the dashboard; (8) one real photo from her phone; (9) migration 0012, which drops `session_photos` and refuses while a row is left, on production, then its PR. Until (7), she keeps the single photo she has today.

Two repositories are involved, as in [website-from-the-command-center.md](website-from-the-command-center.md): the dashboard (this repo) and the website (`jnaninyoga/jnaninyoga`, static on Cloudflare Pages). An outdoor session is already the event the website shows, with its French and English text, place, price, one photo, and page at `jnaninyoga.com/evenements/<slug>/`.

This spec adds two things. An event gets **several photos and videos**, and the website shows them. From the session's page, Ouarda **posts it to the studio's Instagram account and Facebook Page** in one go.

## Why

Ouarda asked for it herself: she wants to tap Post and have the event go out on Instagram and on the website, with photos or videos. Today, announcing an outdoor session means writing it twice more. She opens Instagram, finds the photos, rewrites the date, place and price, then does it again on Facebook, on her phone, between classes. The facts are already in the dashboard, and the website already shows the event; the media and the posting are what's missing.

## Goals

1. She adds photos and videos to an outdoor session from her phone, and the event's page on the website shows them within a few minutes.
2. From that session she posts to Instagram and Facebook with two taps (Post, then confirm), and sees a link to each post. A photo post shows its link within about 20 seconds; a video, once Instagram has processed it.
3. The post is drafted for her: the media she picks (up to 10), each photo framed for Instagram, and a caption in French then English with the title, day, time, place, price, description and how to book. She can edit the caption before posting.
4. She connects the studio's Instagram and Facebook once, in Settings, and is told plainly when the connection needs renewing.
5. When Instagram and Facebook can't be reached or the connection has lapsed, she can still copy the caption and download the media, and post them herself.

## Non-goals

- **Posts about anything other than an outdoor session** (a class, a moment, a retreat), and a journal or gallery page for them on the website. The owner chose events only (2026-11-19).
- **Converting videos.** Videos are stored and served as she recorded them (see Constraints).
- **Scheduling posts for later.** She posts when she taps Post.
- **Stories,** and editing a video (trimming, cropping, music, covers beyond a frame of the video).
- **Editing or deleting a post from the dashboard.** She does that in the apps; the dashboard links to each post.
- **Comments, messages, insights or follower counts.** No KPI charts (AGENTS.md).
- **Other networks** (TikTok, WhatsApp Channels and Status, which have no official API) and AI-written captions. Messages to clients on WhatsApp are their own project, sharing this one's Meta app: [whatsapp-messages.md](whatsapp-messages.md) (2026-12-10).

## Anti-goals (failures even if it "works")

- **Posting something she didn't see.** Every post is previewed and confirmed. Nothing posts on its own.
- **Posting twice** because of a double tap, a second tab or a retry.
- **A lapsed connection failing silently.** She learns it from Settings, or from the session's page before she taps Post, never from followers.
- **A broken video player on the website.** A video a visitor's browser can't play shows its picture instead (see section 8).
- **A token or storage key leaving the server**: in a log, an API response, a client bundle or a commit. The repository is public.
- **Posting to her real accounts, or writing to the production media bucket, from a developer's machine.**
- **One network's failure undoing the other's post,** or a slow Meta blocking her page.

## Constraints

- **Meta fetches the media itself** from public URLs, so the media must be reachable from the internet.
  - Instagram photos must be JPEGs of at most 8 MB, between 4:5 (portrait) and 1.91:1 (landscape).
  - In a carousel (2 to 10 items, photos and videos mixed), Instagram crops every item to the first one's shape.
  - A single video becomes a Reel (`media_type=REELS`). Instagram takes a while to process it before it can be published.
  - The exact video limits (size, length, codecs) are not consistent across Meta's pages; slice 0 confirms them.
- **Facebook can't mix photos and a video in one post.** Photos go in one post together; a video goes alone.
- **Uploads can't go through the dashboard's server.** Vercel caps a request body at 4.5 MB, and a phone video is tens or hundreds of MB. Her phone uploads straight to storage with a short-lived signed URL. Photos are still made web-sized in her browser first, as today (`lib/utils/photo.ts`, longest side 1600 px).
- **Videos are not converted** (owner, 2026-11-19: Cloudflare R2's free tier, no conversion). An iPhone records HEVC by default. Safari plays it, but some browsers don't (Firefox, some Android phones and older computers). Instagram and Facebook accept it, which slice 0 confirms. Recording in "Most Compatible" (H.264) avoids the problem; the dashboard says so where she adds a video.
- **Storage.** Cloudflare R2's free tier covers 10 GB stored, with free delivery. Ten 1-minute phone videos a month at around 100 MB each fill it in about a year, so the dashboard shows how much is used (section 1). A public bucket needs a custom domain on a Cloudflare zone (`media.jnaninyoga.com`). Cloudflare's `r2.dev` address is rate-limited and only for development.
- **Instagram captions** hold up to 2,200 characters and 30 hashtags, and links in them can't be clicked ("lien en bio"). Facebook captions can carry a clickable link.
- **Meta's app rules.** Posting needs a Meta app with Facebook Login for Business. In Development mode, only people with a role on the app can connect. That suits a single-owner studio and should avoid App Review, which slice 0 confirms. Instagram must be a professional account linked to the studio's Facebook Page, and the person connecting must manage that Page. Meta caps posts made through the API at 50–100 per account per day; she posts a few a month.
- **Production database and deploys** (AGENTS.md). Each slice's migration reaches production before its code ships. Develop against `jnanin-pg-dev` and a separate development bucket.
- **Time and money.** Studio time goes through `lib/utils/time.ts` and is never a hard-coded offset. The caption writes prices like the website ("350 Dh"); the dashboard's own screens keep MAD.

## Approaches considered

### Posting

1. **The dashboard posts through Meta's Graph API.** *Chosen.* It's one tap inside the screen she already uses for the session, with no new service or fee, and nothing leaves for a third party. The cost is a Meta app to set up and a connection that occasionally needs renewing.
2. **A scheduling service** (Postiz, Buffer, Make). Faster to wire up, but it's another account and a monthly fee, the event's data passes through a third party, and her day moves to another app.
3. **A share kit only** ("Copy caption", "Download media", then Meta Business Suite). No Meta app, but 6–8 taps across two apps. It is kept as the fallback whenever the connection is down.

### Media storage

1. **Cloudflare R2, free tier, no conversion.** *Chosen by the owner.* Free within 10 GB, with free delivery, on the Cloudflare account the website already uses. Some browsers can't play iPhone videos (see Constraints).
2. **Cloudflare Stream.** It converts every video so it plays everywhere, and makes thumbnails. But it's a new paid service, at $5 per 1,000 minutes stored and $1 per 1,000 minutes watched.
3. **The database, as the single photo is today** (`session_photos`, bytes in Postgres). That's fine for one small photo per event. Several photos would fill the free database, videos are out of the question, and every image would be served through Vercel functions.

## What the owner decided

- One action posts the session to **both** her Instagram account and her Facebook Page (2026-11-19).
- What gets posted is an **outdoor session that's on the website**, with **several photos and/or videos**. Posts about anything else are out (2026-11-19).
- **The website shows the event's photos and videos.** The website side happens when she saves, as it does today: there's no separate "post to the website". Post sends the event to Instagram and Facebook.
- **Media live on Cloudflare R2's free tier,** and videos are not converted.
- **The caption is in French, then English** when the English text is written.
- **Prices in the caption stay as the website writes them:** "350 Dh".
- **Hashtags:** a short set she edits once in Settings, added to every post. The first set is `#yoga #marrakech #yogamarrakech #jnaninyoga`.
- **It posts only when she taps Post,** never automatically.
- **Her Instagram bio link** points to `jnaninyoga.com/evenements/`, because the Instagram caption says "lien en bio".
- **The Meta app belongs to the studio's own Business portfolio,** with the developer as an admin, so the studio never depends on one person's account.

## The design

### 0. First, prove it (spike, before any code is merged)

Meta's documentation disagrees with itself on points this design rests on. With the Meta app in Development mode, a test Facebook Page, a linked test Instagram account, the Graph API Explorer and a development R2 bucket, confirm:

- that a **Page access token** can publish to the linked Instagram account. The overview lists it; the `media_publish` reference names a user token.
- that the Page token made from a long-lived user token **has no expiry** (`debug_token` shows `expires_at: 0`). If Instagram insists on the user token, it lasts about 60 days, and the design adds a "Reconnect by <date>" reminder.
- whether **Facebook Login for Business can return a system-user token set to never expire** for the chosen Page and Instagram account, without App Review. If so, use it instead.
- that someone with only a **tester role** can connect without App Review or business verification.
- that Meta fetches media from **`media.jnaninyoga.com`** (R2), and that **an iPhone HEVC video and an H.264 video** both publish as a Reel, as a carousel item and as a Facebook video. Write down the size and length limits that held.
- that her phone can **upload straight to R2** with a signed URL. That means CORS for the dashboard's origin, and a 200 MB video over mobile data.

The WhatsApp spike ([whatsapp-messages.md](whatsapp-messages.md), section 0) runs in the same session, on the same test app.

Record the outcome in this spec. The rest of the design assumes the Page token works for both networks.

### 1. Event media (dashboard)

An outdoor session gets an ordered list of photos and videos. It replaces the single photo.

**Storage.** One R2 bucket, public at `media.jnaninyoga.com`, with keys like `events/<session-id>/<random-uuid>.<ext>`. Development uses its own bucket. Objects are written only through signed URLs from the dashboard and are never overwritten; a replaced item gets a new key. An item is only reachable by its random key, but it is public, so the media screen says that everything added there can be seen by anyone with its link.

**`session_media`**: the event's media, in order.

| Column | Notes |
| --- | --- |
| `id` | uuid |
| `session_id` | references `studio_sessions` (cascade) |
| `kind` | enum `photo`, `video` |
| `position` | her order; the first photo is the cover the website and Instagram lead with |
| `key` | the R2 object: a 1600 px WebP or JPEG photo, or the video as recorded (MP4 or MOV) |
| `thumb_key` | a 600 px image: the photo made smaller, or a frame of the video (its poster) |
| `social_key` | photos only: the 4:5 JPEG for Instagram, at most 1080 × 1350 |
| `framing` | where she placed the 4:5 frame, 0–1 along the long side |
| `width`, `height`, `bytes`, `duration_ms` | from her browser; `duration_ms` for videos |
| `created_at` | |

**Adding media** (`components/events/event-media.tsx`, replacing `event-photo.tsx`):

- **Photos:** her browser makes the 1600 px version, the 600 px thumbnail and the 4:5 JPEG (centred until she moves the frame). Then it asks `prepareMediaUploadAction` for signed PUT URLs (10 minutes; type and size fixed), uploads, and calls `addMediaAction` to record the item.
- **Videos:** the same flow, with the file uploaded as it is, at most 300 MB and 3 minutes until slice 0 confirms Meta's limits. The poster is a frame taken in her browser at about one second. Before she picks a video, a line says "Film in 'Most Compatible' on iPhone so every browser can play it"; a landscape video gets "Instagram shows Reels upright: this one will have bands".
- She reorders by dragging, with arrow buttons as well for keyboard users. She removes an item with `useConfirm()`, which deletes its objects from R2. Posts already sent keep their own copies.
- **Storage use** shows under the list: "1.2 GB of 10 GB used". At 8 GB she's told before adding more.

The upload helpers live in a plain module (`lib/media/r2.ts`, signing with `aws4fetch`, a new small dependency), never in a `"use server"` file. The actions start with `requireUser()`, and they check that the session exists and is an outdoor session, and the declared type and size.

**Moving the existing photos** (expand, then contract):

1. Slice 1 copies each `session_photos` row to R2 as the first `session_media` item (a script run by the owner, idempotent). From then on the dashboard writes only `session_media`.
2. `GET /site` sends the event's media (below) and keeps `photo` and `photoVersion` meaning "has a cover", now pointing at R2. The old route `/api/public/v1/events/<slug>/photo` keeps answering from `session_photos` until the website PR that reads `media` is live.
3. A later PR drops the old route and `session_photos`.

As built (2027-01-01): production had no photo to move, so there is no script, and slice 1 stops reading `session_photos` too. The old route only redirects to the R2 cover, and the table is dropped right after slice 1 deploys.

**`GET /site`** adds to each event:

```ts
media: Array<{ kind: "photo" | "video"; url: string; thumbUrl: string; width: number; height: number; durationMs?: number }>;
```

Every URL points at `media.jnaninyoga.com`. Adding, removing or reordering media rebuilds the website when the event shows there, like saving it does (`requestSiteRebuild`).

### 2. Data for posting

**`social_connection`**: the studio's single connection to Meta.

| Column | Notes |
| --- | --- |
| `id` | text primary key, always `"meta"`: there is only one |
| `page_id`, `page_name` | the Facebook Page |
| `instagram_id`, `instagram_username` | the linked Instagram account; null if the Page has none |
| `token` | the Page access token, **encrypted** (AES-256-GCM, key `META_TOKEN_KEY`, shared with the WhatsApp connection) |
| `token_expires_at` | null when it doesn't expire |
| `hashtags` | her set, added to every caption |
| `connected_by` | `users.id` |
| `connected_at`, `checked_at` | `checked_at` is the last time Meta accepted the token |
| `broken_at` | set when Meta refuses the token (error 190); cleared on reconnect |

Google tokens are stored unencrypted today (Better Auth's `accounts`). This token can publish to the studio's public accounts, so it is encrypted from the start. Moving Google's tokens to the same protection is a separate change.

**`social_posts`**: one row per post attempt on one network.

| Column | Notes |
| --- | --- |
| `id` | uuid |
| `session_id` | references `studio_sessions` |
| `network` | enum `instagram`, `facebook` |
| `status` | enum `posting`, `posted`, `failed` |
| `kind` | `photo`, `carousel`, `reel`, `photos` (Facebook), `video` (Facebook) |
| `media_ids` | the `session_media` items sent, in order |
| `caption` | exactly what was sent |
| `container_id` | Instagram's container, kept so a slow post can be finished later |
| `external_id`, `permalink` | the post, once published |
| `error` | in her words, when `failed` |
| `starts_at_posted` | the session's start when posted, to notice a later move |
| `created_by`, `created_at`, `posted_at` | |

A partial unique index on `(session_id, network)` where `status <> 'failed'` makes "posted twice" impossible at the database level. A failed attempt stays as history, and a retry is a new row.

### 3. The Meta client (`services/meta/`)

It sits beside `services/google/`, with plain `fetch` and no SDK.

- `graph.ts`: calls `graph.facebook.com/<version>` with the version pinned in code and changed deliberately. Every call carries `appsecret_proof` (HMAC-SHA256 of the token with `META_APP_SECRET`) and has a 10-second timeout. Errors map to a small set of kinds (connection lapsed, permission missing, media refused, daily limit reached, blocked as spam, Meta unavailable) with her words for each.
- `oauth.ts`: exchanges the code, gets the long-lived user token, lists her Pages with their tokens and linked Instagram accounts (`/me/accounts?fields=id,name,access_token,tasks,instagram_business_account{id,username}`), and runs `debug_token`.
- `instagram.ts`: creates containers (`image_url`; `video_url` with `media_type=REELS` and `share_to_feed`; carousel items with `is_carousel_item`; a carousel with `children`), reads `status_code`, publishes, and reads the post's `permalink`.
- `facebook.ts`: posts photos to the Page (each uploaded with `published=false`, then one `POST /{page-id}/feed` with `attached_media`) or a video (`POST /{page-id}/videos` with `file_url` and `description`), and builds the post's link.

The client takes a `fetch` so tests run without the network. Tokens never appear in errors it throws or in anything passed to `logServerError`.

### 4. Connecting (Settings → Instagram & Facebook)

This is a new Settings page, `/settings/social`, in her words: "Instagram & Facebook".

- **Not connected:** one sentence on what it does, and **Connect**.
- **Connect** goes to `GET /api/meta/connect`, a route handler that runs `requireUser()`. It sets a random `state` in an httpOnly, SameSite=Lax cookie and redirects to Meta's login dialog with `config_id` (`META_LOGIN_CONFIG_ID`) and the redirect URI `<NEXT_PUBLIC_SITE_URL>/api/meta/callback`.
- **`GET /api/meta/callback`** checks the session and the `state`, exchanges the code, takes the long-lived user token, then finds the Page that has an Instagram account linked. It saves the Page's token encrypted, and redirects back to Settings with the result. If she manages several Pages, she picks one there. A Page without a linked Instagram account connects Facebook only, and Settings says how to link Instagram.
- **Connected:** "Facebook Page **<name>** · Instagram **@<username>**", her hashtags (editable), and **Disconnect** (deletes the row; revoking the app's permission on Meta is left to the builder).
- **Lapsed** (`broken_at` set): "Instagram & Facebook need reconnecting", with **Reconnect**. Meta is asked about the token in the daily cron (`/api/cron/rebuild-website` already runs once a day, which avoids another Vercel cron) and whenever a post is refused with error 190.

### 5. The post: media and caption

**What she picks.** All of the event's media are ticked, in her order, up to 10; she unticks what she doesn't want. What each network gets follows from that:

| She picks | Instagram | Facebook |
| --- | --- | --- |
| one photo | a photo post | a photo post |
| one video | a Reel, shared to the feed too | a video post |
| several, photos only | a carousel | one post with all the photos |
| several, with a video | a carousel (photos and videos) | the photos in one post. With no photos, the first video. The section says what Facebook gets. |

Instagram gets each photo's 4:5 JPEG (`social_key`), so a carousel is the same shape throughout. A video in a carousel is cropped by Instagram to that shape, and the preview shows it framed 4:5.

**The caption.** It is drafted by `eventCaption(session, { network, hashtags, siteUrl })` in `lib/domain/social/caption.ts`, from the session's own fields. She can edit it before posting, and what she sends is stored on the post. French comes first, with the day and time in the website's wording; English follows when the English title or description is written. Instagram:

```text
Yoga au lever du soleil à l'Agafay
Samedi 28 novembre · 8h – 10h
📍 Désert d'Agafay
350 Dh par personne · places limitées

Deux heures de yoga doux face aux dunes de pierre de l'Agafay, au lever du soleil. Thé à la menthe offert après la séance. Tapis fournis.

Réservation : lien en bio.

—

Sunrise yoga in the Agafay desert
Saturday 28 November · 8am – 10am
350 Dh per person · limited places

Two hours of gentle yoga facing the Agafay's stone dunes at sunrise. Mint tea after the session. Mats provided.

Booking: link in bio.

#yoga #marrakech #yogamarrakech #jnaninyoga
```

Facebook gets the same text, with the event's page link (`https://jnaninyoga.com/evenements/<slug>/`, and the `/en/` page in the English part) in place of "lien en bio". "Places limitées" appears when the session has a limit; the number left changes, and a post doesn't. Validation (`lib/validators/social.ts`) caps the Instagram caption at 2,200 characters and 30 hashtags. The crop rectangle is a pure function, `cropRect(width, height, aspect, framing)` in `lib/domain/social/crop.ts`.

### 6. Posting (`lib/actions/social.ts`)

`postEventAction(sessionId, { caption, mediaIds, instagram, facebook })`:

1. `await requireUser()`, and validate the input.
2. Refuse, in her words, when:
   - the session isn't on the website or is cancelled;
   - it has already ended;
   - no media is picked, or a picked item no longer exists;
   - the connection is missing or lapsed.
3. For each chosen network, insert a `posting` row. The unique index turns a double tap or a second tab into "Already posted".
4. Post to Instagram and Facebook **at the same time**. Each finishes or fails on its own:
   - **Instagram:** create the containers (each carousel item, then the carousel, or the photo or Reel), then check each status. `FINISHED` → publish, read the link, `posted`. `ERROR` or `EXPIRED` → `failed`, with why.
     - A photo is usually ready within seconds. If it's still processing after 15 seconds, the action answers "Instagram is still preparing it", and keeps checking after the response (`after()`, within the function's time limit).
     - **Check again** (`finishPostAction`) on the page publishes once Meta is ready. Publishing a container twice is refused by Meta, so this can't post twice.
   - **Facebook:** the photos post, or the video post; `posted` with the post's link. A video post is accepted at once and processed by Facebook afterwards.
5. An unexpected failure is logged with `logServerError(scope, error)` (never the token) and returned as `{ error, ref }` for that network. The page shows it with `notifyActionError`.

A Facebook request whose answer never arrives leaves a `posting` row. After two minutes the page says "Facebook didn't confirm. Check the Page; if the post isn't there, try again." **Try again** marks that row failed and posts again. She checks first, which is the only way to rule out a double post here.

### 7. On the session's page

Two sections, under the shared section pattern (AGENTS.md: the title on the page background, status and action on the right, then one framed container), after the website form. Both are phone first.

**"Photos and videos"** replaces "Photo for the website": the list from section 1, with its thumbnails, order, framing and storage use.

**"Instagram & Facebook"** holds:

- the picked media as a row of thumbnails (tap to untick);
- the caption, as a textarea with a character count;
- two switches (Instagram, Facebook; both on);
- what each network will get, in one line ("Instagram: a carousel of 4 · Facebook: 3 photos");
- one **Post** button. **Post** opens `useConfirm()`: "Post to Instagram and Facebook? Your followers will see it right away."

| State | What she sees |
| --- | --- |
| Not on the website yet | "Once this session is on the website, you can post it." The post links to its page. |
| No media | "Add a photo or a video first." |
| Not connected, or lapsed | The caption and the picked media, with **Copy caption** and **Download** (each item, as Instagram would get it), and "Connect Instagram & Facebook in Settings" (or "Reconnect"). |
| Ready | Media, caption, switches, **Post**. |
| Posting | "Posting…", then each network's result as it arrives. |
| Still processing | "Instagram is still preparing it", with **Check again**. |
| Posted | "Posted on Instagram · 19 Nov, 14:02 · View" and the same for Facebook. A network not yet posted keeps its switch and **Post**. |
| One failed | Why, in her words, and **Try again**, which posts that network only. |

### 8. The website (`jnaninyoga/jnaninyoga`)

- `src/content/events.ts` reads `media` from `/site`. While the dashboard still sends only `photo`, it keeps working as today.
- **The event's page:** the first photo stays the cover where the photo is today; with none, the painted sky stays. The other photos and the videos follow the description as a gallery, in her order. Photos use `thumbUrl` in the grid and `url` when opened full size.
- **A video** shows its poster with a play button and plays inline with controls, never autoplaying with sound. If the browser can't play it (`<video>` `error`, or `canPlayType` says no), the poster stays. When the event has been posted to Instagram, the poster links to the post.
- **Event lists and the marquee** keep showing the cover only.
- The look follows the site's `DESIGN.md`, with reduced motion respected and no layout shift (`width` and `height` are known).

### 9. When the session changes after posting

The dashboard never edits or deletes a post. It tells her, and links to each post:

- **Cancelled** (from the dashboard, or deleted in Google Calendar and then cancelled): "You posted this session. Tell your followers it's cancelled." It shows on the cancelled session's page and in the cancel confirmation.
- **Moved** (its start differs from `starts_at_posted`, including a move made in Google Calendar and followed by `lib/events/calendar-sync.ts`): "The date changed after you posted it."

### 10. Security and privacy

- Every server action starts with `requireUser()`. The two OAuth route handlers check the session themselves, and the callback checks `state`.
- The Page token is decrypted only inside `services/meta/` calls, on the server, and is never sent to the browser or logged. `appsecret_proof` on every call means a leaked token alone can't be used.
- **R2:** the access keys stay on the server. A signed URL allows one PUT, to one new key, with a fixed content type, for 10 minutes. The bucket's CORS allows PUT only from the dashboard's origin. Accepted types: JPEG, WebP, MP4 and QuickTime.
- Meta and the website receive only what she chose to publish for the event: its title, day, place, price, description and media. Never a client's name or phone.
- `.env.example` gets two sections:
  - "Event media": `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `MEDIA_PUBLIC_URL`.
  - "Instagram & Facebook": `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`, `META_TOKEN_KEY` (generate with `openssl rand -base64 32`). The WhatsApp section reuses the app id, secret and key.

  They go in the same order in `.env` and `.env.local`, and `.env.local` points at the development bucket. Production values are set in Vercel.

### 11. Delivery order

Each slice is one PR per repo it touches. Its migration reaches production before its code ships. A website change the dashboard relies on ships first (slice 1: the media address in the website's CSP); one that relies on the dashboard ships after it.

0. **Spike** (section 0). Nothing merged; the outcome is written into this spec.
1. **Photos.** R2, `session_media`, several photos with framing and order, and the move of the existing photos. `/site` sends `media`; the website gets the gallery. The share kit (**Copy caption**, **Download**) comes too. This is useful on its own, before any Meta setup.
2. **Connection.** `services/meta/`, `social_connection` with encryption, Settings → Instagram & Facebook with hashtags, the OAuth routes, and the daily check.
3. **Posting photos.** `social_posts`, the actions, the section's states, retries, and the reminders when a posted session changes: photo posts and carousels on Instagram, photo posts on Facebook.
4. **Videos.** Video upload with its poster and warnings, videos in the website gallery with the fallback, Reels and carousel videos on Instagram, and video posts on Facebook.
5. **Clean-up.** Drop the old photo route once nothing links to it (`session_photos` goes right after slice 1 deploys).

### 12. Verifying it

- **Unit tests** (Vitest):
  - `eventCaption` in French, in French and English, with and without a limit, place or English, and at the length limits;
  - `cropRect` for portrait, landscape, square and small photos;
  - what each network gets for each mix of media (the table in section 5);
  - the Graph client with a fake `fetch`: `appsecret_proof`, timeouts, every error kind;
  - encryption: a round trip, and a refused tampered value;
  - the R2 signing: key, content type and expiry;
  - the validators.
- **The local database harness** (AGENTS.md), with a fake Meta and the development bucket:
  - two posts racing for the same session and network (one wins);
  - a lapsed token marks the connection;
  - one network failing leaves the other posted;
  - the photo move is idempotent.
- **The browser:**
  - the media and posting sections on `/dev/playground` at 320 px, 390 px and desktop, with no sideways scroll;
  - the website's event page with photos and an HEVC and an H.264 video, in Safari, Chrome and Firefox, to see the fallback;
  - reduced motion.
- **End to end, with test accounts:** upload from a real phone, post a photo, a carousel and a Reel to the test Page and Instagram account, then check each post, its link and a retry.
- **CI** in each repo (dashboard: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:check`, `pnpm build`; site: `npm run lint`, `npm run typecheck`, `npm run build`).
- **In production:** her first real post, with her approval, from her phone.

## What the owner needs to provide

- Her **Instagram as a professional account linked to the studio's Facebook Page**, which she manages.
- **A Business portfolio in the studio's name** that owns the Meta app, with the developer as an admin. Her Facebook account gets a role on the app, with the invitation accepted at developers.facebook.com.
- **R2 on the studio's Cloudflare account.** Cloudflare may ask for a payment method to turn R2 on, even within the free tier.
- **`jnaninyoga.com`'s DNS on Cloudflare,** so the bucket can be public at `media.jnaninyoga.com`. Pointing the domain at the new site needs this anyway.
- The **privacy policy URL** Meta asks for: the website's Confidentialité page.
- Her approval of the **first real post**.

The developer provides the Meta app's Facebook Login for Business configuration, the test Page and test Instagram account, the buckets and their keys, and the Vercel variables.

## Left to the builder

- The exact framing gesture (drag, or a slider for keyboard users too), within the 4:5 frame.
- The polling interval and limits.
- The exact error wording per kind, in her words.
- The Page picker when she manages several Pages.
- Revoking the app's permission on Meta when she disconnects.
- The gallery's exact look on the website, within `DESIGN.md`.
- Whether to read the video's codec in the browser to warn about HEVC precisely, rather than always showing the "Most Compatible" hint.
- The Graph API version pinned.

## Sources

- [Meta: Publish content using the Instagram Platform](https://developers.facebook.com/docs/instagram-platform/content-publishing/) and [resumable uploads](https://developers.facebook.com/documentation/instagram-platform/content-publishing/resumable-uploads)
- [Meta: IG User Media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media/) and [IG User Media Publish](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media_publish)
- [Meta: Facebook Login for Business (Instagram)](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-login-for-instagram)
- [Meta: Access tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens) and [long-lived tokens](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived)
- [Meta: Pages API, posts](https://developers.facebook.com/documentation/pages-api/posts) and [Page photos](https://developers.facebook.com/docs/graph-api/reference/page/photos)
- [Cloudflare Stream pricing](https://developers.cloudflare.com/stream/pricing/), for the approach not taken
