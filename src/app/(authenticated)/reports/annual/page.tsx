"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import * as XLSX from "xlsx-js-style";
import { CalendarRange, FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProtectedRoute } from "@/app/_components/auth/protected-route";
import { formatIDR } from "@/lib/format";
import { api } from "@/trpc/react";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const TYPE_LABELS: Record<string, string> = {
  GYM_MEMBERSHIP: "Gym Membership",
  PERSONAL_TRAINER: "Personal Trainer",
  GROUP_TRAINING: "Group Training",
  CLASS_SESSION: "Class Session",
};
const typeLabel = (type: string) => TYPE_LABELS[type] ?? type;
const num = (v: number) => v.toLocaleString("id-ID");

function StatCard({
  label, value, hint, change, valueClassName,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  change?: { text: string; good: boolean } | null;
  valueClassName?: string;
}) {
  return (
    <Card className="p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={`text-2xl font-bold ${valueClassName ?? ""}`}>{value}</div>
      {change && (
        <div className={`text-xs font-medium ${change.good ? "text-green-600" : "text-red-500"}`}>{change.text}</div>
      )}
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </Card>
  );
}

export default function AnnualReportPage() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const { data, isLoading } = api.reports.annual.useQuery({ year });

  const current = data?.yearly.find((y) => y.year === year);
  const previous = data?.yearly.find((y) => y.year === year - 1);
  const isRunningYear = data?.currentYear === year;

  /** Year-on-year change; `higherIsBetter` decides the colour. */
  const change = (now: number | undefined, before: number | undefined, higherIsBetter = true) => {
    if (now === undefined || before === undefined || before === 0) return null;
    const pct = Math.round(((now - before) / before) * 1000) / 10;
    return {
      text: `${pct > 0 ? "+" : ""}${pct.toLocaleString("id-ID")}% vs ${year - 1}`,
      good: higherIsBetter ? pct >= 0 : pct <= 0,
    };
  };

  const chartData = (data?.monthly ?? []).map((m) => ({ ...m, label: MONTHS[m.month] }));

  const handleExport = () => {
    if (!data) return;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.yearly.map((y) => ({
          Tahun: y.year,
          "Member Aktif Selama Tahun": y.activeDuringYear,
          "Member Aktif Akhir Tahun": y.activeAtYearEnd,
          "Member Baru": y.newMembers,
          Renewal: y.renewals,
          "Member yang Renewal": y.renewedMembers,
          Rejoin: y.rejoins,
          "Paket Bonus": y.bonusSubscriptions,
          "Member Masa Aktif Habis": y.expiringMembers,
          "Member Berhenti": y.churned,
          "Retention Rate (%)": y.retentionRate,
          "Churn Rate (%)": y.churnRate,
          Revenue: y.revenue,
          Transaksi: y.transactions,
          Kunjungan: y.visits,
          "Member yang Berkunjung": y.uniqueVisitors,
        })),
      ),
      "Per Tahun",
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.monthly.map((m) => ({
          Bulan: `${MONTHS[m.month]} ${year}`,
          "Member Baru": m.newMembers,
          Renewal: m.renewals,
          Rejoin: m.rejoins,
          "Member Berhenti": m.churned,
          Revenue: m.revenue,
          Kunjungan: m.visits,
        })),
      ),
      `Bulanan ${year}`,
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.revenueByType.map((t) => ({ "Tipe Paket": typeLabel(t.type), Transaksi: t.transactions, Revenue: t.revenue })),
        { header: ["Tipe Paket", "Transaksi", "Revenue"] },
      ),
      "Revenue per Tipe",
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        data.topPackages.map((p, i) => ({ No: i + 1, Paket: p.name, Tipe: typeLabel(p.type), Terjual: p.sold, Revenue: p.revenue })),
        { header: ["No", "Paket", "Tipe", "Terjual", "Revenue"] },
      ),
      "Paket Terlaris",
    );
    XLSX.writeFile(wb, `laporan-tahunan-${year}.xlsx`);
  };

  return (
    <ProtectedRoute requiredPermissions={["report:active-membership"]}>
      <div className="flex flex-col gap-6 p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold">
              <CalendarRange className="h-6 w-6" />
              Laporan Tahunan
            </h1>
            <p className="text-sm text-muted-foreground">
              Ringkasan member, renewal, member berhenti, revenue, dan kunjungan per tahun.
              {isRunningYear && " Tahun berjalan dihitung sampai hari ini."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
              <SelectTrigger className="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(data?.years ?? [year]).map((y) => (
                  <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button onClick={handleExport} disabled={!data} variant="outline" size="sm">
              <FileSpreadsheet className="mr-2 h-4 w-4" />
              Export Excel
            </Button>
          </div>
        </div>

        {isLoading || !data ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {Array.from({ length: 9 }).map((_, i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <StatCard
                label={`Member Aktif Selama ${year}`}
                value={num(current?.activeDuringYear ?? 0)}
                change={change(current?.activeDuringYear, previous?.activeDuringYear)}
                hint="Member yang punya membership gym berjalan di tahun ini"
              />
              <StatCard
                label={isRunningYear ? "Member Aktif Saat Ini" : `Member Aktif per 31 Des ${year}`}
                value={num(current?.activeAtYearEnd ?? 0)}
                change={change(current?.activeAtYearEnd, previous?.activeAtYearEnd)}
                hint={isRunningYear ? "Termasuk yang sedang freeze" : undefined}
              />
              <StatCard
                label="Member Baru"
                value={num(current?.newMembers ?? 0)}
                change={change(current?.newMembers, previous?.newMembers)}
                hint="Pembelian membership gym pertama"
              />
              <StatCard
                label="Renewal"
                value={num(current?.renewals ?? 0)}
                valueClassName="text-green-600"
                change={change(current?.renewals, previous?.renewals)}
                hint={`${num(current?.renewedMembers ?? 0)} member memperpanjang (maks. 30 hari setelah expired)`}
              />
              <StatCard
                label="Rejoin"
                value={num(current?.rejoins ?? 0)}
                change={change(current?.rejoins, previous?.rejoins)}
                hint="Kembali setelah lebih dari 30 hari expired"
              />
              <StatCard
                label="Member Berhenti"
                value={num(current?.churned ?? 0)}
                valueClassName="text-red-500"
                change={change(current?.churned, previous?.churned, false)}
                hint={
                  <>
                    {isRunningYear && `${num(data.churnedRecently)} di antaranya baru expired ≤ 30 hari. `}
                    <Link href="/reports/churned-members" className="underline">Lihat daftar</Link>
                  </>
                }
              />
              <StatCard
                label="Retention Rate"
                value={`${(current?.retentionRate ?? 0).toLocaleString("id-ID")}%`}
                change={change(current?.retentionRate, previous?.retentionRate)}
                hint={`${num((current?.expiringMembers ?? 0) - (current?.churned ?? 0))} dari ${num(current?.expiringMembers ?? 0)} member yang masa aktifnya habis tetap lanjut`}
              />
              <StatCard
                label="Revenue Paket"
                value={formatIDR(current?.revenue ?? 0)}
                change={change(current?.revenue, previous?.revenue)}
                hint={`${num(current?.transactions ?? 0)} transaksi, semua tipe paket`}
              />
              <StatCard
                label="Kunjungan (Check-in)"
                value={num(current?.visits ?? 0)}
                change={change(current?.visits, previous?.visits)}
                hint={`${num(current?.uniqueVisitors ?? 0)} member pernah check-in`}
              />
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Perbandingan per Tahun</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tahun</TableHead>
                      <TableHead className="text-right">Aktif Selama Tahun</TableHead>
                      <TableHead className="text-right">Aktif Akhir Tahun</TableHead>
                      <TableHead className="text-right">Member Baru</TableHead>
                      <TableHead className="text-right">Renewal</TableHead>
                      <TableHead className="text-right">Rejoin</TableHead>
                      <TableHead className="text-right">Berhenti</TableHead>
                      <TableHead className="text-right">Retention</TableHead>
                      <TableHead className="text-right">Revenue</TableHead>
                      <TableHead className="text-right">Kunjungan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.yearly.map((y) => (
                      <TableRow key={y.year} className={y.year === year ? "bg-muted/50 font-medium" : undefined}>
                        <TableCell>{y.year}{y.year === data.currentYear && " (berjalan)"}</TableCell>
                        <TableCell className="text-right">{num(y.activeDuringYear)}</TableCell>
                        <TableCell className="text-right">{num(y.activeAtYearEnd)}</TableCell>
                        <TableCell className="text-right">{num(y.newMembers)}</TableCell>
                        <TableCell className="text-right">{num(y.renewals)}</TableCell>
                        <TableCell className="text-right">{num(y.rejoins)}</TableCell>
                        <TableCell className="text-right">{num(y.churned)}</TableCell>
                        <TableCell className="text-right">{y.retentionRate.toLocaleString("id-ID")}%</TableCell>
                        <TableCell className="text-right">{formatIDR(y.revenue)}</TableCell>
                        <TableCell className="text-right">{num(y.visits)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Pergerakan Member per Bulan ({year})</CardTitle>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={280}>
                    <ComposedChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="newMembers" name="Member Baru" stackId="in" fill="#4f46e5" />
                      <Bar dataKey="renewals" name="Renewal" stackId="in" fill="#16a34a" />
                      <Bar dataKey="rejoins" name="Rejoin" stackId="in" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Line type="monotone" dataKey="churned" name="Berhenti" stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Revenue & Kunjungan per Bulan ({year})</CardTitle>
                </CardHeader>
                <CardContent>
                  <ResponsiveContainer width="100%" height={280}>
                    <ComposedChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                      <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="left" tickFormatter={(v: number) => `${(v / 1_000_000).toFixed(0)}jt`} tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="right" orientation="right" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(v: number, name: string) => [name === "Revenue" ? formatIDR(v) : num(v), name]}
                      />
                      <Legend />
                      <Bar yAxisId="left" dataKey="revenue" name="Revenue" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="visits" name="Kunjungan" stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Revenue per Tipe Paket ({year})</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tipe Paket</TableHead>
                        <TableHead className="text-right">Transaksi</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                        <TableHead className="text-right">Porsi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.revenueByType.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">Belum ada transaksi.</TableCell>
                        </TableRow>
                      ) : (
                        data.revenueByType.map((t) => (
                          <TableRow key={t.type}>
                            <TableCell>{typeLabel(t.type)}</TableCell>
                            <TableCell className="text-right">{num(t.transactions)}</TableCell>
                            <TableCell className="text-right">{formatIDR(t.revenue)}</TableCell>
                            <TableCell className="text-right">
                              {current?.revenue ? `${(Math.round((t.revenue / current.revenue) * 1000) / 10).toLocaleString("id-ID")}%` : "-"}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">10 Paket dengan Revenue Terbesar ({year})</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Paket</TableHead>
                        <TableHead className="text-right">Terjual</TableHead>
                        <TableHead className="text-right">Revenue</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.topPackages.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">Belum ada transaksi.</TableCell>
                        </TableRow>
                      ) : (
                        data.topPackages.map((p) => (
                          <TableRow key={`${p.type}-${p.name}`}>
                            <TableCell>
                              <div className="font-medium">{p.name}</div>
                              <div className="text-xs text-muted-foreground">{typeLabel(p.type)}</div>
                            </TableCell>
                            <TableCell className="text-right">{num(p.sold)}</TableCell>
                            <TableCell className="text-right">{formatIDR(p.revenue)}</TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Cara Hitung</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm text-muted-foreground">
                <p>Angka member dihitung dari paket Gym Membership saja. Paket yang tidak pernah dibayar tidak dihitung.</p>
                <p>Member baru, renewal, dan rejoin dihitung pada tahun pembayarannya, dan hanya yang berbayar (paket bonus tidak dihitung).</p>
                <p>Member aktif dihitung dari tanggal mulai dan berakhir paket, bukan dari status aktif di sistem.</p>
                <p>Member berhenti: paket gym terakhirnya berakhir di tahun itu dan sampai hari ini belum punya paket gym lagi.</p>
                <p>Retention rate: persentase member yang masa aktifnya habis di tahun itu dan tetap lanjut. Revenue dan kunjungan mencakup semua tipe paket, tidak termasuk POS.</p>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </ProtectedRoute>
  );
}
