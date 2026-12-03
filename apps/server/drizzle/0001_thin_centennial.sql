CREATE TABLE `stats_daily` (
	`day` text NOT NULL,
	`event` text NOT NULL,
	`dimension` text NOT NULL,
	`value` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `event`, `dimension`, `value`)
);
--> statement-breakpoint
CREATE TABLE `stats_salts` (
	`day` text PRIMARY KEY NOT NULL,
	`salt` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `stats_visitors` (
	`day` text NOT NULL,
	`visitor` text NOT NULL,
	`device` text NOT NULL,
	`visits` integer DEFAULT 0 NOT NULL,
	`sessions` integer DEFAULT 0 NOT NULL,
	`runs` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`day`, `visitor`)
);
