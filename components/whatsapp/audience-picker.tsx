"use client";

import { useId, useState } from "react";

import { useConfirm } from "@/components/feedback/confirm";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type ClientListChoice } from "@/lib/actions/whatsapp/lists";
import { estimateCost, type LeftOut, type NamedPreset, PRESET_LABELS, type Recipient } from "@/lib/domain/whatsapp/audience";
import { costLabel, leftOutGroups, phonesLabel } from "@/lib/domain/whatsapp/audience-words";
import { type OkHow } from "@/lib/domain/whatsapp/consent";
import { notify, notifyActionError } from "@/lib/feedback/notify";
import { cn } from "@/lib/utils/ui";

import { ArrowDown2, SaveAdd, Trash } from "iconsax-reactjs";

import { AddClient } from "./add-client";
import { AgreedMenu } from "./agreed-menu";
import { type WhatsappApi } from "./api";
import { type Audience, type GroupKey } from "./use-audience";

const PRESETS = Object.keys(PRESET_LABELS) as NamedPreset[];
/** What fits before the message's preview scrolls out of reach. */
const SHOWN = 6;

const ROW = "flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2.5";
const TICK = "size-5 rounded-[6px]";

function RecipientRow({ recipient, ticked, onToggle }: { recipient: Recipient; ticked: boolean; onToggle: () => void }) {
	const id = useId();
	return (
		<li>
			<label htmlFor={id} className={ROW}>
				<Checkbox id={id} checked={ticked} onCheckedChange={onToggle} className={TICK} />
				<span className="min-w-0 flex-1">
					<span className={cn("block text-foreground", !ticked && "text-muted-foreground line-through")}>{recipient.names.join(", ")}</span>
					{recipient.names.length > 1 ? (
						<span className="block text-sm text-muted-foreground">Same phone: one message, for {recipient.fields.first_name}</span>
					) : null}
				</span>
			</label>
		</li>
	);
}

function Recipients({ audience }: { audience: Audience }) {
	const [all, setAll] = useState(false);
	const { recipients, chosen, unticked, toggle } = audience;
	const shown = all ? recipients : recipients.slice(0, SHOWN);
	return (
		<div className="overflow-hidden rounded-2xl border bg-card">
			<p className="flex flex-wrap items-baseline justify-between gap-x-4 border-b px-4 py-3">
				<span className="font-semibold tabular-nums">{chosen.length ? phonesLabel(chosen) : "Nobody ticked"}</span>
				{chosen.length ? <span className="text-sm text-muted-foreground tabular-nums">{costLabel(estimateCost(chosen))}</span> : null}
			</p>
			<ul className="divide-y divide-border/60">
				{shown.map((recipient) => (
					<RecipientRow
						key={recipient.phoneKey}
						recipient={recipient}
						ticked={!unticked.has(recipient.phoneKey)}
						onToggle={() => toggle(recipient.phoneKey)}
					/>
				))}
			</ul>
			{recipients.length > SHOWN ? (
				<button
					type="button"
					aria-expanded={all}
					onClick={() => setAll(!all)}
					className="flex min-h-11 w-full items-center justify-center border-t px-4 text-sm font-medium text-primary transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
				>
					{all ? "Show fewer" : `Show all ${recipients.length}`}
				</button>
			) : null}
		</div>
	);
}

/** Those who never answered: she ticks the ones who told her yes, then says how, once for all of them. */
function NotAgreed({ phones, busy, onAgreed }: { phones: LeftOut[]; busy: boolean; onAgreed: (clientIds: string[], how: OkHow) => void }) {
	const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
	const only = phones.length === 1;
	const said = only ? phones : phones.filter((phone) => ticked.has(phone.phoneKey!));
	return (
		<>
			<p className="px-4 pt-1 text-sm text-muted-foreground">
				WhatsApp only takes messages people said yes to. {only ? "Only mark them if they told you." : "Tick those who told you."}
			</p>
			<ul className="py-1">
				{phones.map((phone) =>
					only ? (
						<li key={phone.phoneKey} className="px-4 py-2 text-foreground">
							{phone.names.join(", ")}
						</li>
					) : (
						<li key={phone.phoneKey}>
							<label className={ROW}>
								<Checkbox
									checked={ticked.has(phone.phoneKey!)}
									onCheckedChange={(on) => {
										const next = new Set(ticked);
										if (on) next.add(phone.phoneKey!);
										else next.delete(phone.phoneKey!);
										setTicked(next);
									}}
									className={TICK}
								/>
								<span className="min-w-0 flex-1 text-foreground">{phone.names.join(", ")}</span>
							</label>
						</li>
					),
				)}
			</ul>
			<div className="px-4 pb-3">
				<AgreedMenu
					label={only ? "They agreed" : said.length ? `${said.length} agreed` : "They agreed"}
					disabled={busy || !said.length}
					onPick={(how) =>
						onAgreed(
							said.flatMap((phone) => phone.clientIds),
							how,
						)
					}
				/>
			</div>
		</>
	);
}

