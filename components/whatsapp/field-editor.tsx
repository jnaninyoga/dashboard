"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { type FieldKey, FIELDS } from "@/lib/domain/whatsapp/fields";
import { fieldsUsed, fromSegments, MAX_BODY, type Segment, toSegments } from "@/lib/domain/whatsapp/text";
import { cn } from "@/lib/utils/ui";

import { Add } from "iconsax-reactjs";

import { FIELD_CHIP, fieldLabel } from "./message-text";

/** An invisible character after a chip that ends the text: without it, browsers have nowhere to put the caret. */
const HOLD = "\u200B";
/** From here on, she sees how much room is left. */
const COUNT_FROM = MAX_BODY - 200;

const isChip = (node: Node | null): node is HTMLElement => node instanceof HTMLElement && node.dataset.field !== undefined;

function chip(key: FieldKey): HTMLElement {
	const span = document.createElement("span");
	span.contentEditable = "false";
	span.dataset.field = key;
	span.className = FIELD_CHIP;
	// Read out as "Field: First name", so it isn't taken for her own words.
	const spoken = document.createElement("span");
	spoken.className = "sr-only";
	spoken.textContent = "Field: ";
	span.append(spoken, fieldLabel(key));
	return span;
}

function toNodes(text: string): DocumentFragment {
	const nodes = document.createDocumentFragment();
	for (const segment of toSegments(text)) nodes.append(segment.type === "text" ? segment.text : chip(segment.key));
	if (isChip(nodes.lastChild)) nodes.append(HOLD);
	return nodes;
}

/** The text an editor (or a copied piece of it) holds. Browsers break lines with a character, a <br> or a block. */
function read(root: Node): string {
	const segments: Segment[] = [];
	const walk = (node: Node) => {
		for (const child of node.childNodes) {
			if (isChip(child)) segments.push({ type: "field", key: child.dataset.field as FieldKey });
			else if (child instanceof Text) segments.push({ type: "text", text: child.data.replaceAll(HOLD, "") });
			else if (child instanceof HTMLBRElement) segments.push({ type: "text", text: "\n" });
			else {
				if (child instanceof HTMLDivElement && segments.length) segments.push({ type: "text", text: "\n" });
				walk(child);
			}
		}
	};
	walk(root);
	return fromSegments(segments);
}

/** The chip right before (or after) the caret, when nothing but the invisible character is between them. */
function chipBeside(range: Range, side: "before" | "after"): HTMLElement | null {
	const { startContainer: node, startOffset: offset } = range;
	const before = side === "before";
	let next: Node | null;
	if (node instanceof Text) {
		if ((before ? node.data.slice(0, offset) : node.data.slice(offset)).replaceAll(HOLD, "")) return null;
		next = before ? node.previousSibling : node.nextSibling;
	} else next = node.childNodes[before ? offset - 1 : offset] ?? null;
	while (next instanceof Text && !next.data.replaceAll(HOLD, "")) next = before ? next.previousSibling : next.nextSibling;
	return isChip(next) ? next : null;
}

/** The characters around the caret, to put a space between a field and a word. */
function around(root: HTMLElement, range: Range): [before: string, after: string] {
	const part = document.createRange();
	part.selectNodeContents(root);
	part.setEnd(range.startContainer, range.startOffset);
	const before = read(part.cloneContents());
	part.selectNodeContents(root);
	part.setStart(range.endContainer, range.endOffset);
	return [before.at(-1) ?? "", read(part.cloneContents())[0] ?? ""];
}

/**
 * Where she writes a message. Fields are chips she adds with the buttons
 * below: they behave as one letter, so one Backspace removes a whole chip,
 * and no one ever types braces. The browser owns what's inside; React only
 * hears about it, and writes it again when the text changes from outside.
 */
