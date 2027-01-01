// Storage for the database tests: an in-memory bucket with the same exports as lib/media/r2.ts.
// A test "uploads" by putting an object at the key a signed URL names (memory://<key>).

export class MediaNotConfigured extends Error {}

export const objects = new Map<string, { size: number; type: string }>();

let failDelete = false;
/** The next delete fails as if storage were unreachable. */
export function failNextDelete(): void {
	failDelete = true;
}

export const mediaStore = () => ({ bucket: "test-dev", endpoint: "memory://", publicUrl: "https://media.test" });

export async function signUpload(key: string, _type: string, _size: number): Promise<string> {
	return `memory://${key}`;
}

export async function readObject(key: string): Promise<{ size: number; type: string } | null> {
	return objects.get(key) ?? null;
}

export async function deleteObjects(keys: string[]): Promise<void> {
	if (failDelete) {
		failDelete = false;
		throw new Error("Storage answered 503 deleting an object.");
	}
	for (const key of keys) objects.delete(key);
}

export function mediaUrl(key: string): string {
	return `https://media.test/${key}`;
}
