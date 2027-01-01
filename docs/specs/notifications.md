# Design: what Ouarda is told, when, and where

Status: approved by the owner, 2027-01-01. Slice 1 is built; slices 2 and 3 are not started.

## Why

Before this, her phone only heard about bookings and WhatsApp messages. An overdue invoice, a card that ended or a booking left unanswered was seen only if she opened the right page, and overdue invoices weren't on Home at all. But if everything buzzes, she turns notifications off and misses the booking too.

## Goals

1. Nothing she has to act on depends on her remembering to look.
2. Her phone buzzes only when waiting until morning would cost something.
3. Nothing about anyone's health shows on a locked phone.

## Non-goals

- A notification centre. Home is the list of what needs her; a second list would have to be kept in step with it.
- A switch for every kind of event.
- Messages to clients. Those stay hers to send.

## The rules, and where they come from

| Rule | Source |
| --- | --- |
| Interrupt only when she can act, and it can't wait until morning. | Google SRE: "Can I take action in response to this alert? Is that action urgent, or could it wait until morning?" ([book](https://sre.google/sre-book/monitoring-distributed-systems/)) |
| Never dress up something ordinary as urgent. | Apple: people can turn off all notifications, so be "as realistic as possible" ([HIG](https://developer.apple.com/design/human-interface-guidelines/managing-notifications)); Android: it "can produce unnecessary alarm" ([guide](https://developer.android.com/design/ui/mobile/guides/home-screen/notifications)) |
| Group what can wait into one message. | NN/g ([push](https://www.nngroup.com/articles/push-notification/)); a field study found batches beat both a steady stream and none at all ([Fitz et al., 2019](https://scholars.duke.edu/publication/1402953)) |
| Say a thing once, not every day. | Apple: avoid several notifications for the same thing, even with no response ([HIG](https://developer.apple.com/design/human-interface-guidelines/notifications)) |
| Nothing private on the lock screen. | Apple: avoid "sensitive, personal, or confidential information" (same page) |
| The app shows everything; a notification only points at it. | Apple: important information must be easy to find on opening the app (same page) |
| Credits belong at the door and in lists. | WellnessLiving's staff notifications cover bookings, cancellations, leads and forms, not low visits or expiring passes ([list](https://intercom.help/wellnessliving-kb/en/articles/9931005-staff-notification-types)); those are icons on the attendance list ([icons](https://help.wellnessliving.com/en/articles/11024237-attendance-lists-and-icons)) |

## Approaches

1. **Three levels: now, one morning brief, in place.** *Recommended.* Few interruptions, and nothing is lost.
2. **Push everything as it happens.** Least to design. Cards alone would buzz several times a week, mostly about things she was told at check-in.
3. **A switch per event.** Flexible, but it hands her the design work, and the defaults would still need this document.

## The design

Each event goes through three questions, in this order:

1. Is someone waiting for her, or has something she started stopped? **Now.**
2. Does she have to act, but tomorrow morning is as good? **Morning brief.**
3. Otherwise, or when she's looking at it anyway: **in place**, on the screen where it matters.

| What happened | Level | Told | Today |
| --- | --- | --- | --- |
| New booking or quote request | Now | once, as it arrives | built |
| A WhatsApp message was refused or paused | Now | once | built |
| Google or WhatsApp needs reconnecting | Brief, first line | every morning until fixed | on opening the app: WhatsApp on Home, Google by asking her to sign in again |
| A booking still unanswered | Brief | after 1 day, then 3 | on Home, with how long it has waited; no reminder |
| An outing tomorrow: how many come, how many haven't paid | Brief | the day before | not told |
| Invoice overdue | Brief | the day after it was due, then after 7 and 30 days | on Home and on the documents page; no reminder |
| Quote about to expire without an answer | Brief | 3 days before | not told |
| A card ended or was used up | Brief | once | on Home |
| A card ends within a week | Brief | once | on Home |
| A health form to read (later) | Brief | once; until she reads it, check-in says so | not built |
| One or two credits left | In place | at check-in and on Home; added to a brief that goes out anyway, never the reason for one | built |
| Health alerts | In place | before check-in is confirmed, on a booking from a client who has one, and in an outing's list | built |
| A WhatsApp message went out | In place | arrives without a sound | buzzes |
| A failure she can't fix (email, website rebuild) | Not hers | goes to the developer | server log only |

### The morning brief

- At most one notification a day, and **none when there's nothing new**. It opens Home.
- It counts, without names or amounts: "1 booking waiting, 1 invoice overdue" and, under it, "2 cards ended, 3 end this week". With one thing only, it says that thing.
- Order: what blocks her day (a broken connection), people waiting, money, cards.
- It goes out between 7:00 and 8:00. Vercel's free plan runs a scheduled job once a day, "within the scheduled UTC hour" ([limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)). So nothing in this design needs an exact minute, and "before each class" isn't possible without another scheduler.

### Health

A group class has no list of who is coming, so nothing can warn her before they arrive. The moment that works is check-in, where the alerts already have to be read first. The two other places are a booking from someone she knows, and an outing's list, where she does know who's coming. A mother books for her child, so both look at everyone with the booking's phone number, and say whose alert it is.

The booking notification no longer shows the start of the visitor's message: people write things like a pregnancy there, and it shows on a locked phone. It keeps the name and what they want.

### Home

Home becomes the full list of what needs her: bookings (with how long they've waited), overdue invoices (new), cards to renew, and a line when WhatsApp is disconnected (when Google is, every page already sends her to sign in again). The brief and Home use the same rules, so they can't disagree.

### The app's icon

The number on the icon is the new bookings nobody has answered, the same number as in the menu. It changes with each booking and when she opens the app.

### Night

No quiet hours of our own for bookings: a web notification doesn't break through the iPhone's Sleep or Do Not Disturb, so her phone decides.

### Email

Bookings, as today, and broken connections, so one dead channel can't hide the other. Never the brief. Waits for Resend.

### Settings → Notifications

The switch for this phone, a second one for the morning brief, and "Send me a test".

## Building it

- `lib/domain/attention/`: one pure, tested function from her data to "what needs her", read by Home and by the brief.
- A table of what she's been told: kind, subject, stage, when, unique on the first three. Vercel may run a job twice and never retries one, so a line is claimed before sending, and released when no phone got it, for the next morning.
- `/api/cron/morning`, with the same secret as the other two.
- `sendPush` says how many phones it reached, and takes `silent`.
- A migration, numbered when it merges.

Slices, each useful alone:

1. **Nothing hidden:** overdue invoices and broken connections on Home, health alerts on a booking and an outing, no message text on the lock screen. No migration. Built 2027-01-01.
2. **The morning brief**, its switch and the test button.
3. **The icon's number, and the emails** once Resend is set up.

First of all, a real booking has to reach her iPhone: no phone has been tried since the fix of 2027-01-01.

## Done when

- Each row above has a test for when it's told and when it isn't.
- The same morning run twice sends one brief; a run that reached no phone is told the next day.
- No notification contains a health word, a visitor's message or an amount.
- After two weeks of use, she still has notifications on, and can say what each one was for.
