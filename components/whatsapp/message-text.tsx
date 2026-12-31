import { FIELDS } from "@/lib/domain/whatsapp/fields";
import { toSegments } from "@/lib/domain/whatsapp/text";

/** A field in a message, wherever one shows: the editor builds the same chip by hand. */
export const FIELD_CHIP = "mx-px inline rounded-md bg-primary/10 box-decoration-clone px-1.5 py-0.5 font-medium text-primary";

export const fieldLabel = (key: string) => FIELDS.find((field) => field.key === key)?.label ?? key;

/** Her text as she wrote it, its fields as chips. */
export function MessageText({ text }: { text: string }) {
	return toSegments(text).map((segment, i) =>
		segment.type === "text" ? (
			segment.text
		) : (
			<span key={i} className={FIELD_CHIP}>
				{fieldLabel(segment.key)}
			</span>
		),
	);
}
