export default function Home() {
  return (
    <section className="max-w-2xl space-y-4">
      <h1 className="text-3xl font-semibold tracking-tight">Lock creator collaborations in a day</h1>
      <p className="text-muted">
        Upload your creator roster. Glowleaf Outreach emails every invited creator, reads their replies,
        agrees fees only within each creator&apos;s approved maximum, escalates anything that needs your
        decision, and sends you one summary within two hours.
      </p>
      <p className="text-muted">The upload screen is being built. Meanwhile you can grab the input format:</p>
      <a
        href="/template.xlsx"
        className="inline-block rounded-lg bg-brand px-4 py-2 font-medium text-surface hover:opacity-90"
      >
        Download blank template
      </a>
    </section>
  );
}
