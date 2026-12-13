// Ported from Lxvi101/t3-grid (MIT, Copyright (c) 2026 Levi B). See ./LICENSE.
import type { FleetProjection } from "./graph";

export function previewURL(input: string, origin = globalThis.location?.origin): string | null {
  const value = input.trim();
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `http://${value}`);
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.origin === origin
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function activity(projection: FleetProjection | undefined): string {
  const lines: string[] = [];
  for (const { item } of (projection?.visibleTurnItems ?? []).slice(-100)) {
    if (!item) continue;
    if (item.type === "command_execution")
      lines.push(
        `$ ${item.input ?? ""}\n${item.output?.slice(-5000) ?? (item.outputOmitted ? "[output omitted]" : "")}`,
      );
    if (item.type === "file_change")
      lines.push(
        `∆ ${item.fileName || "Files changed"}${
          item.additions != null ? `  +${item.additions} −${item.deletions ?? 0}` : ""
        }`,
      );
    if (item.type === "assistant_message" && item.text) lines.push(item.text);
  }
  return lines.join("\n\n").slice(-24000) || "Waiting for session output…";
}

export interface ContextUsage {
  readonly usedTokens?: number;
  readonly maxTokens?: number;
}

export function contextBadge(usage: ContextUsage | undefined) {
  const used = usage?.usedTokens;
  const max = usage?.maxTokens;
  if (used === undefined || !Number.isFinite(used) || !max || !(max > 0)) return null;
  return {
    label: `Context ${Math.round((100 * used) / max)}%`,
    title: `Context window · ${used.toLocaleString()} of ${max.toLocaleString()} tokens`,
  };
}

export const SCREENSHOT_LIMIT = 25 * 1024 * 1024;
export const screenshotError = "Choose a PNG, JPEG or WebP under 25 MB.";
export const acceptScreenshot = (file: { type: string; size: number }) =>
  /^image\/(png|jpeg|webp)$/.test(file.type) && file.size <= SCREENSHOT_LIMIT;

export async function toWebp(file: File): Promise<string> {
  if (!acceptScreenshot(file)) throw new Error(screenshotError);
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/webp", 0.82);
}
