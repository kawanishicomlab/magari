CREATE TABLE `x_reads` (
	`day` text PRIMARY KEY NOT NULL,
	`posts` integer DEFAULT 0 NOT NULL,
	`stopped` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE `events` ADD `announce_searched_at` integer;