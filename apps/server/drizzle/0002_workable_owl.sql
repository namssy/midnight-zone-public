DROP INDEX `runs_ranking_idx`;--> statement-breakpoint
ALTER TABLE `runs` ADD `mode` text DEFAULT 'classic' NOT NULL;--> statement-breakpoint
CREATE INDEX `runs_ranking_idx` ON `runs` (`mode`,`ruleset_version`,`ticks`,`created_at`);--> statement-breakpoint
ALTER TABLE `sessions` ADD `mode` text DEFAULT 'classic' NOT NULL;