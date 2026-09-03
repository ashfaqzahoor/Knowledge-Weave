import type {
  ConceptDetailView,
  GuestImportView,
  InboxSuggestionView,
  KnowledgeTreeNode,
  NoteView,
  SearchResultView,
  TaskView,
} from "@conversation-knowledge/shared";
import { type FormEvent, useMemo, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import { apiRequest, messageFromError } from "../lib/api";
import { flattenKnowledgeTree } from "../lib/knowledge-tree";

const inputClass =
  "w-full rounded-xl border border-[var(--line-strong)] bg-white px-3.5 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const primaryButton =
  "rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-dark)] disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-[var(--line-strong)] bg-white px-4 py-2.5 text-sm font-semibold transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50";

interface GuestAnalysis {
  nodes: KnowledgeTreeNode[];
  concepts: ConceptDetailView[];
  suggestions: InboxSuggestionView[];
  messages: SearchResultView[];
}

const emptyAnalysis: GuestAnalysis = {
  nodes: [],
  concepts: [],
  suggestions: [],
  messages: [],
};

const sections = [
  ["knowledge", "Knowledge"],
  ["ask", "Ask"],
  ["decisions", "Decisions"],
  ["import", "Import"],
  ["inbox", "Inbox"],
  ["learning", "Learning"],
  ["notes", "Notes"],
  ["tasks", "Tasks"],
  ["search", "Search"],
] as const;

function mergeById<T extends { id: string }>(current: readonly T[], incoming: readonly T[]): T[] {
  return [...new Map([...current, ...incoming].map((item) => [item.id, item])).values()];
}

function fieldString(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

function safeExternalUrl(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function GuestLearningPanel({ analysis }: { analysis: GuestAnalysis }): React.JSX.Element {
  const coverage = analysis.nodes;
  const gaps = coverage.filter((node) => node.sourceCount <= 1);
  const multiple = coverage.filter((node) => node.sourceCount >= 2).length;
  const percent = coverage.length === 0 ? 0 : Math.round((multiple / coverage.length) * 100);
  return (
    <>
      <PageHeading
        eyebrow="Temporary learning coverage"
        title="Continue from this import"
        description="Coverage counts source links in this temporary workspace. It does not measure mastery, and it disappears when this guest session ends."
      />
      <section className="grid gap-4 sm:grid-cols-3">
        <article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-sm text-[var(--muted)]">Concepts found</p>
          <p className="mt-2 text-3xl font-bold">{coverage.length}</p>
        </article>
        <article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-sm text-[var(--muted)]">Multiple sources</p>
          <p className="mt-2 text-3xl font-bold">{multiple}</p>
        </article>
        <article className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <p className="text-sm text-[var(--muted)]">Source coverage</p>
          <p className="mt-2 text-3xl font-bold">{percent}%</p>
        </article>
      </section>
      <section className="mt-7 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
        <h3 className="font-semibold">Continue learning</h3>
        <p className="mt-2 text-sm text-[var(--muted)]">
          These are recommendations, not facts stored in your knowledge.
        </p>
        <div className="mt-4 space-y-3">
          {gaps.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Import another conversation to expand this temporary learning view.
            </p>
          ) : (
            gaps.map((node) => (
              <div className="rounded-xl border border-[var(--line)] p-4" key={node.id}>
                <p className="font-medium">Revisit {node.name} with another example or source.</p>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  This concept currently has one source, so its coverage is limited.
                </p>
              </div>
            ))
          )}
        </div>
      </section>
    </>
  );
}

function GuestAskPanel({ analysis }: { analysis: GuestAnalysis }): React.JSX.Element {
  const [question, setQuestion] = useState("");
  const [submittedQuestion, setSubmittedQuestion] = useState("");

  const samplePrompts = [
    "What concepts were discussed?",
    "What are the main topics?",
    "What evidence was found?",
  ];

  const answerData = useMemo(() => {
    if (!submittedQuestion.trim()) return null;
    const q = submittedQuestion.trim().toLowerCase();

    const matchedConcepts = analysis.nodes
      .filter(
        (n) =>
          q.includes(n.name.toLowerCase()) ||
          n.name.toLowerCase().includes(q) ||
          (n.description && n.description.toLowerCase().includes(q)),
      )
      .slice(0, 6);

    const relevantConcepts =
      matchedConcepts.length > 0 ? matchedConcepts : analysis.nodes.slice(0, 5);

    const matchedMessages = analysis.messages
      .filter((m) => m.excerpt.toLowerCase().includes(q) || m.title.toLowerCase().includes(q))
      .slice(0, 5);

    const quotes = matchedMessages.map((m) => ({
      quote: m.excerpt,
      conversationTitle: m.title,
    }));

    const coveredNames = relevantConcepts.map((c) => c.name);
    let answerText = "";
    if (relevantConcepts.length === 0) {
      answerText = `No concepts were found in this temporary guest import matching "${submittedQuestion}". Try importing a conversation or asking about topics present in the chat.`;
    } else {
      answerText = `Based on this temporary guest import, your session covers ${coveredNames.join(", ")}. Key details: ${relevantConcepts.map((c) => `${c.name}${c.description ? `: ${c.description}` : ""}`).join("; ")}.`;
    }

    const gaps = relevantConcepts
      .filter((c) => c.sourceCount <= 1)
      .map((c) => ({
        topic: `${c.name} depth`,
        explanation: `"${c.name}" only has 1 source in this temporary session. Importing additional chats will broaden its context.`,
      }));

    return {
      answer: answerText,
      coveredConcepts: relevantConcepts,
      quotes,
      gaps,
    };
  }, [submittedQuestion, analysis.nodes, analysis.messages]);

  const onAsk = (e: FormEvent): void => {
    e.preventDefault();
    if (!question.trim()) return;
    setSubmittedQuestion(question);
  };

  return (
    <>
      <PageHeading
        eyebrow="Temporary memory"
        title="Ask this conversation"
        description="Query the knowledge extracted from this temporary import. Stays local to your browser tab."
      />
      <form
        className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
        onSubmit={onAsk}
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            className={inputClass}
            placeholder="e.g. What concepts were discussed?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button className={primaryButton} type="submit" disabled={!question.trim()}>
            Ask
          </button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {samplePrompts.map((p) => (
            <button
              key={p}
              type="button"
              className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-1 text-xs text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              onClick={() => {
                setQuestion(p);
                setSubmittedQuestion(p);
              }}
            >
              {p}
            </button>
          ))}
        </div>
      </form>

      {answerData && (
        <div className="mt-7 space-y-6">
          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
            <div className="flex items-center justify-between gap-4">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                Synthesized Answer
              </span>
              <span className="rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
                Local Tab Synthesis
              </span>
            </div>
            <p className="mt-3 text-sm font-medium leading-relaxed">{answerData.answer}</p>
          </section>

          {answerData.coveredConcepts.length > 0 && (
            <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
              <h3 className="text-sm font-semibold">Concepts in this session</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {answerData.coveredConcepts.map((c) => (
                  <div key={c.id} className="rounded-xl border border-[var(--line)] bg-white p-3.5">
                    <p className="text-sm font-medium text-[var(--accent)]">{c.name}</p>
                    {c.description && (
                      <p className="mt-1 text-xs text-[var(--muted)]">{c.description}</p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {answerData.quotes.length > 0 && (
            <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
              <h3 className="text-sm font-semibold">Evidence from this chat</h3>
              <div className="mt-3 space-y-2">
                {answerData.quotes.map((q, idx) => (
                  <div key={idx} className="rounded-xl border border-[var(--line)] bg-white p-3.5">
                    <p className="text-xs italic leading-5">&ldquo;{q.quote}&rdquo;</p>
                    <p className="mt-1.5 text-[11px] text-[var(--muted)]">{q.conversationTitle}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {answerData.gaps.length > 0 && (
            <section className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/60 p-5">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">Potential Gaps</span>
                <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                  Recommendations
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {answerData.gaps.map((g, idx) => (
                  <div key={idx} className="rounded-xl border border-[var(--line)] bg-white p-3">
                    <p className="text-xs font-medium">{g.topic}</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">{g.explanation}</p>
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

function GuestDecisionsPanel({ analysis }: { analysis: GuestAnalysis }): React.JSX.Element {
  const [query, setQuery] = useState("");

  const sampleQuestions = [
    "Why did I choose this approach?",
    "What decisions were discussed?",
  ];

  const decisions = useMemo(() => {
    const items: {
      id: string;
      title: string;
      rationale: string[];
      alternatives: string[];
      source: string;
    }[] = [];

    for (const msg of analysis.messages) {
      const text = msg.excerpt;
      const lower = text.toLowerCase();
      if (
        lower.includes("decided") ||
        lower.includes("chosen") ||
        lower.includes("going with") ||
        lower.includes("instead of") ||
        lower.includes("opted for")
      ) {
        const sentences = text.split(/(?<=[.?!])\s+/);
        const decisionSentence =
          sentences.find(
            (s) =>
              s.toLowerCase().includes("decided") ||
              s.toLowerCase().includes("chosen") ||
              s.toLowerCase().includes("going with") ||
              s.toLowerCase().includes("opted for"),
          ) ?? sentences[0];

        if (decisionSentence && decisionSentence.length > 10) {
          const alternatives: string[] = [];
          const altMatch = /(?:instead\s+of|over|rather\s+than)\s+([a-z0-9_ -]+)/i.exec(
            decisionSentence,
          );
          if (altMatch?.[1]) alternatives.push(altMatch[1].trim());

          items.push({
            id: msg.id,
            title: decisionSentence.trim(),
            rationale: sentences.slice(1, 4),
            alternatives,
            source: msg.title,
          });
        }
      }
    }
    return items;
  }, [analysis.messages]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return decisions;
    return decisions.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.rationale.some((r) => r.toLowerCase().includes(q)) ||
        d.alternatives.some((a) => a.toLowerCase().includes(q)),
    );
  }, [decisions, query]);

  return (
    <>
      <PageHeading
        eyebrow="Temporary memory"
        title="Decision Memory"
        description="Review decisions and technical trade-offs discussed in this temporary session."
      />
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
        <input
          className={inputClass}
          placeholder="e.g. Why did I choose this approach?"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          {sampleQuestions.map((q) => (
            <button
              key={q}
              type="button"
              className="rounded-lg border border-[var(--line)] bg-white px-2.5 py-1 text-xs text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
              onClick={() => setQuery(q)}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 space-y-4">
        {filtered.length === 0 ? (
          <PanelState>
            {decisions.length === 0
              ? "No decisions detected in this temporary import."
              : "No decisions matching your search."}
          </PanelState>
        ) : (
          filtered.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
            >
              <h4 className="font-semibold text-base">{item.title}</h4>
              {item.alternatives.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-[var(--muted)]">
                  <span>Alternatives:</span>
                  {item.alternatives.map((a, i) => (
                    <span
                      key={i}
                      className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700"
                    >
                      {a}
                    </span>
                  ))}
                </div>
              )}
              {item.rationale.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm text-[var(--muted)]">
                  {item.rationale.map((r, i) => (
                    <li key={i}>• {r}</li>
                  ))}
                </ul>
              )}
              <p className="mt-3 border-t border-[var(--line)] pt-2 text-xs text-[var(--muted)]">
                Source: {item.source}
              </p>
            </article>
          ))
        )}
      </div>
    </>
  );
}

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

function PanelState({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/50 p-6 text-sm leading-6 text-[var(--muted)]">
      {children}
    </div>
  );
}

function GuestHeader(): React.JSX.Element {
  return (
    <header className="border-b border-[var(--line)] bg-[var(--surface)]">
      <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <Link className="flex items-center gap-3" to="/guest/knowledge">
          <span className="grid size-10 place-items-center rounded-xl bg-[var(--accent)] text-sm font-bold text-white">
            KW
          </span>
          <span>
            <span className="block text-sm font-semibold">Knowledge Weave</span>
            <span className="block text-xs text-[var(--muted)]">Temporary guest workspace</span>
          </span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="hidden rounded-full bg-[var(--signal-soft)] px-3 py-1.5 text-xs font-bold text-[var(--signal-dark)] sm:block">
            Guest · not saved
          </span>
          <Link className={primaryButton} to="/login">
            Sign in to save
          </Link>
        </div>
      </div>
    </header>
  );
}

function GuestNotice(): React.JSX.Element {
  return (
    <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-[var(--signal)]/30 bg-[var(--signal-soft)] p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="leading-6 text-[var(--signal-dark)]">
        <strong>Guest mode:</strong> everything works in this tab, but refreshing or closing it
        clears your imports, notes, tasks, and reviews.
      </p>
      <Link
        className="shrink-0 font-bold text-[var(--signal-dark)] underline-offset-4 hover:underline"
        to="/register"
      >
        Create an account to keep future work
      </Link>
    </div>
  );
}

function GuestKnowledgePanel(props: {
  analysis: GuestAnalysis;
  workspaceName: string;
  spaceName: string;
  setWorkspaceName: (value: string) => void;
  setSpaceName: (value: string) => void;
}): React.JSX.Element {
  const entries = flattenKnowledgeTree(props.analysis.nodes);
  return (
    <>
      <PageHeading
        eyebrow="Temporary knowledge"
        title={props.spaceName}
        description="Import real conversation content and Knowledge Weave will discover concepts and structure automatically."
      />
      <section className="mb-6 grid gap-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:grid-cols-2">
        <label className="text-sm font-semibold">
          Workspace name
          <input
            className={`${inputClass} mt-2`}
            maxLength={160}
            onChange={(event) => props.setWorkspaceName(event.target.value)}
            value={props.workspaceName}
          />
        </label>
        <label className="text-sm font-semibold">
          Knowledge space name
          <input
            className={`${inputClass} mt-2`}
            maxLength={160}
            onChange={(event) => props.setSpaceName(event.target.value)}
            value={props.spaceName}
          />
        </label>
      </section>
      {entries.length === 0 ? (
        <PanelState>
          No concepts yet. Open Import and add a public ChatGPT, Claude, or Gemini link, or a JSON,
          Markdown, or TXT conversation. Nothing will be written to an account or database.
        </PanelState>
      ) : (
        <section className="space-y-2">
          {entries.map(({ node, depth }) => (
            <Link
              className="flex items-center justify-between gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow)] transition hover:border-[var(--accent)]"
              key={node.id}
              style={{ marginLeft: `${Math.min(depth, 5) * 20}px` }}
              to={`/guest/concepts/${encodeURIComponent(node.id)}`}
            >
              <div>
                <h3 className="font-semibold">{node.name}</h3>
                {node.description && (
                  <p className="mt-1 text-sm text-[var(--muted)]">{node.description}</p>
                )}
              </div>
              <div className="shrink-0 text-right text-xs text-[var(--muted)]">
                <p>{Math.round(node.confidence * 100)}% confidence</p>
                <p>{node.sourceCount} sources</p>
              </div>
            </Link>
          ))}
        </section>
      )}
    </>
  );
}

function GuestConceptPanel(props: { concept?: ConceptDetailView }): React.JSX.Element {
  const concept = props.concept;
  if (concept === undefined)
    return <PanelState>Concept not found in this guest session.</PanelState>;
  return (
    <>
      <Link className="text-sm font-semibold text-[var(--accent)]" to="/guest/knowledge">
        ← Knowledge
      </Link>
      <div className="mt-7">
        <PageHeading
          eyebrow="Source-backed concept"
          title={concept.name}
          description={concept.description ?? "A concept discovered from your temporary imports."}
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="space-y-4">
          <h3 className="font-semibold">Evidence</h3>
          {concept.sources.length === 0 ? (
            <PanelState>No message source is available for this concept.</PanelState>
          ) : (
            concept.sources.map((source) => {
              const sourceUrl = safeExternalUrl(source.sourceUrl);
              return (
                <article
                  className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
                  key={source.id}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h4 className="font-semibold">
                      {source.conversationTitle ?? `${source.provider} conversation`}
                    </h4>
                    {sourceUrl && (
                      <a
                        className="text-xs font-bold text-[var(--accent)] hover:underline"
                        href={sourceUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Open source ↗
                      </a>
                    )}
                  </div>
                  <div className="mt-4 space-y-3">
                    {source.messages.map((message) => (
                      <div className="rounded-xl bg-white p-4" key={message.id}>
                        <p className="text-xs font-bold text-[var(--accent)]">{message.role}</p>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6">
                          {message.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </article>
              );
            })
          )}
        </section>
        <aside className="space-y-4">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <p className="eyebrow">Confidence</p>
            <p className="mt-2 text-2xl font-semibold">{Math.round(concept.confidence * 100)}%</p>
          </div>
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h3 className="font-semibold">Relationships</h3>
            {concept.relationships.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--muted)]">No relationships found yet.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {concept.relationships.map((relationship) => (
                  <li key={relationship.id}>
                    <Link
                      className="font-semibold text-[var(--accent)] hover:underline"
                      to={`/guest/concepts/${encodeURIComponent(relationship.conceptId)}`}
                    >
                      {relationship.conceptName}
                    </Link>{" "}
                    <span className="text-[var(--muted)]">
                      · {relationship.type.replaceAll("_", " ").toLowerCase()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </>
  );
}

function GuestImportPanel(props: {
  onImported: (result: GuestImportView) => void;
  lastImport?: GuestImportView;
}): React.JSX.Element {
  const [file, setFile] = useState<File>();
  const [provider, setProvider] = useState<"CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER">("OTHER");
  const [sharedUrl, setSharedUrl] = useState("");
  const [pending, setPending] = useState<"FILE" | "URL">();
  const [error, setError] = useState<string>();

  const importUrl = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setPending("URL");
    setError(undefined);
    try {
      props.onImported(
        await apiRequest<GuestImportView>("/api/v1/guest/imports/url", {
          method: "POST",
          body: JSON.stringify({ url: sharedUrl.trim() }),
        }),
      );
    } catch (reason) {
      setError(messageFromError(reason));
    } finally {
      setPending(undefined);
    }
  };

  const importFile = async (): Promise<void> => {
    if (file === undefined) return;
    setPending("FILE");
    setError(undefined);
    try {
      props.onImported(
        await apiRequest<GuestImportView>("/api/v1/guest/imports/file", {
          method: "POST",
          headers: {
            "content-type": "application/octet-stream",
            "x-file-name": encodeURIComponent(file.name),
            "x-file-media-type": file.type || "application/octet-stream",
            "x-conversation-provider": provider,
          },
          body: file,
        }),
      );
    } catch (reason) {
      setError(messageFromError(reason));
    } finally {
      setPending(undefined);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow="Temporary import"
        title="Generate knowledge without an account"
        description="Import a public ChatGPT, Claude, or Gemini conversation, or a local conversation file. Analysis is returned to this tab and is not persisted."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:p-7">
          <form onSubmit={(event) => void importUrl(event)}>
            <label className="block text-sm font-semibold" htmlFor="guest-shared-url">
              ChatGPT, Claude, or Gemini shared link
            </label>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <input
                autoComplete="off"
                className={inputClass}
                id="guest-shared-url"
                onChange={(event) => setSharedUrl(event.target.value)}
                placeholder="https://chatgpt.com/share/… or https://gemini.google.com/share/…"
                required
                type="url"
                value={sharedUrl}
              />
              <button className={`${primaryButton} shrink-0`} disabled={pending !== undefined}>
                {pending === "URL" ? "Importing…" : "Import link"}
              </button>
            </div>
          </form>
          <div className="my-7 flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            <span className="h-px flex-1 bg-[var(--line)]" />
            Or upload a file
            <span className="h-px flex-1 bg-[var(--line)]" />
          </div>
          <label className="block text-sm font-semibold" htmlFor="guest-file">
            Conversation file
          </label>
          <input
            accept=".json,.md,.markdown,.txt,application/json,text/markdown,text/plain"
            className={`${inputClass} mt-3`}
            id="guest-file"
            onChange={(event) => setFile(event.target.files?.[0])}
            type="file"
          />
          <label className="mt-4 block text-sm font-semibold">
            Source provider
            <select
              className={`${inputClass} mt-2`}
              onChange={(event) => setProvider(event.target.value as typeof provider)}
              value={provider}
            >
              <option value="OTHER">Other or unknown</option>
              <option value="CHATGPT">ChatGPT</option>
              <option value="CLAUDE">Claude</option>
              <option value="GEMINI">Gemini</option>
            </select>
          </label>
          <button
            className={`${primaryButton} mt-5`}
            disabled={file === undefined || pending !== undefined}
            onClick={() => void importFile()}
          >
            {pending === "FILE" ? "Analyzing…" : "Import file"}
          </button>
          {error && (
            <p className="mt-4 rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
              {error}
            </p>
          )}
        </section>
        <aside className="space-y-4">
          {props.lastImport ? (
            <div className="rounded-2xl border border-[var(--accent)] bg-[var(--accent-soft)] p-5">
              <p className="eyebrow">Temporary analysis ready</p>
              <h3 className="mt-2 font-semibold">
                {props.lastImport.title ?? props.lastImport.sourceLabel}
              </h3>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt>Messages</dt>
                  <dd className="font-semibold">{props.lastImport.messageCount}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Concepts found</dt>
                  <dd className="font-semibold">{props.lastImport.conceptCount}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Needs review</dt>
                  <dd className="font-semibold">{props.lastImport.suggestionCount}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <PanelState>Your latest temporary import summary will appear here.</PanelState>
          )}
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 text-sm leading-6 text-[var(--muted)]">
            Raw files and fetched provider responses are processed in memory and discarded after the
            response. Sign in before importing anything you need to keep.
          </div>
        </aside>
      </div>
    </>
  );
}

function GuestInboxPanel(props: {
  suggestions: readonly InboxSuggestionView[];
  onReview: (id: string) => void;
}): React.JSX.Element {
  return (
    <>
      <PageHeading
        eyebrow="Temporary knowledge inbox"
        title="Review proposed changes"
        description="Try the review workflow. Decisions disappear with the rest of this guest session."
      />
      {props.suggestions.length === 0 ? (
        <PanelState>Your inbox is clear. Imports may create uncertain changes here.</PanelState>
      ) : (
        <section className="space-y-4">
          {props.suggestions.map((item) => (
            <article
              className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
              key={item.id}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="rounded-full bg-[var(--signal-soft)] px-3 py-1 text-xs font-bold text-[var(--signal-dark)]">
                  {item.type.replaceAll("_", " ")}
                </span>
                <span className="text-sm font-semibold">
                  {Math.round(item.confidence * 100)}% confidence
                </span>
              </div>
              <h3 className="mt-5 font-semibold">
                {item.subject?.name ?? "Generated knowledge change"}
                {item.candidate ? ` → ${item.candidate.name}` : ""}
              </h3>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{item.rationale}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <button className={primaryButton} onClick={() => props.onReview(item.id)}>
                  Accept
                </button>
                <button className={secondaryButton} onClick={() => props.onReview(item.id)}>
                  Reject
                </button>
                <button
                  className="px-3 py-2 text-sm font-semibold text-[var(--muted)]"
                  onClick={() => props.onReview(item.id)}
                >
                  Ignore
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
    </>
  );
}

function GuestNotesPanel(props: {
  notes: readonly NoteView[];
  setNotes: (notes: NoteView[]) => void;
}): React.JSX.Element {
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const now = new Date().toISOString();
    const title = fieldString(data, "title").trim();
    props.setNotes([
      {
        id: crypto.randomUUID(),
        ...(title === "" ? {} : { title }),
        body: fieldString(data, "body").trim(),
        createdAt: now,
        updatedAt: now,
      },
      ...props.notes,
    ]);
    form.reset();
  };
  return (
    <>
      <PageHeading
        eyebrow="Temporary notes"
        title="Add your own context"
        description="Notes work immediately in guest mode and stay only in this tab."
      />
      <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <form
          className="h-fit space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"
          onSubmit={submit}
        >
          <input className={inputClass} name="title" placeholder="Title (optional)" />
          <textarea
            className={`${inputClass} min-h-40 resize-y`}
            name="body"
            placeholder="Write a temporary note"
            required
          />
          <button className={primaryButton}>Add note</button>
        </form>
        <section className="space-y-3">
          {props.notes.length === 0 ? (
            <PanelState>No temporary notes yet.</PanelState>
          ) : (
            props.notes.map((note) => (
              <article
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
                key={note.id}
              >
                <h3 className="font-semibold">{note.title ?? "Untitled note"}</h3>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[var(--muted)]">
                  {note.body}
                </p>
              </article>
            ))
          )}
        </section>
      </div>
    </>
  );
}

function GuestTasksPanel(props: {
  tasks: readonly TaskView[];
  setTasks: (tasks: TaskView[]) => void;
}): React.JSX.Element {
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const now = new Date().toISOString();
    const description = fieldString(data, "description").trim();
    props.setTasks([
      {
        id: crypto.randomUUID(),
        title: fieldString(data, "title").trim(),
        ...(description === "" ? {} : { description }),
        status: "TODO",
        generated: false,
        createdAt: now,
        updatedAt: now,
      },
      ...props.tasks,
    ]);
    form.reset();
  };
  const update = (id: string, status: TaskView["status"]): void => {
    props.setTasks(
      props.tasks.map((task) =>
        task.id === id ? { ...task, status, updatedAt: new Date().toISOString() } : task,
      ),
    );
  };
  return (
    <>
      <PageHeading
        eyebrow="Temporary tasks"
        title="Turn knowledge into action"
        description="Create and update tasks while exploring. Guest tasks are never persisted."
      />
      <form
        className="mb-6 grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 md:grid-cols-[1fr_1.4fr_auto]"
        onSubmit={submit}
      >
        <input className={inputClass} name="title" placeholder="Task title" required />
        <input className={inputClass} name="description" placeholder="Description (optional)" />
        <button className={primaryButton}>Add task</button>
      </form>
      {props.tasks.length === 0 ? (
        <PanelState>No temporary tasks yet.</PanelState>
      ) : (
        <section className="space-y-3">
          {props.tasks.map((task) => (
            <article
              className="flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:flex-row sm:items-center sm:justify-between"
              key={task.id}
            >
              <div>
                <h3
                  className={
                    task.status === "COMPLETED" ? "font-semibold line-through" : "font-semibold"
                  }
                >
                  {task.title}
                </h3>
                {task.description && (
                  <p className="mt-1 text-sm text-[var(--muted)]">{task.description}</p>
                )}
              </div>
              <select
                aria-label={`Status for ${task.title}`}
                className={`${inputClass} sm:w-44`}
                onChange={(event) => update(task.id, event.target.value as TaskView["status"])}
                value={task.status}
              >
                <option value="TODO">To do</option>
                <option value="IN_PROGRESS">In progress</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELED">Canceled</option>
              </select>
            </article>
          ))}
        </section>
      )}
    </>
  );
}

function GuestSearchPanel(props: { analysis: GuestAnalysis }): React.JSX.Element {
  const [query, setQuery] = useState("");
  const normalized = query.trim().toLocaleLowerCase("en-US");
  const results = useMemo(() => {
    if (normalized === "") return [];
    const concepts: SearchResultView[] = props.analysis.nodes
      .filter((node) =>
        [node.name, node.description ?? ""].some((value) =>
          value.toLocaleLowerCase("en-US").includes(normalized),
        ),
      )
      .map((node) => ({
        id: `concept:${node.id}`,
        kind: "CONCEPT",
        title: node.name,
        excerpt: node.description ?? `${node.sourceCount} source-backed references`,
        conceptId: node.id,
      }));
    const messages = props.analysis.messages.filter((message) =>
      [message.title, message.excerpt].some((value) =>
        value.toLocaleLowerCase("en-US").includes(normalized),
      ),
    );
    return [...concepts, ...messages].slice(0, 50);
  }, [normalized, props.analysis.messages, props.analysis.nodes]);
  return (
    <>
      <PageHeading
        eyebrow="Temporary search"
        title="Find concepts and source messages"
        description="Search the knowledge held in this tab without sending another request."
      />
      <input
        aria-label="Search guest knowledge"
        className={inputClass}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search temporary knowledge"
        value={query}
      />
      <section className="mt-6 space-y-3">
        {normalized === "" ? (
          <PanelState>Enter a term to search temporary concepts and source messages.</PanelState>
        ) : results.length === 0 ? (
          <PanelState>No matching concepts or messages.</PanelState>
        ) : (
          results.map((result) => {
            const content = (
              <>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">{result.title}</h3>
                  <span className="text-xs font-bold text-[var(--accent)]">{result.kind}</span>
                </div>
                <p className="mt-2 line-clamp-3 text-sm leading-6 text-[var(--muted)]">
                  {result.excerpt}
                </p>
              </>
            );
            return result.conceptId ? (
              <Link
                className="block rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
                key={result.id}
                to={`/guest/concepts/${encodeURIComponent(result.conceptId)}`}
              >
                {content}
              </Link>
            ) : (
              <article
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
                key={result.id}
              >
                {content}
              </article>
            );
          })
        )}
      </section>
    </>
  );
}

export function GuestApp(): React.JSX.Element {
  const location = useLocation();
  const [workspaceName, setWorkspaceName] = useState("Guest workspace");
  const [spaceName, setSpaceName] = useState("Temporary knowledge space");
  const [analysis, setAnalysis] = useState<GuestAnalysis>(emptyAnalysis);
  const [lastImport, setLastImport] = useState<GuestImportView>();
  const [notes, setNotes] = useState<NoteView[]>([]);
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const conceptMatch = /^\/guest\/concepts\/(.+)$/u.exec(location.pathname);
  const conceptId =
    conceptMatch?.[1] === undefined ? undefined : decodeURIComponent(conceptMatch[1]);
  const section =
    conceptId === undefined ? (location.pathname.split("/")[2] ?? "knowledge") : undefined;

  const onImported = (result: GuestImportView): void => {
    setLastImport(result);
    setAnalysis((current) => ({
      nodes: mergeById(current.nodes, result.analysis.nodes),
      concepts: mergeById(current.concepts, result.analysis.concepts),
      suggestions: mergeById(current.suggestions, result.analysis.suggestions),
      messages: mergeById(current.messages, result.analysis.messages),
    }));
  };

  return (
    <div className="min-h-screen bg-[var(--canvas)]">
      <GuestHeader />
      <div className="mx-auto grid max-w-[1500px] lg:grid-cols-[255px_minmax(0,1fr)]">
        <aside className="border-b border-[var(--line)] bg-[var(--surface)] p-4 lg:min-h-[calc(100vh-65px)] lg:border-b-0 lg:border-r lg:p-6">
          <p className="text-xs text-[var(--muted)]">{workspaceName}</p>
          <h1 className="mt-1 font-semibold">{spaceName}</h1>
          <nav
            aria-label="Guest knowledge space"
            className="mt-5 flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-1"
          >
            {sections.map(([path, label]) => (
              <NavLink
                className={({ isActive }) =>
                  `block shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--muted)] hover:bg-white"}`
                }
                key={path}
                to={`/guest/${path}`}
              >
                {label}
                {path === "inbox" && analysis.suggestions.length > 0
                  ? ` · ${analysis.suggestions.length}`
                  : ""}
              </NavLink>
            ))}
          </nav>
          <div className="mt-7 hidden border-t border-[var(--line)] pt-5 text-xs leading-6 text-[var(--muted)] lg:block">
            <p>{analysis.nodes.length} temporary concepts</p>
            <p>{notes.length} temporary notes</p>
            <p>{tasks.filter((task) => task.status !== "COMPLETED").length} open tasks</p>
          </div>
        </aside>
        <main className="min-w-0 p-4 sm:p-6 lg:p-10">
          <GuestNotice />
          {conceptId !== undefined ? (
            <GuestConceptPanel concept={analysis.concepts.find((item) => item.id === conceptId)} />
          ) : section === "ask" ? (
            <GuestAskPanel analysis={analysis} />
          ) : section === "decisions" ? (
            <GuestDecisionsPanel analysis={analysis} />
          ) : section === "import" ? (
            <GuestImportPanel lastImport={lastImport} onImported={onImported} />
          ) : section === "inbox" ? (
            <GuestInboxPanel
              onReview={(id) =>
                setAnalysis((current) => ({
                  ...current,
                  suggestions: current.suggestions.filter((item) => item.id !== id),
                }))
              }
              suggestions={analysis.suggestions}
            />
          ) : section === "learning" ? (
            <GuestLearningPanel analysis={analysis} />
          ) : section === "notes" ? (
            <GuestNotesPanel notes={notes} setNotes={setNotes} />
          ) : section === "tasks" ? (
            <GuestTasksPanel setTasks={setTasks} tasks={tasks} />
          ) : section === "search" ? (
            <GuestSearchPanel analysis={analysis} />
          ) : (
            <GuestKnowledgePanel
              analysis={analysis}
              setSpaceName={setSpaceName}
              setWorkspaceName={setWorkspaceName}
              spaceName={spaceName}
              workspaceName={workspaceName}
            />
          )}
        </main>
      </div>
    </div>
  );
}
