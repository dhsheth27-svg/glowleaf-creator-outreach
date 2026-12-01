import { notFound } from "next/navigation";
import { findRun } from "@/server/runs/status";

// Checked here, before the page's loading screen starts streaming, so an unknown run gets a real 404 status.
export default async function RunLayout({ children, params }: LayoutProps<"/runs/[id]">) {
  const { id } = await params;
  let missing = false;
  try {
    missing = !(await findRun(id));
  } catch {
    // Database trouble: let the page show its own fallback rather than a false "not found".
  }
  if (missing) notFound();
  return children;
}
