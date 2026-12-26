const work: Promise<unknown>[] = [];

/** `after` runs its work at once here; a test waits for it with `settled()`. */
export const after = (task: (() => unknown) | Promise<unknown>) => {
	work.push(Promise.resolve(typeof task === "function" ? task() : task));
};
export const settled = async () => {
	while (work.length) await work.shift();
};
