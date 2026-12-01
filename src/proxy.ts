import { NextResponse, type NextRequest } from "next/server";

// A roster POSTed to a page address ("/", "/upload", "/runs", "/submit") is an upload: send it to the upload API.
// Browsers only ever GET these pages, so nothing else changes.
export function proxy(req: NextRequest) {
  if (req.method !== "POST" && req.method !== "PUT") return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/api/upload";
  return NextResponse.rewrite(url);
}

export const config = { matcher: ["/", "/upload", "/runs", "/submit"] };