export function FieldEditor({
	id,
	labelledBy,
	describedBy,
	value,
	onChange,
	invalid = false,
	dir = "ltr",
}: {
	id: string;
	labelledBy: string;
	describedBy?: string;
	/** Her text, with its fields as `{{first_name}}`. */
	value: string;
	onChange: (text: string) => void;
	invalid?: boolean;
	dir?: "ltr" | "rtl";
}) {
	const root = useRef<HTMLDivElement>(null);
	/** Where the caret was last, for a button pressed after leaving the editor. */
	const caret = useRef<Range | null>(null);

	useLayoutEffect(() => {
		const editor = root.current!;
		if (read(editor) === value) return;
		editor.replaceChildren(toNodes(value));
		caret.current = null;
	}, [value]);

	const changed = () => {
		const text = read(root.current!);
		// Emptied, browsers leave one blank line behind.
		if (text === "\n") root.current!.replaceChildren();
		onChange(text === "\n" ? "" : text);
	};
	const latest = useRef(changed);
	useEffect(() => {
		latest.current = changed;
	});

	useEffect(() => {
		const editor = root.current!;
		const remember = () => {
			const selection = document.getSelection();
			if (selection?.rangeCount && editor.contains(selection.anchorNode)) caret.current = selection.getRangeAt(0).cloneRange();
		};
		// React's onBeforeInput is another, older event without `inputType`.
		const beforeInput = (event: InputEvent) => {
			const side = { deleteContentBackward: "before", deleteContentForward: "after" }[event.inputType] as "before" | "after" | undefined;
			const selection = document.getSelection();
			if (!side || !selection?.isCollapsed || !selection.rangeCount) return;
			const beside = chipBeside(selection.getRangeAt(0), side);
			if (!beside) return;
			event.preventDefault();
			beside.remove();
			latest.current();
		};
		document.addEventListener("selectionchange", remember);
		editor.addEventListener("beforeinput", beforeInput);
		return () => {
			document.removeEventListener("selectionchange", remember);
			editor.removeEventListener("beforeinput", beforeInput);
		};
	}, []);

	/** Puts text, fields included, where the caret is, and leaves the caret after it. */
	const insert = (text: string) => {
		const editor = root.current!;
		editor.focus({ preventScroll: true });
		const selection = document.getSelection()!;
		let range = caret.current;
		if (!range || !editor.contains(range.commonAncestorContainer)) {
			range = document.createRange();
			range.selectNodeContents(editor);
			range.collapse(false);
		}
		range.deleteContents();
		const nodes = toNodes(text);
		const last = nodes.lastChild;
		range.insertNode(nodes);
		if (last) range.setStartAfter(last);
		range.collapse(true);
		selection.removeAllRanges();
		selection.addRange(range);
		caret.current = range.cloneRange();
		changed();
	};

	const insertField = (key: FieldKey) => {
		const editor = root.current!;
		const range = caret.current;
		const [before, after] = range && editor.contains(range.commonAncestorContainer) ? around(editor, range) : [value.at(-1) ?? "", ""];
		// "Bonjour" + the field needs a space; "l'" and "(" don't.
		const open = !before || /[\s(«"'’]/.test(before);
		insert(`${open ? "" : " "}{{${key}}}${/[\p{L}\p{N}]/u.test(after) ? " " : ""}`);
	};

	const copy = (event: React.ClipboardEvent, cut: boolean) => {
		const selection = document.getSelection();
		if (!selection?.rangeCount || selection.isCollapsed) return;
		event.preventDefault();
		// Copied as text, a chip would come back as the plain words "First name".
		event.clipboardData.setData("text/plain", read(selection.getRangeAt(0).cloneContents()));
		if (cut) insert("");
	};
	const paste = (event: React.ClipboardEvent) => {
		const text = event.clipboardData.getData("text/plain");
		if (!fieldsUsed(text).length) return;
		event.preventDefault();
		insert(text);
	};

	const { length } = value;
	return (
		<div className="grid gap-3">
			<div className="relative">
				<div
					ref={root}
					id={id}
					role="textbox"
					tabIndex={0}
					aria-multiline
					aria-labelledby={labelledBy}
					aria-describedby={describedBy}
					aria-invalid={invalid || undefined}
					dir={dir}
					contentEditable="plaintext-only"
					suppressContentEditableWarning
					spellCheck
					onInput={changed}
					onCopy={(event) => copy(event, false)}
					onCut={(event) => copy(event, true)}
					onPaste={paste}
					className={cn(
						"min-h-32 rounded-2xl border border-input bg-card px-4 py-3 text-base leading-7 wrap-break-word whitespace-pre-wrap shadow-xs transition-[border-color,box-shadow] outline-none",
						"focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
						"aria-invalid:border-destructive aria-invalid:ring-destructive/20",
					)}
				/>
				{value ? null : (
					<p aria-hidden dir={dir} className="pointer-events-none absolute inset-x-4 top-3 text-base leading-7 text-muted-foreground">
						Write your message…
					</p>
				)}
				{length > COUNT_FROM ? (
					<p className={cn("pt-1.5 text-right text-sm tabular-nums", length > MAX_BODY ? "text-destructive" : "text-muted-foreground")}>
						{length.toLocaleString("en")} / {MAX_BODY.toLocaleString("en")}
					</p>
				) : null}
			</div>
			<div role="group" aria-labelledby={`${id}-fields`} className="flex flex-wrap gap-2">
				<p id={`${id}-fields`} className="basis-full text-sm text-muted-foreground">
					Add what changes for each client:
				</p>
				{FIELDS.map((field) => (
					<button
						key={field.key}
						type="button"
						// Taking the focus would close the phone's keyboard.
						onPointerDown={(event) => event.preventDefault()}
						onMouseDown={(event) => event.preventDefault()}
						onClick={() => insertField(field.key)}
						className="flex h-10 items-center gap-1 rounded-full bg-primary/10 pr-3.5 pl-2.5 text-sm font-medium text-primary transition-colors outline-none hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-primary/20"
					>
						<Add size={18} aria-hidden />
						{field.label}
					</button>
				))}
			</div>
		</div>
	);
}
