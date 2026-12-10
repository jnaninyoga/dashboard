"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useRouter } from "next/navigation";

import { useConfirm } from "@/components/feedback/confirm";
import { FormSheet } from "@/components/form-sheet";
import { RowActionsTrigger } from "@/components/row-actions-trigger";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { removeWordsAction, removeWordsPhotoAction, saveWordsAction, setWordsPhotoAction } from "@/lib/actions/participant-words";
import { LANG_NAMES, translateUrl, translationsFor, type WordsLang } from "@/lib/domain/events/words";
import type { WordsItem } from "@/lib/events/store";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { notifyWebsite } from "@/lib/feedback/website";
import { photoFile, resizePhoto } from "@/lib/utils/photo";
import { cn } from "@/lib/utils/ui";
import { wordsSchema } from "@/lib/validators/event";

import { zodResolver } from "@hookform/resolvers/zod";
import { Add, Edit2, Gallery, MessageText1, Refresh, Translate, Trash } from "iconsax-reactjs";
import { type z } from "zod";

type Values = z.input<typeof wordsSchema>;

const FORMS = [
	{ value: "words", label: "Words", hint: "A few lines, a page of a notebook." },
	{ value: "poem", label: "A poem", hint: "Each line stays whole on the website." },
] as const;

const SITE_LANG_NAMES = { fr: "French", en: "English" } as const;

// Each language named in itself too, as she would recognise it on a participant's page.
const LANGS = [
	{ value: "fr", label: "French", own: "Français" },
	{ value: "en", label: "English", own: "English" },
	{ value: "ar", label: "Arabic", own: "العربية" },
] as const;

const photoSrc = (googleEventId: string, w: WordsItem) => `/schedule/outdoor/${googleEventId}/words/${w.id}/photo?v=${w.photoUpdatedAt?.getTime() ?? 0}`;

/** "Poem · Arabic · translated into French · Samira", what she needs to recognise them. */
function summary(w: WordsItem) {
	const parts = [w.form === "poem" ? "Poem" : "Words", LANG_NAMES[w.lang]];
	const into = translationsFor(w.lang).filter((l) => (l === "fr" ? w.translationFr : w.translationEn));
	if (into.length) parts.push(`translated into ${into.map((l) => SITE_LANG_NAMES[l]).join(" and ")}`);
	parts.push(w.credit ?? "a participant");
	return parts.join(" · ");
}

/**
 * What participants wrote about the session (a few lines, a poem, a photo of a page of their
 * notebook): shown on its page on the website, in the order she adds them.
 */
export function ParticipantWords({ sessionId, googleEventId, words, cancelled }: { sessionId: string; googleEventId: string; words: WordsItem[]; cancelled: boolean }) {
	const [editing, setEditing] = useState<WordsItem | null>(null);
	const [open, setOpen] = useState(false);

	const edit = (w: WordsItem | null) => {
		setEditing(w);
		setOpen(true);
	};

	return (
		<section aria-labelledby="words-title" className="grid gap-3">
			<div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
				<div>
					<h2 id="words-title" className="font-heading text-lg font-semibold">
						Participants’ words
					</h2>
					<p className="text-sm text-muted-foreground">On its page on the website, after its description.</p>
				</div>
				{cancelled ? null : (
					<Button size="sm" onClick={() => edit(null)} className="h-10 rounded-full">
						<Add size={18} />
						Add words
					</Button>
				)}
			</div>
			<div className="rounded-3xl border border-secondary/20 bg-card">
				{words.length ? (
					<ul className="divide-y divide-border/60">
						{words.map((w) => (
							<li key={w.id} className="flex gap-4 p-4 sm:px-6">
								{w.photoUpdatedAt ? (
									// eslint-disable-next-line @next/next/no-img-element -- her own photo, served by the dashboard
									<img src={photoSrc(googleEventId, w)} alt="" className="size-16 shrink-0 rounded-xl object-cover" />
								) : null}
								<button type="button" onClick={() => edit(w)} disabled={cancelled} className="min-w-0 flex-1 text-left disabled:cursor-default">
									<p dir="auto" className="line-clamp-3 text-start whitespace-pre-line text-foreground">
										{w.body}
									</p>
									<p className="mt-1 text-sm text-muted-foreground">{summary(w)}</p>
								</button>
								{cancelled ? null : <WordsMenu words={w} onEdit={() => edit(w)} />}
							</li>
						))}
					</ul>
				) : (
					<p className="px-6 py-10 text-center text-sm text-muted-foreground">
						Nothing yet. After the session, add what participants wrote: a few lines, a poem, or a photo of a page of their notebook.
					</p>
				)}
			</div>
			{cancelled ? null : <WordsSheet key={editing?.id ?? "new"} open={open} onOpenChange={setOpen} sessionId={sessionId} googleEventId={googleEventId} words={editing} />}
		</section>
	);
}

