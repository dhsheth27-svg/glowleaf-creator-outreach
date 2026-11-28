import { z } from "zod";
import { log } from "./log";

// SPEC §15: every response is well-formed JSON; no route returns an unhandled 500 or an HTML error page.

export function jsonError(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return Response.json({ ok: false, error: { code, message }, ...extra }, { status });
}

export function safe<A extends unknown[]>(handler: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      const msg = String(err);
      log.error("unhandled route error", { err: msg.slice(0, 500) });
      if (/ECONNREFUSED|ENOTFOUND|connect|database|WebSocket|timeout/i.test(msg)) {
        return jsonError(503, "DATABASE_UNAVAILABLE", "The database is not reachable right now. Please try again in a moment.");
      }
      return jsonError(500, "INTERNAL_ERROR", "Something went wrong on our side. Please try again.");
    }
  };
}

export class BadRequest extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
  }
}

/** Parse a JSON body against a schema; bad JSON or shape -> 400 with a readable message. */
export async function readJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown = {};
  const text = await req.text();
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new BadRequest("INVALID_JSON", "The request body isn't valid JSON.");
    }
  }
  const res = schema.safeParse(raw);
  if (!res.success) {
    throw new BadRequest("INVALID_REQUEST", res.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  }
  return res.data;
}

/** Wraps `safe` and turns BadRequest into a JSON 4xx. */
export function api<A extends unknown[]>(handler: (...args: A) => Promise<Response> | Response) {
  return safe(async (...args: A) => {
    try {
      return await handler(...args);
    } catch (err) {
      if (err instanceof BadRequest) return jsonError(err.status, err.code, err.message);
      throw err;
    }
  });
}

export const notFound = (what = "Run") => jsonError(404, "NOT_FOUND", `${what} not found.`);

// ---------------------------------------------------------------------------------------------
// Upload bodies (SPEC §15.1): multipart (any field name), raw bytes, or JSON base64.
// ---------------------------------------------------------------------------------------------

export type UploadBody = { bytes: Uint8Array; filename: string } | { bytes: null; filename: string };

function filenameFrom(req: Request, fallback = "roster.xlsx") {
  const q = new URL(req.url).searchParams.get("filename");
  if (q) return q;
  const cd = req.headers.get("content-disposition") ?? "";
  const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  return m ? decodeURIComponent(m[1]) : fallback;
}

export async function readUpload(req: Request, maxBytes: number): Promise<UploadBody> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > maxBytes * 1.5 + 65536) throw new BadRequest("ERR_FILE_TOO_LARGE", `The file is larger than the ${Math.round(maxBytes / 1048576)} MB limit.`, 413);
  const type = (req.headers.get("content-type") ?? "").toLowerCase();

  if (type.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new BadRequest("ERR_NO_FILE", "The upload couldn't be read as a form. Attach the workbook as a file.");
    }
    for (const [, v] of form.entries()) {
      if (typeof v !== "string") return { bytes: new Uint8Array(await v.arrayBuffer()), filename: v.name || filenameFrom(req) };
    }
    // A base64 string in a form field also works.
    for (const [, v] of form.entries()) {
      if (typeof v === "string" && v.length > 100) return { bytes: decodeBase64(v), filename: filenameFrom(req) };
    }
    return { bytes: null, filename: filenameFrom(req) };
  }

  if (type.includes("application/json")) {
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(await req.text());
    } catch {
      throw new BadRequest("INVALID_JSON", "The request body isn't valid JSON.");
    }
    const data = body?.fileBase64 ?? body?.file ?? body?.data ?? body?.content ?? body?.base64;
    const filename = typeof body?.filename === "string" ? body.filename : typeof body?.name === "string" ? body.name : filenameFrom(req);
    if (typeof data !== "string" || !data.trim()) return { bytes: null, filename };
    return { bytes: decodeBase64(data), filename };
  }

  const buf = new Uint8Array(await req.arrayBuffer());
  return { bytes: buf.length ? buf : null, filename: filenameFrom(req) };
}

function decodeBase64(s: string): Uint8Array {
  const clean = s.replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  return new Uint8Array(Buffer.from(clean, "base64"));
}
