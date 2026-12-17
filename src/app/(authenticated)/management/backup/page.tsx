"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Database, Download, Images, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProtectedRoute } from "@/app/_components/auth/protected-route";

export default function BackupPage() {
  const [isDumping, setIsDumping] = useState(false);

  const handleDatabaseBackup = async () => {
    setIsDumping(true);
    try {
      const res = await fetch("/api/backup/database");
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Backup gagal (HTTP ${res.status})`);
      }
      const filename =
        /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "fitinfinity-db.dump";
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(`Backup database tersimpan: ${filename}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setIsDumping(false);
    }
  };

  return (
    <ProtectedRoute requiredPermissions={["manage:backup"]}>
      <div className="container mx-auto space-y-6 py-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Backup</h1>
          <p className="text-muted-foreground">
            Unduh salinan database dan file gambar secara manual.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="h-5 w-5" />
                Database
              </CardTitle>
              <CardDescription>
                Seluruh data aplikasi (member, subscription, transaksi, dll) dalam satu file <code>.dump</code>.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={handleDatabaseBackup} disabled={isDumping} className="bg-infinity hover:bg-infinity/90">
                {isDumping ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                {isDumping ? "Membuat backup..." : "Download Backup Database"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Images className="h-5 w-5" />
                File Gambar
              </CardTitle>
              <CardDescription>
                Semua file yang di-upload (bukti pembayaran, foto profil, foto PT, class visit, exercise) dalam satu file{" "}
                <code>.tar.gz</code>.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild className="bg-infinity hover:bg-infinity/90">
                <a href="/api/backup/files" download>
                  <Download className="mr-2 h-4 w-4" />
                  Download Backup File
                </a>
              </Button>
            </CardContent>
          </Card>
        </div>

        <Card className="border-amber-500/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldAlert className="h-5 w-5 text-amber-500" />
              Penting
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>
              File backup berisi seluruh data member. Simpan di tempat yang aman dan terpisah dari server (misalnya
              harddisk eksternal atau cloud storage pribadi), dan jangan dibagikan.
            </p>
            <p>
              Restore database: <code>pg_restore --clean --if-exists --no-owner -d DATABASE_URL file.dump</code>
            </p>
            <p>
              Restore file: ekstrak <code>.tar.gz</code> ke dalam folder <code>public/</code> di server.
            </p>
          </CardContent>
        </Card>
      </div>
    </ProtectedRoute>
  );
}
