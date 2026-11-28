export type IssueView = {
  code: string;
  severity: "error" | "warning";
  sheet: string | null;
  row: number | null;
  column: string | null;
  value: string | null;
  message: string;
  fix: string;
};

const strip = (msg: string) => msg.replace(/^(Creators|Invitations) sheet(, row \d+)?: /, "");

/** Errors grouped by sheet, with Row / Column / Value / Problem / How to fix (SPEC §7.4). */
export function IssueTable({ issues }: { issues: IssueView[] }) {
  const groups = new Map<string, IssueView[]>();
  for (const i of issues) {
    const key = i.sheet ? `${i.sheet} sheet` : "The file";
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  return (
    <div className="space-y-5">
      {[...groups.entries()].map(([sheet, rows]) => (
        <div key={sheet}>
          <h3 className="mb-2 text-sm font-semibold">{sheet}</h3>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-background text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">Row</th>
                  <th scope="col" className="px-3 py-2">Column</th>
                  <th scope="col" className="px-3 py-2">Value</th>
                  <th scope="col" className="px-3 py-2">Problem</th>
                  <th scope="col" className="px-3 py-2">How to fix</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((i, k) => (
                  <tr key={k} className="border-t border-border align-top">
                    <td className="px-3 py-2 tabular-nums">{i.row ?? "—"}</td>
                    <td className="px-3 py-2 font-mono text-xs">{i.column ?? "—"}</td>
                    <td className="max-w-[12rem] truncate px-3 py-2 font-mono text-xs" title={i.value ?? ""}>{i.value ?? "—"}</td>
                    <td className="px-3 py-2">
                      {strip(i.message)}
                      <span className="ml-2 rounded bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted">{i.code}</span>
                    </td>
                    <td className="px-3 py-2 text-muted">{i.fix}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
