import { Refused } from "@/lib/whatsapp/refused";
import { ensureTemplate } from "@/lib/whatsapp/templates";
import { db } from "@/services/database";
import { whatsappTemplates } from "@/services/database/schema";

import { eq } from "drizzle-orm";
import { it } from "vitest";

import { check, reset } from "./kit";

const conn = { mode: "own_number" as const, wabaId: "w", phoneNumberId: "p", displayPhone: "", displayName: "", token: "t", replyPhone: null, brokenAt: null };
const creates: { name: string; components: { type: string; example?: unknown }[] }[] = [];
let known: unknown[] = [];
let onCreate: () => Response = () => Response.json({ id: `m${creates.length}`, status: "PENDING", category: "MARKETING" });
const fake: typeof fetch = async (_, init) => {
	if (init?.method !== "POST") return Response.json({ data: known });
	creates.push(JSON.parse(String(init.body)));
	return onCreate();
};
const ensure = (body: string, c = conn) => ensureTemplate(c, { body, language: "fr" }, { fetch: fake });
const rows = () => db.select().from(whatsappTemplates);
const thrown = async (work: Promise<unknown>) => work.then(() => null, (e: Error) => e);

it("a text is reviewed once", async () => {
	await reset();
	const a = await ensure("Bonjour {{first_name}}, cours {{card}}.");
	const b = await ensure("Bonjour {{first_name}}, cours {{card}}.");
	check("the same text twice: one row, one review", a.id === b.id && creates.length === 1 && (await rows()).length === 1);
	check("stored with Meta's id and class", a.metaId === "m1" && a.status === "pending" && a.category === "marketing", a);
	check("examples for the fields it uses", JSON.stringify(creates[0].components[0].example) === JSON.stringify({ body_text_named_params: [{ param_name: "first_name", example: "Fatima" }, { param_name: "card", example: "Carte 10" }] }), creates[0]);
	const [c, d] = await Promise.all([ensure("Deux fois."), ensure("Deux fois.")]);
	check("two taps at once: one row, one review", c.id === d.id && creates.length === 2);
	await ensure("Deux fois.", { ...conn, wabaId: "other" });
	check("another account reviews it again", creates.length === 3 && (await rows()).length === 3);

	for (const [status, words] of [["rejected", "INVALID_FORMAT"], ["paused", null], ["disabled", null]] as const) {
		await db.update(whatsappTemplates).set({ status, rejectedReason: words }).where(eq(whatsappTemplates.id, a.id));
		const e = await thrown(ensure("Bonjour {{first_name}}, cours {{card}}."));
		check(`${status}: refused with a reason`, e instanceof Refused && e.message.length > 20, e?.message);
	}

	onCreate = () => Response.json({ error: { code: 100, message: "no" } }, { status: 400 });
	const e = await thrown(ensure("Refusé d'emblée."));
	check("Meta won't take it: no row left behind", !!e && (await rows()).length === 3);
	onCreate = () => { throw new Error("timeout"); };
	known = [{ id: "m77", name: "", language: "fr", status: "APPROVED", category: "MARKETING" }];
	const slow = async (body: string) => { const p = thrown(ensure(body)); return p; };
	await slow("Perdu.");
	check("no answer, and Meta doesn't have it: no row", (await rows()).length === 3);
	const asked = creates.at(-1)!.name;
	known = [{ id: "m77", name: asked, language: "fr", status: "APPROVED", category: "MARKETING" }];
	const found = await ensure("Perdu.");
	check("no answer, but Meta has it: taken as it stands", found.metaId === "m77" && found.status === "approved", found);

	onCreate = () => Response.json({ id: "m9", status: "REJECTED", category: "MARKETING" });
	check("refused on the spot", (await thrown(ensure("Non."))) instanceof Refused);

	// A create that died halfway leaves a row Meta may not know.
	known = [];
	onCreate = () => Response.json({ id: "m10", status: "PENDING", category: "MARKETING" });
	const half = await ensure("À moitié.");
	await db.update(whatsappTemplates).set({ metaId: null, createdAt: new Date(Date.now() - 10 * 60_000) }).where(eq(whatsappTemplates.id, half.id));
	const n = creates.length;
	const again = await ensure("À moitié.");
	check("a half-made one is submitted again", again.id === half.id && again.metaId === "m10" && creates.length === n + 1, again);
});
