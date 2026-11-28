import { handleUpload } from "@/server/uploadHandler";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = handleUpload;
