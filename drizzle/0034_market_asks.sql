CREATE TABLE "market_ask" (
	"id" serial PRIMARY KEY NOT NULL,
	"token_id" text NOT NULL,
	"slug" text NOT NULL,
	"seller" text NOT NULL,
	"price" double precision NOT NULL,
	"currency" text NOT NULL,
	"price_usd" double precision,
	"seen_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone,
	"outcome" text,
	"sent_to" text,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "market_ask_open_unique" ON "market_ask" USING btree ("seller","token_id") WHERE "market_ask"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "market_ask_unsettled_idx" ON "market_ask" USING btree ("ended_at") WHERE "market_ask"."outcome" is null;--> statement-breakpoint
CREATE INDEX "market_ask_slug_idx" ON "market_ask" USING btree ("slug","sent_at");