function LeftOutList({ audience }: { audience: Audience }) {
	const [opened, setOpened] = useState<boolean | null>(null);
	const [saving, setSaving] = useState(false);
	const id = useId();
	const { leftOut, recipients, markAgreed } = audience;
	// With nobody to write to, why is the first thing to read.
	const open = opened ?? !recipients.length;
	return (
		<div className="overflow-hidden rounded-2xl border bg-card">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={id}
				onClick={() => setOpened(!open)}
				className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left font-semibold outline-none hover:bg-muted/60 focus-visible:bg-muted/60"
			>
				<span>
					Left out <span className="font-medium text-muted-foreground tabular-nums">({leftOut.length})</span>
				</span>
				<ArrowDown2 size={18} aria-hidden className={cn("text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")} />
			</button>
			<div id={id} hidden={!open} className="divide-y divide-border/60 border-t">
				{leftOutGroups(leftOut).map(({ reason, title, phones }) => (
					<section key={title} aria-label={title} className="py-1">
						<h4 className="px-4 pt-2 font-sans text-sm font-semibold">
							{title} <span className="font-medium text-muted-foreground tabular-nums">({phones.length})</span>
						</h4>
						{reason === "not_agreed" ? (
							<NotAgreed
								// Whoever just agreed is gone from it: so are the ticks.
								key={phones.length}
								phones={phones}
								busy={saving}
								onAgreed={async (clientIds, how) => {
									setSaving(true);
									await markAgreed(clientIds, how);
									setSaving(false);
								}}
							/>
						) : (
							<>
								{reason === "missing_field" ? (
									<p className="px-4 pt-1 text-sm text-muted-foreground">Your message has a field they have nothing for.</p>
								) : null}
								<p className="px-4 py-2 text-foreground">{phones.flatMap((phone) => phone.names).join(", ")}</p>
							</>
						)}
					</section>
				))}
			</div>
		</div>
	);
}

