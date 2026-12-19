"use client";

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { id as localeId } from "date-fns/locale";
import * as XLSX from "xlsx-js-style";
import { ChevronLeft, ChevronRight, FileSpreadsheet, Heart, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProtectedRoute } from "@/app/_components/auth/protected-route";
import { formatIDR } from "@/lib/format";
import { api } from "@/trpc/react";

type Category = "LOYAL" | "RETURNED" | "NEW" | "FROZEN" | "STOPPED";

const CATEGORIES: { key: Category; label: string; hint: string; color: string; badge: string }[] = [
  { key: "LOYAL", label: "Loyal", hint: "Aktif, tidak pernah putus > 30 hari, sudah perpanjang", color: "text-green-600", badge: "border-green-500/40 text-green-600" },
  { key: "RETURNED", label: "Kembali", hint: "Aktif, tapi pernah putus > 30 hari", color: "text-amber-500", badge: "border-amber-500/40 text-amber-500" },
  { key: "NEW", label: "Baru", hint: "Aktif di paket pertama, belum pernah perpanjang", color: "text-blue-500", badge: "border-blue-500/40 text-blue-500" },
  { key: "FROZEN", label: "Freeze", hint: "Paket tidak berjalan, hanya ditahan freeze", color: "text-cyan-500", badge: "border-cyan-500/40 text-cyan-500" },
  { key: "STOPPED", label: "Berhenti", hint: "Tidak punya paket gym lagi", color: "text-red-500", badge: "border-red-500/40 text-red-500" },
];
const categoryInfo = (key: string) => CATEGORIES.find((c) => c.key === key)!;
const PAGE_SIZE = 25;

const fmtDate = (d: Date | null | undefined) => (d ? format(new Date(d), "dd MMM yy", { locale: localeId }) : "-");
const tenureLabel = (days: number) => {
  const months = Math.floor(days / 30);
  if (months < 1) return `${days} hari`;
  return months >= 12 ? `${Math.floor(months / 12)} thn ${months % 12} bln` : `${months} bln`;
};

