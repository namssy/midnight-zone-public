CREATE TABLE `runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` text NOT NULL,
	`nickname` text,
	`ticks` integer NOT NULL,
	`ruleset_version` integer NOT NULL,
	`inputs` text NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `runs_session_id_unique` ON `runs` (`session_id`);--> statement-breakpoint
CREATE INDEX `runs_ranking_idx` ON `runs` (`ruleset_version`,`ticks`,`created_at`);--> statement-breakpoint
CREATE INDEX `runs_nickname_idx` ON `runs` (`nickname`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`seed` integer NOT NULL,
	`ruleset_version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE INDEX `sessions_created_at_idx` ON `sessions` (`created_at`);