/** Keeps who she picked under a name, for next time. */
function SavedList({
	api,
	audience,
	lists,
	onLists,
}: {
	api: WhatsappApi;
	audience: Audience;
	lists: ClientListChoice[];
	onLists: (lists: ClientListChoice[]) => void;
}) {
	const confirm = useConfirm();
	const [naming, setNaming] = useState(false);
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);
	const { group, listed } = audience;
	const current = lists.find((list) => group === `list:${list.id}`);
	const changed = current ? current.clientIds.length !== listed.length || current.clientIds.some((id) => !listed.includes(id)) : false;

	const save = async (list: { id?: string; name: string }) => {
		if (!list.name.trim()) return;
		setBusy(true);
		const result = await api.saveList({ ...list, clientIds: listed }).catch((): { data?: ClientListChoice; error: string } => ({ error: "Couldn't save the list" }));
		setBusy(false);
		if (!result.data) {
			notifyActionError(result, "Couldn't save the list");
			return;
		}
		const saved = result.data;
		onLists([...lists.filter((one) => one.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
		audience.keepAs(saved);
		setNaming(false);
		setName("");
		notify.success("List saved", saved.name);
	};
	const remove = async (list: ClientListChoice) => {
		if (!(await confirm({ title: `Delete the list “${list.name}”?`, description: "The clients on it stay.", confirmLabel: "Delete list", destructive: true }))) return;
		setBusy(true);
		const result = await api.deleteList(list.id).catch(() => ({ error: "Couldn't delete the list" }));
		setBusy(false);
		if (result.error) {
			notifyActionError(result, "Couldn't delete the list");
			return;
		}
		onLists(lists.filter((one) => one.id !== list.id));
		audience.forgetGroup();
		notify.success("List deleted");
	};

	if (naming) {
		return (
			<div className="flex gap-2">
				<Input
					autoFocus
					aria-label="The list's name"
					placeholder="Mercredi matin"
					maxLength={60}
					value={name}
					onChange={(event) => setName(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							void save({ name });
						}
						if (event.key === "Escape") {
							event.stopPropagation();
							setNaming(false);
						}
					}}
					className="h-11 rounded-xl bg-card"
				/>
				<Button type="button" className="h-11 rounded-xl" disabled={busy || !name.trim()} onClick={() => save({ name })}>
					Save
				</Button>
				<Button type="button" variant="ghost" className="h-11 rounded-xl" disabled={busy} onClick={() => setNaming(false)}>
					Back
				</Button>
			</div>
		);
	}
	return (
		<div className="-mx-2 flex flex-wrap gap-1">
			{current && changed ? (
				<Button type="button" variant="ghost" className="h-10 rounded-xl px-3 text-primary" disabled={busy} onClick={() => save(current)}>
					<SaveAdd size={18} aria-hidden />
					Update “{current.name}”
				</Button>
			) : null}
			{current && !changed ? null : (
				<Button type="button" variant="ghost" className="h-10 rounded-xl px-3 text-primary" disabled={busy || !listed.length} onClick={() => setNaming(true)}>
					{current ? null : <SaveAdd size={18} aria-hidden />}
					{current ? "Save as a new list" : "Save as a list"}
				</Button>
			)}
			{current ? (
				<Button type="button" variant="ghost" className="h-10 rounded-xl px-3 text-muted-foreground" disabled={busy} onClick={() => remove(current)}>
					<Trash size={18} aria-hidden />
					Delete list
				</Button>
			) : null}
		</div>
	);
}

/** Who gets the message: a group to start from, clients added by name, then a tick per phone. */
export function AudiencePicker({
	api,
	audience,
	lists,
	onLists,
	labelledBy,
}: {
	api: WhatsappApi;
	audience: Audience;
	lists: ClientListChoice[];
	onLists: (lists: ClientListChoice[]) => void;
	labelledBy: string;
}) {
	const { group, people, recipients, leftOut, checking, loadingGroup, pickGroup } = audience;
	return (
		<div className="grid grid-cols-[minmax(0,1fr)] gap-3">
			<div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 sm:items-start">
				<Select value={group ?? ""} onValueChange={(next) => pickGroup(next as GroupKey)}>
					<SelectTrigger aria-labelledby={labelledBy} className="w-full rounded-xl bg-card text-base data-[size=default]:h-11 md:text-sm">
						<SelectValue placeholder="Pick a group" />
					</SelectTrigger>
					<SelectContent position="popper" className="rounded-xl">
						{lists.length ? (
							<SelectGroup>
								<SelectLabel>Your lists</SelectLabel>
								{lists.map((list) => (
									<SelectItem key={list.id} value={`list:${list.id}`} className="min-h-10">
										{list.name}
									</SelectItem>
								))}
							</SelectGroup>
						) : null}
						<SelectGroup>
							{lists.length ? <SelectLabel>Groups</SelectLabel> : null}
							{PRESETS.map((preset) => (
								<SelectItem key={preset} value={preset} className="min-h-10">
									{PRESET_LABELS[preset]}
								</SelectItem>
							))}
						</SelectGroup>
					</SelectContent>
				</Select>
				<AddClient api={api} onList={new Set(people.map((client) => client.id))} onAdd={audience.add} />
			</div>

			<div aria-live="polite" aria-busy={checking} className={cn("grid grid-cols-[minmax(0,1fr)] gap-3 transition-opacity", checking && "opacity-60")}>
				{recipients.length ? <Recipients audience={audience} /> : null}
				{leftOut.length ? <LeftOutList audience={audience} /> : null}
				{people.length && !recipients.length && !leftOut.length ? (
					checking ? (
						<p className="rounded-2xl border bg-card px-4 py-3 text-sm text-muted-foreground">Checking who can get it…</p>
					) : (
						<p className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card px-4 py-2 text-sm text-muted-foreground">
							Couldn&apos;t check who can get it.
							<Button type="button" variant="ghost" className="h-10 rounded-xl text-primary" onClick={audience.recheck}>
								Try again
							</Button>
						</p>
					)
				) : null}
				{!people.length && group && !loadingGroup ? (
					<p className="rounded-2xl border bg-card px-4 py-3 text-sm text-muted-foreground">Nobody is in this group right now.</p>
				) : null}
			</div>
			{people.length ? <SavedList api={api} audience={audience} lists={lists} onLists={onLists} /> : null}
		</div>
	);
}
