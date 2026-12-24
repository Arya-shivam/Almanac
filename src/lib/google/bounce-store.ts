import "server-only";

import { prisma } from "@/lib/prisma";

const BOUNCED_SETTING_KEY = "outreach.bounced_emails.v1";
const MAX_BOUNCED = 500;

/** Loads the lowercase set of emails that bounced so outreach skips them automatically. */
export async function loadBouncedEmails(): Promise<Set<string>> {
  const row = await prisma.setting
    .findUnique({ where: { key: BOUNCED_SETTING_KEY }, select: { value: true } })
    .catch(() => null);
  if (!row?.value) return new Set();
  try {
    const parsed = JSON.parse(row.value);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === "string" && v.includes("@")));
  } catch {
    return new Set();
  }
}

/** Records a bounced recipient address (case-insensitive, bounded to 500 newest). */
export async function recordBouncedEmail(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return;
  const current = await loadBouncedEmails();
  current.add(normalized);
  const list = [...current].slice(-MAX_BOUNCED);
  await prisma.setting.upsert({
    where: { key: BOUNCED_SETTING_KEY },
    create: { key: BOUNCED_SETTING_KEY, value: JSON.stringify(list) },
    update: { value: JSON.stringify(list) },
  });
}
