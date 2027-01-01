import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Real server actions against a real Postgres (`pnpm test:db`). Only what
// can't run outside Next, or would call Google or storage, is replaced.
export default defineConfig({
	resolve: {
		alias: [
			{ find: "next/cache", replacement: at("./tests/db/stubs/next-cache.ts") },
			{ find: "next/server", replacement: at("./tests/db/stubs/next-server.ts") },
			{ find: "@/lib/auth/require-user", replacement: at("./tests/db/stubs/require-user.ts") },
			{ find: "@/lib/notifications/push", replacement: at("./tests/db/stubs/push.ts") },
			{ find: "@/services/google", replacement: at("./tests/db/stubs/google.ts") },
			{ find: "@/lib/media/r2", replacement: at("./tests/db/stubs/r2.ts") },
			{ find: "@", replacement: at("./") },
		],
	},
	test: {
		include: ["tests/db/**/*.test.ts"],
		environment: "node",
		globalSetup: "./tests/db/database.ts",
		setupFiles: "./tests/db/setup.ts",
		// They share one database, and each file empties it first.
		fileParallelism: false,
		testTimeout: 60_000,
		env: { TZ: "UTC" },
	},
});
