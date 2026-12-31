"use client";

import { useEffect, useId, useRef, useState } from "react";

import { type ClientChoice } from "@/lib/actions/whatsapp/messages";
import { useDebounce } from "@/lib/hooks/use-debounce";

import { ProfileAdd, Refresh } from "iconsax-reactjs";

import { type WhatsappApi } from "./api";

/** Finds a client by name or phone and adds them to who gets the message. */
export function AddClient({ api, onList, onAdd }: { api: WhatsappApi; onList: Set<string>; onAdd: (client: ClientChoice) => void }) {
	const [query, setQuery] = useState("");
	const [found, setFound] = useState<{ query: string; clients: ClientChoice[]; failed?: boolean }>({ query: "", clients: [] });
	const input = useRef<HTMLInputElement>(null);
	const listId = useId();
	const typed = query.trim();
	const searched = useDebounce(typed, 250);

	useEffect(() => {
		if (!searched) return;
		let live = true;
		const show = (clients?: ClientChoice[]) => {
			if (live) setFound({ query: searched, clients: clients ?? [], failed: !clients });
		};
		api.search(searched).then(
			(result) => show(result.data),
			() => show(),
		);
		return () => {
			live = false;
		};
	}, [api, searched]);

	const waiting = found.query !== typed;
	const first = waiting ? undefined : found.clients.find((client) => !onList.has(client.id));
	const add = (client: ClientChoice) => {
		onAdd(client);
		setQuery("");
		// Ready for the next name.
		input.current?.focus();
	};

	return (
		<div className="grid gap-2">
			<div className="flex h-11 items-center gap-2.5 rounded-xl border border-input bg-card px-3 shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
				<ProfileAdd size={20} aria-hidden className="shrink-0 text-muted-foreground" />
				<input
					ref={input}
					type="search"
					role="combobox"
					aria-expanded={typed !== ""}
					aria-controls={listId}
					aria-label="Add a client by name or phone"
					placeholder="Add a client"
					autoComplete="off"
					enterKeyHint="done"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter") {
							// Never sends the message.
							event.preventDefault();
							if (first) add(first);
						}
						if (event.key === "Escape" && query) {
							event.stopPropagation();
							setQuery("");
						}
					}}
					className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm [&::-webkit-search-cancel-button]:hidden"
				/>
				{typed && waiting ? <Refresh size={18} aria-hidden className="shrink-0 animate-spin text-primary motion-reduce:animate-none" /> : null}
			</div>
			{typed ? (
				<ul id={listId} aria-label="Clients found" className="max-h-64 overflow-y-auto rounded-2xl border bg-card p-1.5">
					{found.clients.map((client) => {
						const already = onList.has(client.id);
						return (
							<li key={client.id}>
								<button
									type="button"
									disabled={already}
									onClick={() => add(client)}
									className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition-colors outline-none hover:bg-muted focus-visible:bg-muted disabled:pointer-events-none"
								>
									<span className="min-w-0 truncate font-medium text-foreground">{client.fullName}</span>
									<span className="shrink-0 text-sm text-muted-foreground tabular-nums">{already ? "Already picked" : client.phone}</span>
								</button>
							</li>
						);
					})}
					{found.clients.length ? null : (
						<li className="p-3 text-sm text-muted-foreground">
							{waiting ? "Searching…" : found.failed ? "Couldn't search your clients. Try again." : `No client matches “${typed}”.`}
						</li>
					)}
				</ul>
			) : null}
		</div>
	);
}
