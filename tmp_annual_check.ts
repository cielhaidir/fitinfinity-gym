import { PrismaClient } from "@prisma/client";
import { buildLoyalMembersReport } from "./src/server/utils/loyalMembers";

const db = new PrismaClient();
buildLoyalMembersReport(db)
  .then((rows) => {
    const counts: Record<string, number> = {};
    for (const r of rows.filter((x) => x.isFrozen)) counts[r.category] = (counts[r.category] ?? 0) + 1;
    console.log("frozen members by category", counts);
  })
  .catch(console.error)
  .finally(() => db.$disconnect());