export default function LoyalMembersReportPage() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<Category | "ALL">("LOYAL");
  const [page, setPage] = useState(1);

  const { data, isLoading } = api.reports.loyalMembers.useQuery();

  const counts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const m of data ?? []) result[m.category] = (result[m.category] ?? 0) + 1;
    return result;
  }, [data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter(
      (m) =>
        (category === "ALL" || m.category === category) &&
        (!q ||
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q) ||
          m.phone.toLowerCase().includes(q) ||
          m.lastPackage.toLowerCase().includes(q)),
    );
  }, [data, search, category]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const selectCategory = (key: Category | "ALL") => {
    setCategory(key);
    setPage(1);
  };

  const endLabel = (m: NonNullable<typeof data>[number]) => {
    if (m.daysFromToday === null) return "-";
    if (m.daysFromToday >= 0) return `${m.daysFromToday} hari lagi`;
    return m.category === "FROZEN" ? "Sedang freeze" : `${-m.daysFromToday} hari lalu`;
  };

  const handleExport = () => {
    if (!filtered.length) return;
    const ws = XLSX.utils.json_to_sheet(
      filtered.map((m, i) => ({
        No: i + 1,
        Nama: m.name,
        Email: m.email,
        Phone: m.phone,
        Kategori: categoryInfo(m.category).label,
        "Sedang Freeze": m.isFrozen ? "Ya" : "Tidak",
        "Bergabung Sejak": format(new Date(m.joinDate), "dd/MM/yyyy"),
        "Lama Bergabung (hari)": m.tenureDays,
        "Jumlah Paket": m.subscriptionCount,
        "Jumlah Perpanjang": m.renewalCount,
        "Jumlah Rejoin": m.rejoinCount,
        "Jeda Terlama (hari)": m.longestGapDays,
        "Paket Terakhir": m.lastPackage,
        "Berakhir": m.endDate ? format(new Date(m.endDate), "dd/MM/yyyy") : "-",
        "Total Bayar Membership": m.totalPaid,
        "Total Kunjungan": m.totalVisits,
        "Kunjungan Terakhir": m.lastVisit ? format(new Date(m.lastVisit), "dd/MM/yyyy") : "-",
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Member Loyal");
    XLSX.writeFile(wb, `member-loyal-${category.toLowerCase()}-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
  };

  return (
    <ProtectedRoute requiredPermissions={["report:active-membership"]}>
      <div className="flex flex-col gap-6 p-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold">
              <Heart className="h-6 w-6 text-green-600" />
              Report Member Loyal
            </h1>
            <p className="text-sm text-muted-foreground">
              Semua member yang pernah punya membership gym, dikelompokkan menurut loyalitasnya.
            </p>
          </div>
          <Button onClick={handleExport} disabled={!filtered.length} variant="outline" size="sm">
            <FileSpreadsheet className="mr-2 h-4 w-4" />
            Export Excel
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          <Card
            className={`cursor-pointer p-4 transition-colors ${category === "ALL" ? "border-primary" : ""}`}
            onClick={() => selectCategory("ALL")}
          >
            <div className="text-sm text-muted-foreground">Semua</div>
            <div className="text-2xl font-bold">{isLoading ? "..." : (data?.length ?? 0)}</div>
            <div className="text-xs text-muted-foreground">Pernah jadi member gym</div>
          </Card>
          {CATEGORIES.map((c) => (
            <Card
              key={c.key}
              className={`cursor-pointer p-4 transition-colors ${category === c.key ? "border-primary" : ""}`}
              onClick={() => selectCategory(c.key)}
            >
              <div className="text-sm text-muted-foreground">{c.label}</div>
              <div className={`text-2xl font-bold ${c.color}`}>{isLoading ? "..." : (counts[c.key] ?? 0)}</div>
              <div className="text-xs text-muted-foreground">{c.hint}</div>
            </Card>
          ))}
        </div>

        <Card className="p-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Cari nama, email, phone, atau paket..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>
        </Card>

        <Card>
          <CardContent className="p-0">
            {isLoading ? (
              <div className="space-y-3 p-6">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">Tidak ada member yang cocok.</div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">No</TableHead>
                      <TableHead>Nama</TableHead>
                      <TableHead>Kategori</TableHead>
                      <TableHead>Bergabung</TableHead>
                      <TableHead className="text-center">Perpanjang</TableHead>
                      <TableHead>Paket Terakhir</TableHead>
                      <TableHead>Berakhir</TableHead>
                      <TableHead className="text-right">Kunjungan</TableHead>
                      <TableHead className="text-right">Total Bayar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((m, i) => (
                      <TableRow key={m.memberId}>
                        <TableCell className="text-muted-foreground">{(currentPage - 1) * PAGE_SIZE + i + 1}</TableCell>
                        <TableCell>
                          <div className="font-medium">{m.name}</div>
                          <div className="text-xs text-muted-foreground">{m.phone}</div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="outline" className={categoryInfo(m.category).badge}>
                              {categoryInfo(m.category).label}
                            </Badge>
                            {m.isFrozen && m.category !== "FROZEN" && (
                              <Badge variant="outline" className={categoryInfo("FROZEN").badge}>
                                Freeze
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          <div>{fmtDate(m.joinDate)}</div>
                          <div className="text-xs text-muted-foreground">{tenureLabel(m.tenureDays)}</div>
                        </TableCell>
                        <TableCell className="text-center text-sm">
                          <div>{m.renewalCount}x</div>
                          {m.rejoinCount > 0 && (
                            <div className="text-xs text-muted-foreground">
                              {m.rejoinCount}x rejoin, jeda {m.longestGapDays} hari
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{m.lastPackage}</TableCell>
                        <TableCell className="text-sm">
                          <div>{fmtDate(m.endDate)}</div>
                          <div className="text-xs text-muted-foreground">{endLabel(m)}</div>
                        </TableCell>
                        <TableCell className="text-right text-sm">
                          <div>{m.totalVisits.toLocaleString("id-ID")}</div>
                          <div className="text-xs text-muted-foreground">{m.lastVisit ? `Terakhir ${fmtDate(m.lastVisit)}` : "Belum pernah"}</div>
                        </TableCell>
                        <TableCell className="text-right text-sm">{formatIDR(m.totalPaid)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {!isLoading && filtered.length > 0 && (
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {(currentPage - 1) * PAGE_SIZE + 1}-{Math.min(currentPage * PAGE_SIZE, filtered.length)} dari {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span>
                Halaman {currentPage} / {pageCount}
              </span>
              <Button variant="outline" size="sm" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cara Hitung</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm text-muted-foreground">
            <p>Dihitung dari paket Gym Membership saja. Paket yang tidak pernah dibayar tidak dihitung.</p>
            <p>Jeda sampai 30 hari antara dua paket masih dianggap perpanjangan; lebih dari 30 hari dianggap putus lalu rejoin.</p>
            <p>Paket yang sudah dibeli tetapi baru mulai nanti ikut dihitung sebagai perpanjangan.</p>
            <p>Total bayar hanya pembayaran membership gym. Kunjungan adalah jumlah check-in sejak data tersedia.</p>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
