// Small files made byte by byte, for the tests: enough for `inspectFile` to know them.

export const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
export const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** An MP4 box: its size, its name, what's in it. */
export const box = (name: string, ...inside: number[][]) => {
	const content = inside.flat();
	return [...u32(content.length + 8), ...ascii(name), ...content];
};
const track = (codec: string) =>
	box("trak", box("mdia", box("minf", box("stbl", box("stsd", [0, 0, 0, 0], u32(1), box(codec, u32(0)))))));

export const video = (brand: string, ...codecs: string[]) =>
	new Uint8Array([...box("ftyp", ascii(brand), u32(0)), ...box("mdat", ascii("hvc1 avc1 noise")), ...box("moov", ...codecs.map(track))]);
export const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
export const pdf = () => new Uint8Array(ascii("%PDF-1.7\n"));
