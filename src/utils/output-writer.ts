/** Saves each `/search` or `/url` response as a JSON file when `SAVE_OUTPUT=enabled`. */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const fileTimestamp = (date: Date) => {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
};

export async function saveSearchOutput(
  outputDir: string,
  slug: string,
  status: "pass" | "fail",
  payload: unknown,
  requestId: string,
): Promise<string> {
  const safeSlug = (slug || "search").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "search";
  const fileName = `${fileTimestamp(new Date())}_${safeSlug}_${status}_${requestId}.json`;
  await mkdir(outputDir, { recursive: true });
  const filePath = join(outputDir, fileName);
  await Bun.write(filePath, JSON.stringify(payload, null, 2));
  return filePath;
}
