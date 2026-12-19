const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
const H8 = 8 * 3600e3, DAY = 864e5;
const yr = (d) => new Date(d.getTime() + H8).getUTCFullYear();
(async () => {
  const now = new Date();
  const raw = await p.subscription.findMany({
    where: { deletedAt: null, package: { type: "GYM_MEMBERSHIP" } },
    select: { memberId: true, startDate: true, endDate: true, isActive: true, isFrozen: true,
      payments: { where: { status: "SUCCESS", deletedAt: null, paidAt: { not: null } }, select: { id: true }, take: 1 } },
  });
  const subs = raw.filter((s) => s.payments.length > 0 || s.isActive || s.isFrozen);
  const by = new Map();
  for (const s of subs) { if (!by.has(s.memberId)) by.set(s.memberId, []); by.get(s.memberId).push(s); }
  let ever = 0, activeNow = 0, continuous = 0, continuousStrict = 0;
  const contByJoinYear = {}, activeByJoinYear = {};
  for (const list of by.values()) {
    list.sort((a, b) => a.startDate - b.startDate);
    const started = list.filter((s) => s.startDate <= now);
    if (!started.length) continue;
    ever++;
    const isActive = started.some((s) => s.isFrozen || !s.endDate || s.endDate > now);
    if (!isActive) continue;
    activeNow++;
    const jy = yr(started[0].startDate);
    activeByJoinYear[jy] = (activeByJoinYear[jy] || 0) + 1;
    let maxGap = 0, coveredUntil = started[0].endDate;
    for (let i = 1; i < started.length; i++) {
      const gap = Math.floor((started[i].startDate - coveredUntil) / DAY);
      if (gap > maxGap) maxGap = gap;
      if (started[i].endDate > coveredUntil) coveredUntil = started[i].endDate;
    }
    if (maxGap <= 30) { continuous++; contByJoinYear[jy] = (contByJoinYear[jy] || 0) + 1; }
    if (maxGap <= 0) continuousStrict++;
  }
  console.log({ everMember: ever, activeNow, continuousSinceJoin_gap30: continuous, continuousSinceJoin_noGap: continuousStrict });
  console.log("active now by join year", activeByJoinYear);
  console.log("continuous (<=30d gap) by join year", contByJoinYear);
})().catch(console.error).finally(() => p.$disconnect());
