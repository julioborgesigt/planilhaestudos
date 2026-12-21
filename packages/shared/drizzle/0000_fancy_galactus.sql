CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_account_user` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `edital_topics` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`discipline_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	`code` text,
	`title` text NOT NULL,
	`label` text NOT NULL,
	`theory_completed` integer DEFAULT false NOT NULL,
	`lei_seca_completed` integer DEFAULT false NOT NULL,
	`juris_completed` integer DEFAULT false NOT NULL,
	`questions_completed` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`discipline_id`) REFERENCES `plan_disciplines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_topics_discipline_order` ON `edital_topics` (`discipline_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `import_export_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`plan_id` text,
	`kind` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`r2_input_key` text,
	`r2_output_key` text,
	`workflow_instance_id` text,
	`error_message` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_jobs_user_created` ON `import_export_jobs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notebook_attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`notebook_entry_id` text NOT NULL,
	`r2_key` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`notebook_entry_id`) REFERENCES `notebook_entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notebook_attachments_r2_key_unique` ON `notebook_attachments` (`r2_key`);--> statement-breakpoint
CREATE INDEX `idx_attachments_entry` ON `notebook_attachments` (`notebook_entry_id`);--> statement-breakpoint
CREATE TABLE `notebook_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`discipline_id` text NOT NULL,
	`study_block_id` text,
	`edital_topic_id` text,
	`study_date` text NOT NULL,
	`topic_text` text NOT NULL,
	`study_type` text,
	`lei_seca_articles` text DEFAULT '' NOT NULL,
	`jurisprudencia` text DEFAULT '' NOT NULL,
	`summary_notes` text DEFAULT '' NOT NULL,
	`doubts_attention` text DEFAULT '' NOT NULL,
	`review_status` text DEFAULT 'nao' NOT NULL,
	`content_hash` text,
	`vector_indexed_at` integer,
	`source_channel` text DEFAULT 'web' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`discipline_id`) REFERENCES `plan_disciplines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`study_block_id`) REFERENCES `study_blocks`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`edital_topic_id`) REFERENCES `edital_topics`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notebook_entries_study_block_id_unique` ON `notebook_entries` (`study_block_id`);--> statement-breakpoint
CREATE INDEX `idx_notebook_plan_disc_date` ON `notebook_entries` (`plan_id`,`discipline_id`,`study_date`);--> statement-breakpoint
CREATE INDEX `idx_notebook_review_status` ON `notebook_entries` (`plan_id`,`review_status`);--> statement-breakpoint
CREATE TABLE `plan_block_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`day_category` text NOT NULL,
	`slot_order` integer NOT NULL,
	`label` text NOT NULL,
	`planned_minutes` integer NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_plan_tpl_slot` ON `plan_block_templates` (`plan_id`,`day_category`,`slot_order`);--> statement-breakpoint
CREATE TABLE `plan_cycle_slots` (
	`id` text PRIMARY KEY NOT NULL,
	`cycle_id` text NOT NULL,
	`discipline_id` text NOT NULL,
	`slot_order` integer NOT NULL,
	`duration_minutes` integer NOT NULL,
	`suggested_focus` text NOT NULL,
	FOREIGN KEY (`cycle_id`) REFERENCES `plan_cycles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`discipline_id`) REFERENCES `plan_disciplines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_cycle_slot_order` ON `plan_cycle_slots` (`cycle_id`,`slot_order`);--> statement-breakpoint
CREATE TABLE `plan_cycles` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`code` text NOT NULL,
	`title` text NOT NULL,
	`group` text NOT NULL,
	`current_slot_order` integer DEFAULT 1 NOT NULL,
	`completed_loops` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_plan_cycle_code` ON `plan_cycles` (`plan_id`,`code`);--> statement-breakpoint
CREATE TABLE `plan_disciplines` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`short_name` text NOT NULL,
	`group` text NOT NULL,
	`exam_questions` integer NOT NULL,
	`hours_per_cycle` real NOT NULL,
	`color_hex` text DEFAULT '#1B365D' NOT NULL,
	`sort_order` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_plan_discipline_slug` ON `plan_disciplines` (`plan_id`,`slug`);--> statement-breakpoint
