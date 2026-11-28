/** The blank input template (identical to the brief's Glowleaf_Input_Template.xlsx). */
export function GET(req: Request) {
  return Response.redirect(new URL("/template.xlsx", req.url), 307);
}
