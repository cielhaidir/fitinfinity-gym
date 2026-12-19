import type { PrismaClient } from "@prisma/client";

const DAY_MS = 24 * 60 * 60 * 1000;
const REJOIN_THRESHOLD_DAYS = 30;

export type LoyaltyCategory = "LOYAL" | "NEW" | "RETURNED" | "FROZEN" | "STOPPED";

/**
 * Loyalty report, one row per member who ever had a paid GYM_MEMBERSHIP subscription.
 *
 * - LOYAL: active today, never lapsed for more than 30 days, and has extended at least once.
 * - NEW: active today on their first subscription (nothing to judge loyalty on yet).
 * - RETURNED: active today, but lapsed for more than 30 days at some point.
 * - FROZEN: no package running today, only kept alive by a freeze.
 * - STOPPED: nothing running, frozen or queued today.
 */
export async function buildLoyalMembersReport(db: PrismaClient) {
  const now = new Date();

  const [subsRaw, visits] = await Promise.all([
    db.subscription.findMany({
      where: { deletedAt: null, package: { type: "GYM_MEMBERSHIP" } },
      orderBy: { startDate: "asc" },
      select: {
        memberId: true,
        startDate: true,
        endDate: true,
        isActive: true,
        isFrozen: true,
        package: { select: { name: true } },
        member: { select: { user: { select: { name: true, email: true, phone: true } } } },
        payments: { where: { status: "SUCCESS", deletedAt: null }, select: { totalPayment: true } },
      },
    }),
    db.attendanceMember.groupBy({ by: ["memberId"], _count: { id: true }, _max: { checkin: true } }),
  ]);

  // Subscriptions that were never paid (pending / failed checkout) are not real memberships.
  const subs = subsRaw.filter((s) => s.payments.length > 0 || s.isActive || s.isFrozen);
  const visitMap = new Map(visits.map((v) => [v.memberId, v]));

  const byMember = new Map<string, typeof subs>();
  for (const s of subs) {
    const list = byMember.get(s.memberId) ?? [];
    list.push(s);
    byMember.set(s.memberId, list);
  }

  const rows = Array.from(byMember, ([memberId, list]) => {
    const first = list[0]!;
    const last = list[list.length - 1]!;

    // Walk the subscriptions in start order, tracking how far the member is covered,
    // so overlapping or queued packages are not mistaken for gaps.
    let coveredUntil = first.endDate;
    let rejoinCount = 0;
    let longestGapDays = 0;
    for (const s of list.slice(1)) {
      if (coveredUntil) {
        const gapDays = Math.floor((s.startDate.getTime() - coveredUntil.getTime()) / DAY_MS);
        if (gapDays > REJOIN_THRESHOLD_DAYS) rejoinCount += 1;
        longestGapDays = Math.max(longestGapDays, gapDays);
      }
      if (!s.endDate) coveredUntil = null;
      else if (coveredUntil && s.endDate > coveredUntil) coveredUntil = s.endDate;
    }

    const isFrozen = list.some((s) => s.isFrozen);
    const hasRunningPackage = !coveredUntil || coveredUntil > now;
    const isActive = isFrozen || hasRunningPackage;
    const category: LoyaltyCategory = !isActive
      ? "STOPPED"
      : !hasRunningPackage
        ? "FROZEN"
        : rejoinCount > 0
          ? "RETURNED"
          : list.length > 1
            ? "LOYAL"
            : "NEW";

    const tenureEnd = isActive || !coveredUntil ? now : coveredUntil;
    const visit = visitMap.get(memberId);

    return {
      memberId,
      name: first.member.user?.name ?? "Unknown",
      email: first.member.user?.email ?? "-",
      phone: first.member.user?.phone ?? "-",
      category,
      isFrozen,
      joinDate: first.startDate,
      tenureDays: Math.max(0, Math.floor((tenureEnd.getTime() - first.startDate.getTime()) / DAY_MS)),
      subscriptionCount: list.length,
      renewalCount: list.length - 1 - rejoinCount,
      rejoinCount,
      longestGapDays,
      lastPackage: last.package.name,
      endDate: coveredUntil,
      daysFromToday: coveredUntil ? Math.ceil((coveredUntil.getTime() - now.getTime()) / DAY_MS) : null,
      totalPaid: list.reduce((sum, s) => sum + s.payments.reduce((a, p) => a + p.totalPayment, 0), 0),
      totalVisits: visit?._count.id ?? 0,
      lastVisit: visit?._max.checkin ?? null,
    };
  });

  // Longest-standing members first; stopped members by most recent expiry (the ones worth following up).
  const order: Record<LoyaltyCategory, number> = { LOYAL: 0, RETURNED: 1, NEW: 2, FROZEN: 3, STOPPED: 4 };
  rows.sort(
    (a, b) =>
      order[a.category] - order[b.category] ||
      (a.category === "STOPPED"
        ? (b.endDate?.getTime() ?? 0) - (a.endDate?.getTime() ?? 0)
        : b.tenureDays - a.tenureDays),
  );
  return rows;
}
