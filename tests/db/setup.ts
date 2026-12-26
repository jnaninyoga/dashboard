import { testDatabaseUrl } from "./url";

// Made-up keys and phones: nothing here can reach Meta or a client.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.META_APP_ID = "app";
process.env.META_APP_SECRET = "secret";
process.env.META_TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.WHATSAPP_TEST_RECIPIENTS = Array.from({ length: 60 }, (_, i) => `2126000000${String(i).padStart(2, "0")}`).join(",");
