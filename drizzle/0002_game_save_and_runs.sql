DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE save_data (
  id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hero TEXT NOT NULL,
  map_id TEXT NOT NULL,
  time_sec INTEGER NOT NULL,
  kills INTEGER NOT NULL,
  level INTEGER NOT NULL,
  victory INTEGER NOT NULL,
  coins INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
