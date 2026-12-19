import { PrismaClient } from "@prisma/client";
import { AGE_GROUP_KEYS, birthDateRange, getAgeGroup } from "./src/lib/ageGroups";
import { ACTIVE_SUB_WHERE } from "./src/server/utils/subscriptionFilters";

const db = new PrismaClient();
(async () => {
  const where = { subscriptions: { some: ACTIVE_SUB_WHERE } };
  const all = await db.membership.findMany({ where, select: { user: { select: { birthDate: true } } } });
  const js: Record<string, number> = {};
  for (const m of all) js[getAgeGroup(m.user.birthDate).key] = (js[getAgeGroup(m.user.birthDate).key] ?? 0) + 1;
  const sql: Record<string, number> = {};
  for (const key of AGE_GROUP_KEYS) {
    sql[key] = await db.membership.count({ where: { ...where, AND: [{ OR: [{ user: { birthDate: birthDateRange(key) ?? null } }] }] } });
  }
  console.log("active members", all.length);
  console.log("bucketed in JS ", js);
  console.log("filtered in DB ", sql);
  const two = await db.membership.count({
    where: { ...where, AND: [{ OR: (["TEEN", "SENIOR"] as const).map((k) => ({ user: { birthDate: birthDateRange(k) ?? null } })) }] },
  });
  console.log("TEEN + SENIOR ticked together:", two);
})().catch(console.error).finally(() => db.$disconnect());
