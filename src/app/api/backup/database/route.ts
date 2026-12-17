import { type NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import { createReadStream } from "fs";
import { mkdtemp, rm, stat } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { Readable } from "stream";
import { env } from "@/env";
import { db } from "@/server/db";
import { authorizeBackup, backupTimestamp } from "@/server/utils/backup";
import { extractIpAddress, extractUserAgent, logApiMutationAsync } from "@/server/utils/mutationLogger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Connection settings go through the environment so the password never shows up in the process list. */
function pgEnvFromUrl(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  const pgEnv: Record<string, string> = {
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.replace(/^\//, "")),
  };
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode) pgEnv.PGSSLMODE = sslmode;
  return pgEnv;
}

function runPgDump(outputFile: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.env.PG_DUMP_PATH ?? "pg_dump",
      ["--format=custom", "--no-password", "--file", outputFile],
      { env: { ...process.env, ...pgEnvFromUrl(env.DATABASE_URL) }, stdio: ["ignore", "ignore", "pipe"] },
    );
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 4000) stderr += chunk.toString();
    });
    child.on("error", (err: NodeJS.ErrnoException) =>
      reject(
        err.code === "ENOENT"
          ? new Error("pg_dump tidak ditemukan di server. Install postgresql-client atau set PG_DUMP_PATH.")
          : err,
      ),
    );
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(stderr.trim() || `pg_dump gagal (exit code ${code})`)),
    );
  });
}

export async function GET(req: NextRequest) {
  const authz = await authorizeBackup();
  if (!authz.ok) return NextResponse.json({ error: authz.error }, { status: authz.status });

  const startTime = Date.now();
  const log = (success: boolean, errorMessage?: string) =>
    logApiMutationAsync({
      db,
      endpoint: "backup.database",
      method: "POST",
      userId: authz.userId,
      ipAddress: extractIpAddress(req.headers),
      userAgent: extractUserAgent(req.headers),
      success,
      errorMessage,
      duration: Date.now() - startTime,
    });

  const dir = await mkdtemp(path.join(tmpdir(), "fitinfinity-backup-"));
  const cleanup = () => void rm(dir, { recursive: true, force: true }).catch(() => undefined);

  try {
    // Dump to a temp file first so a failed dump is reported as an error instead of a truncated download.
    const file = path.join(dir, "database.dump");
    await runPgDump(file);
    const { size } = await stat(file);

    const stream = createReadStream(file);
    stream.on("close", cleanup);
    log(true);

    return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(size),
        "Content-Disposition": `attachment; filename="fitinfinity-db-${backupTimestamp()}.dump"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    cleanup();
    const message = error instanceof Error ? error.message : String(error);
    log(false, message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
