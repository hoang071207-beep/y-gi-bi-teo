import type { BackupMeta } from '../types/study';

export const BACKUP_REMINDER_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getDaysSince(
  isoDate: string | undefined,
  now: Date = new Date()
): number | null {
  if (!isoDate) return null;
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((now.getTime() - ts) / MS_PER_DAY));
}

export function shouldShowBackupReminder(
  meta: BackupMeta,
  now: Date = new Date()
): boolean {
  const thresholdMs = BACKUP_REMINDER_DAYS * MS_PER_DAY;

  if (meta.dismissedAt) {
    const dismissedTs = new Date(meta.dismissedAt).getTime();
    if (!Number.isNaN(dismissedTs) && now.getTime() - dismissedTs < thresholdMs) {
      return false;
    }
  }

  const referenceIso = meta.lastBackupAt || meta.trackingStartedAt;
  if (!referenceIso) return false;
  const refTs = new Date(referenceIso).getTime();
  if (Number.isNaN(refTs)) return false;

  return now.getTime() - refTs >= thresholdMs;
}
