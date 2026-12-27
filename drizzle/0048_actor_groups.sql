CREATE TABLE `actor_groups` (
	`actor_id` text NOT NULL,
	`group_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`actor_id`, `group_id`),
	FOREIGN KEY (`actor_id`) REFERENCES `actors`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `actors`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `actor_groups_group_idx` ON `actor_groups` (`group_id`);--> statement-breakpoint
-- これまで actors.group_id に 1 つだけ持っていた界隈を移す（列は残すが、もう読まない）
INSERT INTO `actor_groups` (`actor_id`, `group_id`, `created_at`)
SELECT `id`, `group_id`, unixepoch() FROM `actors` WHERE `group_id` IS NOT NULL AND `kind` = 'space';
