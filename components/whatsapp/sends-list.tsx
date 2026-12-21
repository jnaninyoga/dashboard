"use client";

import Link from "next/link";

import { DataTable } from "@/components/data-table";
import { type SendSummary } from "@/lib/actions/whatsapp/messages";
import { sendState } from "@/lib/domain/whatsapp/state";

import { type ColumnDef } from "@tanstack/react-table";

import { KIND_ICON, KIND_LABEL } from "./attachment-view";
import { MessageText } from "./message-text";
import { StatusChip } from "./status-chip";

const LINK = "rounded-sm text-foreground transition-colors outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring";

/** Her words, after the sign of what goes with them. */
function Words({ send: { file, text } }: { send: SendSummary }) {
	const Icon = file ? KIND_ICON[file.kind] : null;
	return (
		<>
			{file && Icon ? (
				<>
					<Icon size={18} variant="Bulk" aria-hidden className="mr-1.5 inline-block align-text-bottom text-primary" />
					<span className="sr-only">{KIND_LABEL[file.kind]}: </span>
				</>
			) : null}
			<MessageText text={text} />
		</>
	);
}

const columns: ColumnDef<SendSummary>[] = [
	{
		id: "message",
		header: "Message",
		enableSorting: false,
		// Her words take the spare width, and shorten first when there's none.
		meta: { className: "w-full max-w-0" },
		cell: ({ row }) => (
			<div className="grid gap-1">
				<Link href={`/messages/${row.original.id}`} className={`${LINK} truncate py-0.5`}>
					<Words send={row.original} />
				</Link>
				<span className="truncate text-sm text-muted-foreground tabular-nums">{sendState(row.original).line}</span>
			</div>
		),
	},
	{
		id: "state",
		header: "Status",
		enableSorting: false,
		meta: { className: "px-5" },
		cell: ({ row }) => <StatusChip {...sendState(row.original)} />,
	},
	{
		id: "written",
		header: "Written",
		accessorFn: (send) => new Date(send.createdAt).getTime(),
		sortDescFirst: true,
		meta: { className: "px-5" },
		cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground tabular-nums">{row.original.written}</span>,
	},
];

/** Her messages as a table on a computer and as cards on a phone. */
export function SendsList({ sends, empty }: { sends: SendSummary[]; empty: React.ReactNode }) {
	return (
		<DataTable
			data={sends}
			columns={columns}
			noun={{ one: "message", many: "messages" }}
			getRowHref={(send) => `/messages/${send.id}`}
			initialSorting={[{ id: "written", desc: true }]}
			empty={empty}
			renderCard={(send) => {
				const state = sendState(send);
				return (
					<div className="grid gap-2.5">
						<div className="flex items-center justify-between gap-3">
							<StatusChip {...state} />
							<span className="text-sm text-muted-foreground tabular-nums">{send.written}</span>
						</div>
						<Link href={`/messages/${send.id}`} className={`${LINK} line-clamp-2 leading-7`}>
							<Words send={send} />
						</Link>
						<p className="text-sm text-muted-foreground tabular-nums">{state.line}</p>
					</div>
				);
			}}
		/>
	);
}