function WordsMenu({ words, onEdit }: { words: WordsItem; onEdit: () => void }) {
	const router = useRouter();
	const confirm = useConfirm();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<RowActionsTrigger label="Actions for these words" />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				<DropdownMenuItem onClick={onEdit}>
					<Edit2 className="mr-2 size-4" />
					Edit
				</DropdownMenuItem>
				<DropdownMenuSeparator />
				<DropdownMenuItem
					className="text-destructive focus:text-destructive focus:[&_svg]:text-destructive"
					onClick={async () => {
						const ok = await confirm({
							title: "Remove these words?",
							description: "They leave the event's page on the website. This can't be undone.",
							confirmLabel: "Remove",
							destructive: true,
						});
						if (!ok) return;
						const result = await removeWordsAction(words.id);
						if (result.error) return void notifyActionError(result, "Couldn't remove the words");
						notify.success("Words removed");
						notifyWebsite(result.website);
						router.refresh();
					}}
				>
					<Trash className="mr-2 size-4" />
					Remove
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

type PhotoChange = { file: File; preview: string } | "remove" | null;

/** Adding or changing participants' words, and the photo that goes with them. */
function WordsSheet({ open, onOpenChange, sessionId, googleEventId, words }: { open: boolean; onOpenChange: (open: boolean) => void; sessionId: string; googleEventId: string; words: WordsItem | null }) {
	const router = useRouter();
	const formId = useId();
	const fileInput = useRef<HTMLInputElement>(null);
	const [pending, startTransition] = useTransition();
	const [photo, setPhoto] = useState<PhotoChange>(null);

	const form = useForm<Values>({
		resolver: zodResolver(wordsSchema),
		defaultValues: {
			form: words?.form ?? "words",
			lang: words?.lang ?? "fr",
			body: words?.body ?? "",
			translationFr: words?.translationFr ?? "",
			translationEn: words?.translationEn ?? "",
			credit: words?.credit ?? "",
		},
	});
	const lang = (useWatch({ control: form.control, name: "lang" }) ?? "fr") as WordsLang;
	const body = useWatch({ control: form.control, name: "body" }) ?? "";

	// The preview of a newly chosen photo is a blob address: let it go when it's replaced.
	useEffect(() => () => (photo && photo !== "remove" ? URL.revokeObjectURL(photo.preview) : undefined), [photo]);

	const shownPhoto = photo === "remove" ? null : photo ? photo.preview : words?.photoUpdatedAt ? photoSrc(googleEventId, words) : null;

	const submit = form.handleSubmit((values) =>
		startTransition(async () => {
			const photoChanges = !!photo && (photo !== "remove" || !!words?.photoUpdatedAt);
			// When a photo follows, the photo's save rebuilds the website, once.
			const saved = await saveWordsAction(sessionId, words?.id ?? null, values, { rebuild: !photoChanges });
			if (saved.error || !saved.id) return void notifyActionError(saved, "Couldn't save the words");
			let website = saved.website;
			if (photo && photo !== "remove") {
				const data = new FormData();
				data.append("photo", photo.file);
				const result = await setWordsPhotoAction(saved.id, data);
				if (result.error) return void notifyActionError(result, "The words are saved, but not the photo");
				website = result.website;
			} else if (photo === "remove" && words?.photoUpdatedAt) {
				const result = await removeWordsPhotoAction(saved.id);
				if (result.error) return void notifyActionError(result, "The words are saved, but the photo is still there");
				website = result.website;
			}
			notify.success(words ? "Words saved" : "Words added");
			notifyWebsite(website);
			onOpenChange(false);
			router.refresh();
		}),
	);

	const choosePhoto = async (file: File | undefined) => {
		if (!file) return;
		try {
			const resized = photoFile(await resizePhoto(file));
			setPhoto({ file: resized, preview: URL.createObjectURL(resized) });
		} catch {
			notify.error("This photo can't be read", { description: "Try a JPEG or PNG." });
		}
	};

	return (
		<FormSheet
			open={open}
			onOpenChange={onOpenChange}
			busy={pending}
			dirty={form.formState.isDirty || photo !== null}
			icon={<MessageText1 size={26} variant="Bulk" />}
			title={words ? "Participants’ words" : "Add participants’ words"}
			description="As they wrote them. The website credits them to “a participant” unless you give a name."
			footer={
				<Button type="submit" form={formId} disabled={pending} className="h-11 rounded-xl">
					{pending ? <Refresh className="mr-2 size-4 animate-spin" /> : null}
					{words ? "Save" : "Add words"}
				</Button>
			}
		>
			<Form {...form}>
				<form id={formId} onSubmit={submit} className="grid gap-5 py-2">
					<FormField
						name="form"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Written as</FormLabel>
								<FormControl>
									<RadioGroup value={field.value} onValueChange={field.onChange} className="grid grid-cols-2 gap-3">
										{FORMS.map((f) => (
											<div key={f.value}>
												<RadioGroupItem value={f.value} id={`${formId}-${f.value}`} className="peer sr-only" />
												<label
													htmlFor={`${formId}-${f.value}`}
													className="flex h-full cursor-pointer flex-col gap-1 rounded-2xl border-2 border-border p-3 text-sm peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-data-[state=checked]:border-primary peer-data-[state=checked]:bg-primary/5"
												>
													<span className="font-semibold text-foreground">{f.label}</span>
													<span className="text-muted-foreground">{f.hint}</span>
												</label>
											</div>
										))}
									</RadioGroup>
								</FormControl>
							</FormItem>
						)}
					/>

					<FormField
						name="lang"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Written in</FormLabel>
								<FormControl>
									<RadioGroup value={field.value} onValueChange={field.onChange} className="grid grid-cols-3 gap-2">
										{LANGS.map((l) => (
											<div key={l.value}>
												<RadioGroupItem value={l.value} id={`${formId}-lang-${l.value}`} aria-label={l.label} className="peer sr-only" />
												<label
													htmlFor={`${formId}-lang-${l.value}`}
													className="flex h-11 cursor-pointer items-center justify-center rounded-xl border-2 border-border text-sm font-medium peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-data-[state=checked]:border-primary peer-data-[state=checked]:bg-primary/5"
												>
													<span lang={l.value}>{l.own}</span>
												</label>
											</div>
										))}
									</RadioGroup>
								</FormControl>
							</FormItem>
						)}
					/>

					<FormField
						name="body"
						render={({ field }) => (
							<FormItem>
								<FormLabel>The words</FormLabel>
								<FormControl>
									<Textarea dir="auto" rows={8} {...field} value={String(field.value ?? "")} className={cn("text-base leading-relaxed", lang === "ar" && "text-lg")} />
								</FormControl>
								<FormDescription>Exactly as they wrote them, line breaks included.</FormDescription>
								<FormMessage />
							</FormItem>
						)}
					/>

					{translationsFor(lang).map((into) => (
						<FormField
							key={into}
							name={into === "fr" ? "translationFr" : "translationEn"}
							render={({ field }) => (
								<FormItem>
									<FormLabel>In {SITE_LANG_NAMES[into]} (optional)</FormLabel>
									<FormControl>
										<Textarea dir="ltr" rows={5} {...field} value={String(field.value ?? "")} />
									</FormControl>
									<FormDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
										<span>Without it, the {SITE_LANG_NAMES[into]} page shows the words alone.</span>
										{String(body).trim() ? (
											<a href={translateUrl(String(body), lang, into)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1.5 font-semibold text-primary hover:underline">
												<Translate size={16} />
												Translate with Google
											</a>
										) : null}
									</FormDescription>
									<FormMessage />
								</FormItem>
							)}
						/>
					))}

					<FormField
						name="credit"
						render={({ field }) => (
							<FormItem>
								<FormLabel>Who wrote them (optional)</FormLabel>
								<FormControl>
									<Input {...field} value={String(field.value ?? "")} placeholder="A name or initials" autoComplete="off" className="h-11" />
								</FormControl>
								<FormDescription>Only with her agreement. Empty: “a participant”.</FormDescription>
								<FormMessage />
							</FormItem>
						)}
					/>

					<div className="grid gap-2">
						<span className="text-sm font-medium">Photo (optional)</span>
						<div className="flex items-center gap-4 rounded-2xl border border-border p-3">
							<div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted text-muted-foreground">
								{shownPhoto ? (
									// eslint-disable-next-line @next/next/no-img-element -- her own photo, or the one she just chose
									<img src={shownPhoto} alt="The photo with the words" className="size-full object-cover" />
								) : (
									<Gallery size={28} variant="Bulk" />
								)}
							</div>
							<div className="grid gap-1">
								<p className="text-sm text-muted-foreground">A page of a notebook, a drawing. Shown beside the words.</p>
								<div className="flex flex-wrap gap-2">
									<Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} className="h-10 rounded-full">
										<Gallery size={16} />
										{shownPhoto ? "Change" : "Add a photo"}
									</Button>
									{shownPhoto ? (
										<Button type="button" variant="ghost" size="sm" onClick={() => setPhoto(words?.photoUpdatedAt ? "remove" : null)} className="h-10 rounded-full">
											Remove
										</Button>
									) : null}
								</div>
							</div>
						</div>
						<input ref={fileInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(e) => void choosePhoto(e.target.files?.[0])} />
					</div>
				</form>
			</Form>
		</FormSheet>
	);
}
