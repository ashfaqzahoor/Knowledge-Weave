import type { LearningOverviewView } from "@conversation-knowledge/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { apiRequest, messageFromError } from "../lib/api";

export function LearningPanel({
  spaceId,
  rootPath,
}: {
  spaceId: string;
  rootPath: string;
}): React.JSX.Element {
  const learning = useQuery({
    queryKey: ["learning", spaceId],
    queryFn: () => apiRequest<LearningOverviewView>(`/api/v1/knowledge-spaces/${spaceId}/learning`),
  });
  if (learning.isPending)
    return (
      <div className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/50 p-6 text-sm text-[var(--muted)]">
        Loading learning coverage…
      </div>
    );
  if (learning.isError || learning.data === undefined)
    return (
      <div className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/50 p-6 text-sm text-[var(--danger)]">
        {messageFromError(learning.error)}
      </div>
    );
  const data = learning.data;
  return (
    <>
      <div className="mb-8">
        <p className="text-sm font-semibold text-[var(--accent)]">Learning coverage</p>
        <h2 className="mt-2 text-3xl font-bold tracking-tight">Continue from your sources</h2>
        <p className="mt-3 max-w-2xl leading-7 text-[var(--muted)]">{data.progress.note}</p>
      </div>
      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-sm text-[var(--muted)]">Concepts found</p>
          <p className="mt-2 text-3xl font-bold">{data.progress.conceptCount}</p>
        </article>
        <article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-sm text-[var(--muted)]">Multiple sources</p>
          <p className="mt-2 text-3xl font-bold">{data.progress.multiSourceConceptCount}</p>
        </article>
        <article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-sm text-[var(--muted)]">Source coverage</p>
          <p className="mt-2 text-3xl font-bold">{data.progress.sourceCoveragePercent}%</p>
        </article>
      </section>
      <div className="mt-7 grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <h3 className="font-semibold">Continue learning</h3>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Recommendations are separate from your historical knowledge.
          </p>
          <div className="mt-4 space-y-3">
            {data.recommendations.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">
                Every concept has more than one linked source.
              </p>
            ) : (
              data.recommendations.map((item) => (
                <div className="rounded-xl border border-[var(--line)] p-4" key={item.conceptId}>
                  <p className="font-medium">{item.action}</p>
                  <p className="mt-1 text-sm text-[var(--muted)]">{item.reason}</p>
                </div>
              ))
            )}
          </div>
        </section>
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <h3 className="font-semibold">Knowledge gaps</h3>
          <div className="mt-4 space-y-3">
            {data.gaps.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">No limited-coverage concepts right now.</p>
            ) : (
              data.gaps.map((item) => (
                <div className="rounded-xl border border-[var(--line)] p-4" key={item.conceptId}>
                  <p className="font-medium">{item.conceptName}</p>
                  <p className="mt-1 text-sm text-[var(--muted)]">{item.explanation}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
      <section className="mt-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
        <h3 className="font-semibold">Learning timeline</h3>
        <div className="mt-4 space-y-3">
          {data.timeline.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Import a conversation to begin a timeline.
            </p>
          ) : (
            data.timeline.map((item, index) => (
              <Link
                className="block rounded-xl border border-[var(--line)] p-4 transition hover:border-[var(--accent)]"
                key={`${item.conversationId}:${item.position}:${index}`}
                to={`${rootPath}/conversations/${item.conversationId}?position=${item.position}`}
              >
                <p className="font-medium">{item.conceptName}</p>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {item.conversationTitle ?? "Source conversation"} ·{" "}
                  {new Date(item.occurredAt).toLocaleDateString()}
                </p>
              </Link>
            ))
          )}
        </div>
      </section>
    </>
  );
}
