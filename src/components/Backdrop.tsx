/** Slowly drifting colour fields and a faint dotted grid behind every page (decorative; still for "reduce motion"). */
export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="blob blob-a left-[-10vw] top-[-12vh] h-[55vh] w-[55vw]" style={{ background: "radial-gradient(circle, color-mix(in oklab, var(--accent) 45%, transparent), transparent 70%)" }} />
      <div className="blob blob-b right-[-12vw] top-[20vh] h-[60vh] w-[50vw]" style={{ background: "radial-gradient(circle, color-mix(in oklab, var(--st-confirmed) 28%, transparent), transparent 70%)" }} />
      <div className="blob blob-c bottom-[-20vh] left-[20vw] h-[55vh] w-[60vw]" style={{ background: "radial-gradient(circle, color-mix(in oklab, var(--st-escalated) 18%, transparent), transparent 70%)" }} />
      <div className="dot-grid absolute inset-0" />
    </div>
  );
}
