import { prisma } from "@cinepixo/db";
import { REPORT_REASON_LABELS } from "@cinepixo/shared";
import { ReportActions } from "@/components/admin/ReportActions";

export const dynamic = "force-dynamic";

const KIND = { REVIEW: "Review", FILM_LINE: "Film line", MEMBER: "Member" } as const;
const REMOVES = { REVIEW: "Unpublish the review", FILM_LINE: "Remove the line", MEMBER: "Clear their profile" } as const;

/** What readers asked us to look at. The App Store expects an answer within a day. */
export default async function AdminReportsPage() {
  const [open, settled] = await Promise.all([
    prisma.contentReport.findMany({
      where: { resolvedAt: null },
      orderBy: { createdAt: "asc" },
      take: 200,
      include: { reporter: { select: { username: true } } },
    }),
    prisma.contentReport.count({ where: { resolvedAt: { not: null } } }),
  ]);
  // The clock the page is drawn by.
  const now = new Date().getTime();

  return (
    <div>
      <h1 className="text-2xl font-bold">Reports</h1>
      <p className="mt-2 text-sm text-muted">
        Oldest first. {open.length} waiting, {settled} settled. Answer each within 24 hours: that is what the app promises.
      </p>
      {open.length === 0 ? (
        <p className="mt-8 text-muted">Nothing is waiting.</p>
      ) : (
        <ul className="mt-6 divide-y divide-line border-y border-line text-sm">
          {open.map((r) => (
            <li key={r.id} className="space-y-2 py-4">
              <p className="break-words">{r.excerpt}</p>
              {r.note && <p className="break-words text-muted">&ldquo;{r.note}&rdquo;</p>}
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <span className="font-mono text-xs text-muted">
                  {KIND[r.targetType]} · {REPORT_REASON_LABELS[r.reason]} · from {r.reporter ? `@${r.reporter.username}` : "a visitor"} ·{" "}
                  <span className={now - r.createdAt.getTime() > 86_400_000 ? "text-red-400" : undefined}>
                    {r.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC
                  </span>
                </span>
                <ReportActions id={r.id} removes={REMOVES[r.targetType]} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
