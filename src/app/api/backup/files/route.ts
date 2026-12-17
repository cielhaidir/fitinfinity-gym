import { type NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import { stat } from "fs/promises";
import path from "path";
import { db } from "@/server/db";
import { authorizeBackup, BACKUP_FILE_DIRS, backupTimestamp } from "@/server/utils/backup";
import { extractIpAddress, extractUserAgent, logApiMutationAsync } from "@/server/utils/mutationLogger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Existing upload folders, with case-insensitive duplicates (assets/PT vs assets/pt on Windows) removed. */
async function existingDirs(publicRoot: string) {
  const seen = new Set<string>();
  const dirs: string[] = [];
  for (const dir of BACKUP_FILE_DIRS) {
    const info = await stat(path.join(publicRoot, dir)).catch(() => null);
    if (!info?.isDirectory()) continue;
    const key = `${info.dev}:${info.ino}`;
    if (seen.has(key)) continue;
    seen.add(key);
    dirs.push(dir);
  }
  return dirs;
}

export async function GET(req: NextRequest) {
  const authz = await authorizeBackup();
  if (!authz.ok) return NextResponse.json({ error: authz.error }, { status: authz.status });

  const startTime = Date.now();
  const log = (success: boolean, errorMessage?: string) =>
    logApiMutationAsync({
      db,
      endpoint: "backup.files",
      method: "POST",
      userId: authz.userId,
      ipAddress: extractIpAddress(req.headers),
      userAgent: extractUserAgent(req.headers),
      success,
      errorMessage,
      duration: Date.now() - startTime,
    });

  const publicRoot = path.join(process.cwd(), "public");
  const dirs = await existingDirs(publicRoot);
  if (dirs.length === 0) {
    return NextResponse.json({ error: "Tidak ada folder upload yang bisa di-backup." }, { status: 404 });
  }

  const child = spawn("tar", ["-czf", "-", ...dirs], { cwd: publicRoot, stdio: ["ignore", "pipe", "pipe"] });
  try {
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(false, message);
    return NextResponse.json({ error: `Gagal menjalankan tar: ${message}` }, { status: 500 });
  }

  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    if (stderr.length < 4000) stderr += chunk.toString();
  });

  // The archive is streamed as tar produces it, so it is never held in memory or on disk.
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      child.stdout.on("data", (chunk: Buffer) => {
        controller.enqueue(new Uint8Array(chunk));
        if ((controller.desiredSize ?? 1) <= 0) child.stdout.pause();
      });
      child.on("close", (code) => {
        // GNU tar exits 1 when a file changed while being read (e.g. an upload during the backup); the archive is still usable.
        const onlyWarnings = code === 1 && /file changed as we read it|file removed before we read it/i.test(stderr);
        if (code === 0 || onlyWarnings) {
          log(true);
          controller.close();
        } else {
          const message = stderr.trim() || `tar gagal (exit code ${code})`;
          log(false, message);
          controller.error(new Error(message));
        }
      });
    },
    pull() {
      child.stdout.resume();
    },
    cancel() {
      child.kill();
    },
  });

  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="fitinfinity-files-${backupTimestamp()}.tar.gz"`,
      "Cache-Control": "no-store",
    },
  });
}
