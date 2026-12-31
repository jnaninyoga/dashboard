/**
 * The database the tests empty and fill. Its name must end in `_test` and it
 * must be on this machine, so no mistake can point them at a real one.
 */
export function testDatabaseUrl(): string {
	const url = process.env.TEST_DATABASE_URL ?? "postgres://postgres:dev@localhost:54329/jnanin_test";
	const { hostname, pathname } = new URL(url);
	if (!["localhost", "127.0.0.1"].includes(hostname) || !/^\/\w+_test$/.test(pathname)) {
		throw new Error("TEST_DATABASE_URL must be a local database whose name ends in _test");
	}
	return url;
}
