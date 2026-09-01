import type { ConflictReviewView } from "@conversation-knowledge/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";

import { apiRequest, messageFromError } from "../lib/api";

const primaryButton =
  "rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-dark)] disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-[var(--line-strong)] bg-white px-4 py-2.5 text-sm font-semibold transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50";

export function ConflictsPanel({
  spaceId,
  rootPath,
}: {
  spaceId: string;
  rootPath: string;
}): React.JSX.Element {
  const queryClient = useQueryClient();
  const conflicts = useQuery({
    queryKey: ["conflicts", spaceId],
    queryFn: () =>
      apiRequest<ConflictReviewView[]>(`/api/v1/knowledge-spaces/${spaceId}/conflicts`),
  });
  const review = useMutation({
    mutationFn: (body: { id: string; decision: "RESOLVED" | "DISMISSED" }) =>
      apiRequest(`/api/v1/conflicts/${body.id}/review`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["conflicts", spaceId] }),
        queryClient.invalidateQueries({ queryKey: ["overview", spaceId] }),
      ]);
    },
  });
  return (
    <>
      <div className="mb-8">
        <p className="text-sm font-semibold text-[var(--accent)]">Conflict review</p>
        <h2 className="mt-2 text-3xl font-bold tracking-tight">Review differing claims</h2>
        <p className="mt-3 max-w-2xl leading-7 text-[var(--muted)]">
          These are possible contradictions from your source material. Reviewing one records your
          decision; it does not declare either claim true.
        </p>
      </div>
      {conflicts.isPending ? (
        <div className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/50 p-6 text-sm text-[var(--muted)]">
          Loading potential conflicts…
        </div>
      ) : conflicts.data?.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/50 p-6 text-sm text-[var(--muted)]">
          No potential contradictions need review.
        </div>
      ) : (
        <section className="space-y-4">
          {conflicts.data?.map((item) => (
            <article
              className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:p-6"
              key={item.id}
            >
              <div className="flex flex-wrap justify-between gap-3">
                <span className="rounded-full bg-[var(--signal-soft)] px-3 py-1 text-xs font-bold text-[var(--signal-dark)]">
                  POTENTIAL CONTRADICTION
                </span>
                <span className="text-sm font-semibold">
                  {Math.round(item.confidence * 100)}% confidence
                </span>
              </div>
              <p className="mt-4 leading-7 text-[var(--muted)]">{item.rationale}</p>
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                {[item.left, item.right].map((claim) => (
                  <div className="rounded-xl border border-[var(--line)] p-4" key={claim.id}>
                    <p className="text-xs font-semibold text-[var(--muted)]">{claim.conceptName}</p>
                    <p className="mt-2 font-medium leading-6">{claim.statement}</p>
                    <Link
                      className="mt-3 inline-block text-sm font-semibold text-[var(--accent)]"
                      to={`${rootPath}/conversations/${claim.conversationId}?position=${claim.position}`}
                    >
                      View source{claim.conversationTitle ? `: ${claim.conversationTitle}` : ""}
                    </Link>
                  </div>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  className={primaryButton}
                  disabled={review.isPending}
                  onClick={() => review.mutate({ id: item.id, decision: "RESOLVED" })}
                >
                  Mark reviewed
                </button>
                <button
                  className={secondaryButton}
                  disabled={review.isPending}
                  onClick={() => review.mutate({ id: item.id, decision: "DISMISSED" })}
                >
                  Dismiss
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
      {review.isError && (
        <p className="mt-4 text-sm text-[var(--danger)]">{messageFromError(review.error)}</p>
      )}
    </>
  );
}
