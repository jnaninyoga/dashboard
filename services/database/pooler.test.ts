import { describe, expect, it } from "vitest";

import { sessionPoolerProblem } from "./pooler";

// Fake credentials: only the host and port matter here.
const pooler = (port: string) => `postgresql://postgres.abc:secret@aws-1-eu-west-3.pooler.supabase.com:${port}/postgres`;

describe("sessionPoolerProblem", () => {
	it("refuses Supabase's Session pooler (port 5432)", () => {
		expect(sessionPoolerProblem(pooler("5432"))).toMatch(/6543/);
	});

	it("refuses the Session pooler when the port is left out (5432 is the default)", () => {
		expect(sessionPoolerProblem("postgresql://postgres.abc:secret@aws-1-eu-west-3.pooler.supabase.com/postgres")).toMatch(/6543/);
	});

	it("accepts Supabase's Transaction pooler (port 6543)", () => {
		expect(sessionPoolerProblem(pooler("6543"))).toBeNull();
	});

	it("accepts any other Postgres, such as CI's or the local container", () => {
		expect(sessionPoolerProblem("postgresql://ci:ci@localhost:5432/ci")).toBeNull();
		expect(sessionPoolerProblem("postgres://postgres:dev@localhost:54329/jnanin")).toBeNull();
	});

	it("never repeats the password in its message", () => {
		expect(sessionPoolerProblem(pooler("5432"))).not.toContain("secret");
	});

	it("leaves a missing or unreadable URL to the database client's own error", () => {
		expect(sessionPoolerProblem(undefined)).toBeNull();
		expect(sessionPoolerProblem("not a url")).toBeNull();
	});
});
