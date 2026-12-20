import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const saveData = sqliteTable("save_data", {
  id: integer("id").primaryKey(),
  data: text("data").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const runs = sqliteTable("runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hero: text("hero").notNull(),
  mapId: text("map_id").notNull(),
  timeSec: integer("time_sec").notNull(),
  kills: integer("kills").notNull(),
  level: integer("level").notNull(),
  victory: integer("victory").notNull(),
  coins: integer("coins").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
