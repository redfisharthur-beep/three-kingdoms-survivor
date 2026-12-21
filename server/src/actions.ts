import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const profileSchema = z.object({
  coins: z.number().int().min(0).max(100000000),
  unlocked: z.array(z.string().max(40)).max(50),
  upgrades: z.record(z.string().max(40), z.number().int().min(0).max(20)),
  achievements: z.array(z.string().max(60)).max(200),
  totalKills: z.number().int().min(0).max(100000000),
  totalRuns: z.number().int().min(0).max(1000000),
  wins: z.number().int().min(0).max(1000000),
  bestTime: z.number().int().min(0).max(100000),
  bestKills: z.number().int().min(0).max(10000000),
  muted: z.boolean(),
  // 螢幕震動開關：舊存檔無此欄位，optional 保證相容（讀取時補預設 true）
  shake: z.boolean().optional(),
});

const defaultProfile: z.infer<typeof profileSchema> = {
  coins: 0,
  unlocked: ["zhaoyun", "guanyu", "zhangfei"],
  upgrades: {},
  achievements: [],
  totalKills: 0,
  totalRuns: 0,
  wins: 0,
  bestTime: 0,
  bestKills: 0,
  muted: false,
  shake: true,
};

const runSchema = z.object({
  id: z.number(),
  hero: z.string(),
  mapId: z.string(),
  timeSec: z.number(),
  kills: z.number(),
  level: z.number(),
  victory: z.boolean(),
  coins: z.number(),
  createdAt: z.string(),
});

export const Actions = {
  getSave: defineAction({
    description: "讀取玩家存檔（金幣、解鎖武將、永久強化、成就與紀錄）。",
    request: z.object({}),
    response: z.object({
      profile: profileSchema,
      runs: z.array(runSchema),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.saveData).where(eq(schema.saveData.id, 1));
      let profile = defaultProfile;
      const row = rows[0];
      if (row) {
        try {
          const parsed = profileSchema.safeParse(JSON.parse(row.data));
          if (parsed.success) profile = { ...parsed.data, shake: parsed.data.shake ?? true };
        } catch {
          profile = defaultProfile;
        }
      }
      const runRows = await db
        .select()
        .from(schema.runs)
        .orderBy(desc(schema.runs.id))
        .limit(20);
      return {
        profile,
        runs: runRows.map((r) => ({
          id: r.id,
          hero: r.hero,
          mapId: r.mapId,
          timeSec: r.timeSec,
          kills: r.kills,
          level: r.level,
          victory: r.victory === 1,
          coins: r.coins,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  updateSave: defineAction({
    description: "保存玩家存檔，並可同時記錄一局結算結果。",
    request: z.object({
      profile: profileSchema,
      run: z
        .object({
          hero: z.string().min(1).max(40),
          mapId: z.string().min(1).max(40),
          timeSec: z.number().int().min(0).max(100000),
          kills: z.number().int().min(0).max(10000000),
          level: z.number().int().min(1).max(999),
          victory: z.boolean(),
          coins: z.number().int().min(0).max(1000000),
        })
        .optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const data = JSON.stringify(args.profile);
      const existing = await db.select().from(schema.saveData).where(eq(schema.saveData.id, 1));
      if (existing[0]) {
        await db
          .update(schema.saveData)
          .set({ data, updatedAt: new Date() })
          .where(eq(schema.saveData.id, 1));
      } else {
        await db.insert(schema.saveData).values({ id: 1, data, updatedAt: new Date() });
      }
      if (args.run) {
        await db.insert(schema.runs).values({
          hero: args.run.hero,
          mapId: args.run.mapId,
          timeSec: args.run.timeSec,
          kills: args.run.kills,
          level: args.run.level,
          victory: args.run.victory ? 1 : 0,
          coins: args.run.coins,
          createdAt: new Date(),
        });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
