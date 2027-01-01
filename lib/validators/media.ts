import { z } from "zod";

const role = z.enum(["main", "thumb", "social"]);
const photoType = z.enum(["image/webp", "image/jpeg"]);
const framing = z.number().min(0).max(1);
const side = z.number().int().min(1).max(10_000);

/** The files her browser is about to upload for one photo: each role once, at most the three. */
export const prepareUploadSchema = z
	.array(z.object({ role, type: z.string().max(100), size: z.number().int() }))
	.min(1)
	.max(3)
	.refine((files) => new Set(files.map((f) => f.role)).size === files.length, "Each file once");

/** A photo whose files are uploaded: their id, the type of the photo and its thumbnail, and its size. */
export const addMediaSchema = z.object({ id: z.uuid(), type: photoType, width: side, height: side, framing });

export const reorderMediaSchema = z.array(z.uuid()).min(1).max(200);

/** A new Instagram frame: where it sits, and the id its new 4:5 copy was uploaded under. */
export const reframeMediaSchema = z.object({ id: z.uuid(), framing });
