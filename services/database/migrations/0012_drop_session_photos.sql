-- Photos live on R2 (session_media) since slice 1. This refuses to run while a photo is still saved
-- in the database the old way, so none is lost: add it again in her Photos section, delete the row, rerun.
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "session_photos") THEN
		RAISE EXCEPTION 'session_photos still holds % photo(s): add them again in the Photos section and delete the rows first', (SELECT count(*) FROM "session_photos");
	END IF;
END $$;--> statement-breakpoint
DROP TABLE "session_photos";
