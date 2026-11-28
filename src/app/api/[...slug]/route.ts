import { jsonError } from "@/server/http";

// Unknown API paths get JSON, never an HTML 404 page.
const notFound = () => jsonError(404, "NOT_FOUND", "There is no API endpoint at this path. See /how-it-works for the list.");
export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
