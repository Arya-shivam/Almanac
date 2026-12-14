import "server-only";

import { env } from "@/lib/env";

/**
 * Fires a native OS desktop notification (Windows Action Center / macOS Notification Center)
 * via Tauri's authenticated loopback control server when running inside Almanac Desktop.
 * Quietly no-ops in web mode.
 */
export async function sendDesktopNotification(title: string, body: string): Promise<boolean> {
  const port = env.DOSSIER_DESKTOP_CONTROL_PORT;
  const token = env.DOSSIER_DESKTOP_CONTROL_TOKEN;
  if (!env.DOSSIER_DESKTOP || !port || !token) return false;

  try {
    const params = new URLSearchParams({
      title: title.slice(0, 140),
      body: body.slice(0, 320),
    });
    const res = await fetch(`http://127.0.0.1:${port}/notify?${params.toString()}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
