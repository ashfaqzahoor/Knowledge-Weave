import type { DecisionView, QueryDecisionsResponseView } from "@conversation-knowledge/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest, messageFromError } from "../lib/api";

const inputClass =
  "w-full rounded-xl border border-[var(--line-strong)] bg-white px-3.5 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const primaryButton =
  "rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-dark)] disabled:cursor-not-allowed disabled:opacity-50";

function PageHeading(props: {
  eyebrow: string;
  title: string;
  description: string;
}): React.JSX.Element {
  return (
    <header className="mb-8">
      <p className="eyebrow">{props.eyebrow}</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-[-0.035em]">{props.title}</h2>
      <p className="mt-3 max-w-2xl leading-7 text-[var(--muted)]">{props.description}</p>
    </header>
  );
}

function PanelState(props: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--line)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--muted)]">
      {props.children}
    </div>
  );
}

export function DecisionsPanel(props: {
  spaceId: string;
  rootPath: string;
}): React.JSX.Element {
  const [query, setQuery] = useState("");

  const decisionsQuery = useQuery({
    queryKey: ["decisions", props.spaceId],
    queryFn: () =>
      apiRequest<DecisionView[]>(`/api/v1/knowledge-spaces/${props.spaceId}/decisions`),
  });

  const searchMutation = useMutation({
    mutationFn: (searchQuery: string) =>
      apiRequest<QueryDecisionsResponseView>(
        `/api/v1/knowledge-spaces/${props.spaceId}/decisions/query`,
        {
          method: "POST",
          body: JSON.stringify({ query: searchQuery }),
        },
      ),
  });

  const onSearch = (event: FormEvent): void => {
    event.preventDefault();
    if (!query.trim()) return;
    searchMutation.mutate(query.trim());
  };

  const sampleQuestions = [
    "Why did I choose PostgreSQL?",
    "What did I decide about authentication?",
    "What database decisions were made?",
  ];

  const allDecisions = decisionsQuery.data ?? [];
  const queryResult = searchMutation.data;

  return (
    <>
      <PageHeading
        eyebrow="Architectural memory"
        title="Decision Memory"
        description="Track technical decisions, trade-offs, alternatives considered, and their exact source conversations."
      />

      <form
        className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
        onSubmit={onSearch}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            aria-label="Ask about decisions"
            className={inputClass}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Why did I choose PostgreSQL instead of MongoDB?"
            value={query}
          />
          <button
            className={primaryButton}
            disabled={searchMutation.isPending || !query.trim()}
            type="submit"
          >
            {searchMutation.isPending ? "Searching..." : "Query Decisions"}
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {sampleQuestions.map((q) => (
            <button
              className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-1 text-xs text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              key={q}
              onClick={() => {
                setQuery(q);
                searchMutation.mutate(q);
              }}
              type="button"
            >
              {q}
            </button>
          ))}
        </div>
      </form>

      {searchMutation.isError && (
        <div className="mt-6">
          <PanelState>{messageFromError(searchMutation.error)}</PanelState>
        </div>
      )}

      {queryResult && (
        <section className="mt-6 rounded-2xl border border-[var(--accent)]/30 bg-[var(--surface)] p-6 shadow-[var(--shadow)]">
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              Decision Answer
            </span>
            <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
              {queryResult.decisions.length} related{" "}
              {queryResult.decisions.length === 1 ? "decision" : "decisions"}
            </span>
          </div>
          <p className="mt-3 text-base font-medium leading-relaxed">{queryResult.answer}</p>
        </section>
      )}

      <div className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">
            {queryResult ? "Matching Decisions" : "Recorded Decisions"} ({allDecisions.length})
          </h3>
          {queryResult && (
            <button
              className="text-xs font-semibold text-[var(--accent)] hover:underline"
              onClick={() => {
                searchMutation.reset();
                setQuery("");
              }}
              type="button"
            >
              Show all decisions
            </button>
          )}
        </div>

        {decisionsQuery.isPending ? (
          <PanelState>Loading recorded decisions...</PanelState>
        ) : decisionsQuery.isError ? (
          <PanelState>{messageFromError(decisionsQuery.error)}</PanelState>
        ) : (queryResult ? queryResult.decisions : allDecisions).length === 0 ? (
          <PanelState>
            No decisions recorded yet. Import conversations where architectural or technical choices
            were discussed.
          </PanelState>
        ) : (
          <div className="space-y-4">
            {(queryResult ? queryResult.decisions : allDecisions).map((item) => (
              <article
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
                key={item.id}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h4 className="text-base font-semibold">{item.title}</h4>
                  {item.confidence && (
                    <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      {Math.round(item.confidence * 100)}% confidence
                    </span>
                  )}
                </div>

                {item.alternatives.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-medium text-[var(--muted)]">Alternatives considered:</span>
                    {item.alternatives.map((alt, idx) => (
                      <span
                        className="rounded-md bg-rose-50 px-2 py-0.5 font-medium text-rose-700"
                        key={idx}
                      >
                        {alt}
                      </span>
                    ))}
                  </div>
                )}

                {item.rationale.length > 0 && (
                  <div className="mt-3.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                      Rationale & Trade-offs
                    </p>
                    <ul className="mt-1.5 space-y-1 text-sm text-[var(--foreground)]">
                      {item.rationale.map((r, idx) => (
                        <li className="flex items-start gap-2" key={idx}>
                          <span className="text-[var(--accent)] font-bold">•</span>
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
                  {item.conceptId && item.conceptName && (
                    <Link
                      className="font-medium text-[var(--accent)] hover:underline"
                      to={`${props.rootPath}/concepts/${item.conceptId}`}
                    >
                      Concept: {item.conceptName}
                    </Link>
                  )}
                  {item.conversationId && (
                    <Link
                      className="font-medium text-[var(--accent)] hover:underline"
                      to={`${props.rootPath}/conversations/${item.conversationId}?position=${item.messagePosition}`}
                    >
                      Source: {item.conversationTitle ?? "Conversation"} (Msg #{item.messagePosition + 1})
                    </Link>
                  )}
                  {item.provider && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                      {item.provider}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
