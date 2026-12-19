import type { PrismaClient } from "@prisma/client";

const GMT8_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const REJOIN_THRESHOLD_DAYS = 30;

const witaYear = (d: Date) => new Date(d.getTime() + GMT8_MS).getUTCFullYear();
const witaMonth = (d: Date) => new Date(d.getTime() + GMT8_MS).getUTCMonth();
/** 1 Jan 00:00 WITA of the given year, as a UTC instant. */
const yearStart = (year: number) => new Date(Date.UTC(year, 0, 1) - GMT8_MS);
const rate = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

type SubKind = "new" | "renewal" | "rejoin";

/**
 * Annual evaluation report. Member figures are based on GYM_MEMBERSHIP subscriptions only.
 *
 * - new / renewal / rejoin: classified by the member's subscription sequence (first ever = new,
 *   gap <= 30 days after the previous one ended = renewal, longer gap = rejoin) and counted in
 *   the year the subscription was PAID, so renewals paid in advance belong to the year of purchase.
 * - active: has a subscription whose period overlaps the year (dates, not the isActive flag).
 * - churned: the member's last subscription ended in that year and they have nothing running,
 *   frozen or queued today.
 */
export async function buildAnnualReport(db: PrismaClient, year: number) {
  const now = new Date();
  const currentYear = witaYear(now);

  const [gymSubsRaw, payments, visitsByMonth, visitorsByYear] = await Promise.all([
    db.subscription.findMany({
      where: { deletedAt: null, package: { type: "GYM_MEMBERSHIP" } },
      select: {
        memberId: true,
        startDate: true,
        endDate: true,
        isActive: true,
        isFrozen: true,
        isComplimentary: true,
        payments: {
          where: { status: "SUCCESS", deletedAt: null, paidAt: { not: null } },
          orderBy: { paidAt: "asc" },
          take: 1,
          select: { paidAt: true },
        },
      },
    }),
    db.payment.findMany({
      where: {
        status: "SUCCESS",
        deletedAt: null,
        paidAt: { not: null },
        subscription: { deletedAt: null, isComplimentary: false },
      },
      select: {
        totalPayment: true,
        paidAt: true,
        subscription: { select: { package: { select: { id: true, name: true, type: true } } } },
      },
    }),
    db.$queryRaw<{ ym: string; visits: number }[]>`
      SELECT to_char(checkin + interval '8 hours', 'YYYY-MM') AS ym, count(*)::int AS visits
      FROM "AttendanceMember" GROUP BY 1`,
    db.$queryRaw<{ y: number; visitors: number }[]>`
      SELECT extract(year from checkin + interval '8 hours')::int AS y, count(DISTINCT "memberId")::int AS visitors
      FROM "AttendanceMember" GROUP BY 1`,
  ]);

  // Subscriptions that were never paid (pending / failed checkout) are not real memberships.
  const gymSubs = gymSubsRaw.filter((s) => s.payments.length > 0 || s.isActive || s.isFrozen);

  const byMember = new Map<string, typeof gymSubs>();
  for (const s of gymSubs) {
    const list = byMember.get(s.memberId) ?? [];
    list.push(s);
    byMember.set(s.memberId, list);
  }

  const purchases: { memberId: string; kind: SubKind; bonus: boolean; date: Date }[] = [];
  const churns: { memberId: string; date: Date }[] = [];
  const expiringByYear = new Map<number, Set<string>>();

  for (const [memberId, subs] of byMember) {
    subs.sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
    let stillMember = false;
    let lastEnd: Date | null = null;

    subs.forEach((sub, idx) => {
      let kind: SubKind = "new";
      if (idx > 0) {
        const prevEnd = subs[idx - 1]!.endDate;
        const gapDays = prevEnd ? Math.floor((sub.startDate.getTime() - prevEnd.getTime()) / DAY_MS) : 0;
        kind = gapDays > REJOIN_THRESHOLD_DAYS ? "rejoin" : "renewal";
      }
      purchases.push({ memberId, kind, bonus: sub.isComplimentary, date: sub.payments[0]?.paidAt ?? sub.startDate });

      if (sub.isFrozen || !sub.endDate || sub.endDate > now) {
        stillMember = true;
      } else {
        const y = witaYear(sub.endDate);
        if (!expiringByYear.has(y)) expiringByYear.set(y, new Set());
        expiringByYear.get(y)!.add(memberId);
      }
      if (sub.endDate && (!lastEnd || sub.endDate > lastEnd)) lastEnd = sub.endDate;
    });

    if (!stillMember && lastEnd) churns.push({ memberId, date: lastEnd });
  }

  const firstYear = Math.min(
    currentYear,
    ...purchases.map((p) => witaYear(p.date)),
    ...payments.map((p) => witaYear(p.paidAt!)),
  );
  const years = Array.from({ length: currentYear - firstYear + 1 }, (_, i) => firstYear + i);

  const yearly = years.map((y) => {
    const start = yearStart(y);
    const end = yearStart(y + 1);
    // Past years are measured at 31 Dec; the running year is measured as of today.
    const ref = y === currentYear ? now : new Date(end.getTime() - 1);

    const activeDuring = new Set<string>();
    const activeAtEnd = new Set<string>();
    for (const s of gymSubs) {
      if (s.startDate > ref) continue;
      if (!s.endDate || s.endDate >= start) activeDuring.add(s.memberId);
      if (!s.endDate || s.endDate > ref || (y === currentYear && s.isFrozen)) activeAtEnd.add(s.memberId);
    }

    const inYear = purchases.filter((p) => witaYear(p.date) === y);
    const paid = inYear.filter((p) => !p.bonus);
    const count = (kind: SubKind) => paid.filter((p) => p.kind === kind).length;
    const churned = churns.filter((c) => witaYear(c.date) === y).length;
    const expiring = expiringByYear.get(y)?.size ?? 0;
    const yearPayments = payments.filter((p) => witaYear(p.paidAt!) === y);

    return {
      year: y,
      activeDuringYear: activeDuring.size,
      activeAtYearEnd: activeAtEnd.size,
      newMembers: count("new"),
      renewals: count("renewal"),
      renewedMembers: new Set(paid.filter((p) => p.kind === "renewal").map((p) => p.memberId)).size,
      rejoins: count("rejoin"),
      bonusSubscriptions: inYear.length - paid.length,
      expiringMembers: expiring,
      churned,
      retentionRate: rate(expiring - churned, expiring),
      churnRate: rate(churned, expiring),
      revenue: yearPayments.reduce((sum, p) => sum + p.totalPayment, 0),
      transactions: yearPayments.length,
      visits: visitsByMonth.filter((v) => v.ym.startsWith(`${y}-`)).reduce((sum, v) => sum + v.visits, 0),
      uniqueVisitors: visitorsByYear.find((v) => v.y === y)?.visitors ?? 0,
    };
  });

  const yearPurchases = purchases.filter((p) => !p.bonus && witaYear(p.date) === year);
  const yearChurns = churns.filter((c) => witaYear(c.date) === year);
  const yearPayments = payments.filter((p) => witaYear(p.paidAt!) === year);

  const monthly = Array.from({ length: 12 }, (_, m) => {
    const inMonth = yearPurchases.filter((p) => witaMonth(p.date) === m);
    return {
      month: m,
      newMembers: inMonth.filter((p) => p.kind === "new").length,
      renewals: inMonth.filter((p) => p.kind === "renewal").length,
      rejoins: inMonth.filter((p) => p.kind === "rejoin").length,
      churned: yearChurns.filter((c) => witaMonth(c.date) === m).length,
      revenue: yearPayments.filter((p) => witaMonth(p.paidAt!) === m).reduce((sum, p) => sum + p.totalPayment, 0),
      visits: visitsByMonth.find((v) => v.ym === `${year}-${String(m + 1).padStart(2, "0")}`)?.visits ?? 0,
    };
  });

  const typeTotals = new Map<string, { type: string; revenue: number; transactions: number }>();
  const packageTotals = new Map<string, { name: string; type: string; sold: number; revenue: number }>();
  for (const p of yearPayments) {
    const pkg = p.subscription.package;
    const t = typeTotals.get(pkg.type) ?? { type: pkg.type, revenue: 0, transactions: 0 };
    t.revenue += p.totalPayment;
    t.transactions += 1;
    typeTotals.set(pkg.type, t);
    const k = packageTotals.get(pkg.id) ?? { name: pkg.name, type: pkg.type, sold: 0, revenue: 0 };
    k.sold += 1;
    k.revenue += p.totalPayment;
    packageTotals.set(pkg.id, k);
  }

  return {
    year,
    currentYear,
    years,
    yearly,
    monthly,
    churnedRecently: yearChurns.filter((c) => now.getTime() - c.date.getTime() <= REJOIN_THRESHOLD_DAYS * DAY_MS).length,
    revenueByType: Array.from(typeTotals.values()).sort((a, b) => b.revenue - a.revenue),
    topPackages: Array.from(packageTotals.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
  };
}