CREATE INDEX `idx_plan_disciplines_order` ON `plan_disciplines` (`plan_id`,`sort_order`);--> statement-breakpoint
CREATE TABLE `plan_holidays` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`date` text NOT NULL,
	`name` text NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_plan_holiday_date` ON `plan_holidays` (`plan_id`,`date`);--> statement-breakpoint
CREATE TABLE `revision_items` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`discipline_id` text NOT NULL,
	`source_block_id` text,
	`notebook_entry_id` text,
	`edital_topic_id` text,
	`topic_label` text NOT NULL,
	`reason` text NOT NULL,
	`trigger_accuracy` real,
	`due_date` text NOT NULL,
	`stage` integer DEFAULT 1 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`discipline_id`) REFERENCES `plan_disciplines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_block_id`) REFERENCES `study_blocks`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`notebook_entry_id`) REFERENCES `notebook_entries`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`edital_topic_id`) REFERENCES `edital_topics`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_revisions_plan_due` ON `revision_items` (`plan_id`,`status`,`due_date`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `idx_session_user` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `study_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`study_day_id` text NOT NULL,
	`date` text NOT NULL,
	`sort_order` integer NOT NULL,
	`title` text NOT NULL,
	`planned_minutes` integer NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`cycle_kind` text,
	`discipline_id` text,
	`study_type` text,
	`minutes_studied` integer,
	`pomodoros_completed` integer DEFAULT 0 NOT NULL,
	`questions_resolved` integer,
	`questions_correct` integer,
	`edital_topic_id` text,
	`topic_free_text` text,
	`manual_observation` text,
	`is_extra_block` integer DEFAULT false NOT NULL,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`study_day_id`) REFERENCES `study_days`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`discipline_id`) REFERENCES `plan_disciplines`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`edital_topic_id`) REFERENCES `edital_topics`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "chk_questions_non_negative" CHECK("study_blocks"."questions_resolved" IS NULL OR ("study_blocks"."questions_resolved" >= 0 AND COALESCE("study_blocks"."questions_correct", 0) <= "study_blocks"."questions_resolved")),
	CONSTRAINT "chk_minutes_non_negative" CHECK("study_blocks"."minutes_studied" IS NULL OR "study_blocks"."minutes_studied" >= 0)
);
--> statement-breakpoint
CREATE INDEX `idx_blocks_plan_date_order` ON `study_blocks` (`plan_id`,`date`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_blocks_plan_discipline` ON `study_blocks` (`plan_id`,`discipline_id`);--> statement-breakpoint
CREATE TABLE `study_days` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`day_number` integer NOT NULL,
	`date` text NOT NULL,
	`weekday_name` text NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`gross_target_minutes` integer NOT NULL,
	`net_target_minutes` integer NOT NULL,
	`daily_notes` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`plan_id`) REFERENCES `study_plans`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_study_day_date` ON `study_days` (`plan_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_study_day_num` ON `study_days` (`plan_id`,`day_number`);--> statement-breakpoint
CREATE TABLE `study_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`exam_name` text NOT NULL,
	`exam_board` text DEFAULT 'CEBRASPE' NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`timezone` text DEFAULT 'America/Recife' NOT NULL,
	`pomodoro_study_min` integer DEFAULT 45 NOT NULL,
	`pomodoro_break_min` integer DEFAULT 15 NOT NULL,
	`weekday_gross_min` integer DEFAULT 420 NOT NULL,
	`saturday_holiday_gross_min` integer DEFAULT 720 NOT NULL,
	`sunday_gross_min` integer DEFAULT 600 NOT NULL,
	`review_threshold` real DEFAULT 0.75 NOT NULL,
	`good_accuracy_band` real DEFAULT 0.8 NOT NULL,
	`warn_accuracy_band` real DEFAULT 0.65 NOT NULL,
	`is_public_template` integer DEFAULT false NOT NULL,
	`archived_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_plans_user` ON `study_plans` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`timezone` text DEFAULT 'America/Recife' NOT NULL,
	`active_plan_id` text,
	`calendar_feed_token` text,
	`inbound_notebook_token` text,
	`email_alerts_enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_calendar_feed_token_unique` ON `user` (`calendar_feed_token`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_inbound_notebook_token_unique` ON `user` (`inbound_notebook_token`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
