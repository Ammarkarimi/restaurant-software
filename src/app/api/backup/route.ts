import { NextResponse } from "next/server";
import { fail, withAdmin } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { getSettings } from "@/lib/settings";
import { rateLimit } from "@/lib/rate-limit";
import { buildBackup } from "@/lib/backup";
import { storeTemporaryDownload } from "@/lib/storage";

export const maxDuration = 300;

/** Larger than this can't be sent straight back by the hosting; it goes through blob storage. */
const DIRECT_LIMIT = 4 * 1024 * 1024;

/** Settings → Backup: a ZIP with all of the restaurant's data (CSV files and a JSON copy). Owner / manager only. */
export async function GET() {
  return withAdmin(async (user) => {
    if (!(await rateLimit(`backup:${user.restaurantId}`, 6, 60 * 60_000))) fail("A few backups were made this hour already. Please try again later.", 429);
    const settings = await getSettings();
    const { zip, fileName, counts } = await buildBackup(settings.timezone);
    const records = counts.reduce((s, [, n]) => s + n, 0);
    await logActivity(user, "Downloaded all data (backup)", `${records} records, ${Math.round(zip.length / 1024)} KB`);
    if (zip.length > DIRECT_LIMIT) {
      const url = await storeTemporaryDownload(fileName, zip);
      if (url) return NextResponse.redirect(url, 303);
    }
    return new NextResponse(Buffer.from(zip), {
      headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${fileName}"`, "Cache-Control": "no-store" },
    });
  });
}
