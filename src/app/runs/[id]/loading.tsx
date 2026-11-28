export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-8 w-64 animate-pulse rounded-lg bg-border" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-border" />)}</div>
      <div className="h-96 animate-pulse rounded-2xl bg-border" />
    </div>
  );
}
