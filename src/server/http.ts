// SPEC §15: no route may return an unhandled 500 or an HTML error page.
export function jsonError(status: number, code: string, message: string) {
  return Response.json({ ok: false, error: { code, message } }, { status });
}

export function safe<A extends unknown[]>(handler: (...args: A) => Promise<Response> | Response) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      console.error(JSON.stringify({ level: "error", msg: "unhandled route error", err: String(err) }));
      return jsonError(500, "INTERNAL_ERROR", "Something went wrong on our side. Please try again.");
    }
  };
}
