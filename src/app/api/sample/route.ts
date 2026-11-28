import { api } from "@/server/http";
import { sampleWorkbook, type SampleKind } from "@/server/samples";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Download a ready-made roster: ?kind=brief | campaign | broken. Deadlines are always three weeks out. */
export const GET = api(async (req: Request) => {
  const k = new URL(req.url).searchParams.get("kind");
  const kind: SampleKind = k === "campaign" || k === "broken" ? k : "brief";
  const { bytes, filename } = sampleWorkbook(kind);
  return new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
});
