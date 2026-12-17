import { format } from "date-fns";
import { auth } from "@/server/auth";
import { db } from "@/server/db";

export const BACKUP_PERMISSION = "manage:backup";

/** Folders under public/ that hold files uploaded at runtime (mirrors the docker volumes). */
export const BACKUP_FILE_DIRS = [
  "uploads",
  "assets/transaction",
  "assets/management/transaction",
  "assets/profile",
  "assets/PT",
  "assets/pt",
  "assets/class-visit",
  "assets/exercise",
];

type BackupAuth =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 403; error: string };

/**
 * A backup contains every member's data, so this never honours ALLOW_RBAC=false:
 * the caller must be logged in and hold the backup permission.
 */
export async function authorizeBackup(): Promise<BackupAuth> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, status: 401, error: "Silakan login terlebih dahulu." };

  const user = await db.user.findUnique({
    where: { id: userId },
    include: { roles: { include: { permissions: { include: { permission: true } } } } },
  });
  const allowed = user?.roles.some((role) =>
    role.permissions.some((p) => p.permission.name === BACKUP_PERMISSION),
  );
  if (!allowed) {
    return { ok: false, status: 403, error: `Anda tidak memiliki permission "${BACKUP_PERMISSION}".` };
  }
  return { ok: true, userId };
}

export function backupTimestamp() {
  return format(new Date(), "yyyyMMdd-HHmmss");
}
