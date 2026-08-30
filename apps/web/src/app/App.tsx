import { Navigate, Route, Routes } from "react-router-dom";

const concepts = [
  { name: "Authentication", sources: 5, state: "growing" },
  { name: "JWT", sources: 3, state: "reviewed" },
  { name: "OAuth", sources: 2, state: "review" },
];

function FoundationShell(): React.JSX.Element {
  return (
    <main className="min-h-screen bg-[var(--canvas)] text-[var(--ink)]">
      <header className="border-b border-[var(--line)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-[var(--accent)] text-sm font-bold text-white shadow-sm">
              KW
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight">Knowledge Weave</p>
              <p className="text-xs text-[var(--muted)]">Source-backed personal memory</p>
            </div>
          </div>
          <span className="rounded-full border border-[var(--line)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--muted)]">
            Foundation ready
          </span>
        </div>
      </header>

      <section className="mx-auto grid max-w-7xl gap-6 px-6 py-10 lg:grid-cols-[280px_1fr]">
        <aside className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
          <div className="mb-6">
            <p className="eyebrow">Knowledge space</p>
            <h1 className="mt-2 text-xl font-semibold tracking-tight">Backend Engineering</h1>
          </div>
          <nav aria-label="Knowledge tree" className="space-y-1 text-sm">
            <p className="tree-row font-medium">Security</p>
            <p className="tree-row ml-4 bg-[var(--accent-soft)] font-medium text-[var(--accent-dark)]">
              Authentication
            </p>
            <p className="tree-row ml-8">JWT</p>
            <p className="tree-row ml-8">OAuth</p>
            <p className="tree-row ml-4">Authorization</p>
            <p className="tree-row">Caching</p>
            <p className="tree-row ml-4">Redis</p>
          </nav>
        </aside>

        <div className="space-y-6">
          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7 shadow-[var(--shadow)]">
            <p className="eyebrow">Phase 0 · working surface</p>
            <div className="mt-3 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <h2 className="text-3xl font-semibold tracking-[-0.035em]">
                  Your knowledge, not your providers.
                </h2>
                <p className="mt-3 max-w-2xl leading-7 text-[var(--muted)]">
                  Conversations remain evidence. Concepts become an evolving graph with clear
                  sources and human review.
                </p>
              </div>
              <button className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--accent-dark)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:ring-offset-2">
                Import knowledge
              </button>
            </div>
          </section>

          <section aria-labelledby="concepts-heading" className="grid gap-4 md:grid-cols-3">
            <h2 id="concepts-heading" className="sr-only">
              Concept snapshot
            </h2>
            {concepts.map((concept) => (
              <article
                key={concept.name}
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">{concept.name}</h3>
                  <span className="size-2 rounded-full bg-[var(--signal)]" aria-hidden="true" />
                </div>
                <p className="mt-6 text-2xl font-semibold tabular-nums">{concept.sources}</p>
                <p className="mt-1 text-xs uppercase tracking-[0.16em] text-[var(--muted)]">
                  linked sources
                </p>
              </article>
            ))}
          </section>
        </div>
      </section>
    </main>
  );
}

export function App(): React.JSX.Element {
  return (
    <Routes>
      <Route path="/" element={<FoundationShell />} />
      <Route path="*" element={<Navigate replace to="/" />} />
    </Routes>
  );
}
