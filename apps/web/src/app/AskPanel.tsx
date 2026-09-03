import type { AskKnowledgeResponseView } from "@conversation-knowledge/shared";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";

import { apiRequest, messageFromError } from "../lib/api";

const inputClass =
  "w-full rounded-xl border border-[var(--line-strong)] bg-white px-3.5 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const primaryButton =
  "rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-dark)] disabled:cursor-not-allowed disabled:opacity-50";

const sampleQuestions = [
  "What do I know about authentication?",
  "What did I learn about Redis?",
  "What are the trade-offs discussed about caching?",
  "How do JWT tokens and sessions compare?",
];

export function AskPanel({
  spaceId,
  rootPath,
}: {
  spaceId: string;
  rootPath: string;
}): React.JSX.Element {
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<"HYBRID" | "TEXT" | "SEMANTIC">("HYBRID");
  const [scope, setScope] = useState<"SPACE" | "WORKSPACE">("SPACE");

  const ask = useMutation({
    mutationFn: (body: { question: string; mode: string; scope: string }) =>
      apiRequest<AskKnowledgeResponseView>(`/api/v1/knowledge-spaces/${spaceId}/ask`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
  });

  const onSubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (!question.trim()) return;
    ask.mutate({ question: question.trim(), mode, scope });
  };

  const onSelectSample = (q: string): void => {
    setQuestion(q);
    ask.mutate({ question: q, mode, scope });
  };

  return (
    <>
      <div className="mb-8">
        <p className="text-sm font-semibold text-[var(--accent)]">Ask My Knowledge</p>
        <h2 className="mt-2 text-3xl font-bold tracking-tight">Question your accumulated memory</h2>
        <p className="mt-3 max-w-2xl leading-7 text-[var(--muted)]">
          Retrieve source-backed answers directly from your conversations and knowledge graph. Every
          finding links back to original messages and distinguishes historical evidence from
          inferred recommendations.
        </p>
      </div>

      <form
        className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:p-6"
        onSubmit={onSubmit}
      >
        <div className="flex flex-col gap-3">
          <label className="text-sm font-semibold" htmlFor="ask-question-input">
            Your question
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="ask-question-input"
              className={inputClass}
              placeholder="e.g. What do I know about authentication?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button
              className={primaryButton}
              disabled={ask.isPending || !question.trim()}
              type="submit"
            >
              {ask.isPending ? "Asking…" : "Ask"}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-[var(--muted)]">
          <div className="flex items-center gap-2">
            <span>Mode:</span>
            <select
              className="rounded-lg border border-[var(--line)] bg-white px-2 py-1 text-xs outline-none"
              value={mode}
              onChange={(e) => setMode(e.target.value as "HYBRID" | "TEXT" | "SEMANTIC")}
            >
              <option value="HYBRID">Hybrid (Keyword + Vector)</option>
              <option value="TEXT">Text Only</option>
              <option value="SEMANTIC">Semantic (Vector Only)</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span>Scope:</span>
            <select
              className="rounded-lg border border-[var(--line)] bg-white px-2 py-1 text-xs outline-none"
              value={scope}
              onChange={(e) => setScope(e.target.value as "SPACE" | "WORKSPACE")}
            >
              <option value="SPACE">Current Space</option>
              <option value="WORKSPACE">Entire Workspace</option>
            </select>
          </div>
        </div>

        <div className="mt-5 border-t border-[var(--line)] pt-4">
          <p className="text-xs font-medium text-[var(--muted)]">Quick prompts:</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {sampleQuestions.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-1 text-xs text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                onClick={() => onSelectSample(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      </form>

      {ask.isError && (
        <div className="mt-6 rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/50 p-6 text-sm text-[var(--danger)]">
          {messageFromError(ask.error)}
        </div>
      )}

      {ask.data && (
        <div className="mt-8 space-y-6">
          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)]">
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                Synthesized Answer
              </span>
              <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
                {ask.data.mode === "reasoning"
                  ? "Local LLM Assisted"
                  : "Deterministic Graph Synthesis"}
              </span>
            </div>
            <p className="mt-4 font-medium leading-7 text-[var(--foreground)]">{ask.data.answer}</p>
          </section>

          {ask.data.coveredConcepts.length > 0 && (
            <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)]">
              <h3 className="text-sm font-semibold">Covered in your knowledge sources</h3>
              <p className="mt-1 text-xs text-[var(--muted)]">
                These concepts directly appeared in your conversation history.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {ask.data.coveredConcepts.map((concept) => (
                  <Link
                    key={concept.id}
                    to={`${rootPath}/concepts/${concept.id}`}
                    className="block rounded-xl border border-[var(--line)] bg-white p-4 transition hover:border-[var(--accent)]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-[var(--accent)]">
                        {concept.name}
                      </span>
                      <span className="text-xs text-[var(--muted)]">
                        {concept.sourceCount} {concept.sourceCount === 1 ? "source" : "sources"}
                      </span>
                    </div>
                    {concept.description && (
                      <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
                        {concept.description}
                      </p>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {ask.data.evidenceQuotes.length > 0 && (
            <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)]">
              <h3 className="text-sm font-semibold">Grounded conversation evidence</h3>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Actual quotes and messages extracted from your imported conversations.
              </p>
              <div className="mt-4 space-y-3">
                {ask.data.evidenceQuotes.map((evidence, idx) => (
                  <Link
                    key={`${evidence.conversationId}:${evidence.position}:${idx}`}
                    to={`${rootPath}/conversations/${evidence.conversationId}?position=${evidence.position}`}
                    className="block rounded-xl border border-[var(--line)] bg-white p-4 transition hover:border-[var(--accent)]"
                  >
                    <p className="text-sm italic leading-relaxed text-[var(--foreground)]">
                      &ldquo;{evidence.quote}&rdquo;
                    </p>
                    <p className="mt-2 text-xs text-[var(--muted)]">
                      {evidence.conceptName ? (
                        <span className="font-medium text-[var(--accent)]">
                          {evidence.conceptName} ·{" "}
                        </span>
                      ) : null}
                      {evidence.conversationTitle ?? "Conversation"} (message #
                      {evidence.position + 1})
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {ask.data.gaps.length > 0 && (
            <section className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/60 p-6">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">Potential knowledge gaps & next steps</span>
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  Recommendations — not historical facts
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--muted)]">
                The system identified these areas as having limited depth or missing references.
              </p>
              <div className="mt-4 space-y-3">
                {ask.data.gaps.map((gap, idx) => (
                  <div key={idx} className="rounded-xl border border-[var(--line)] bg-white p-4">
                    <p className="text-sm font-medium">{gap.topic}</p>
                    <p className="mt-1 text-xs leading-5 text-[var(--muted)]">{gap.explanation}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
