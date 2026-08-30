import { Navigate, Route, Routes } from "react-router-dom";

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
            Import pipeline ready
          </span>
        </div>
      </header>

      <section className="mx-auto grid max-w-7xl gap-6 px-6 py-10 lg:grid-cols-[280px_1fr]">
        <aside className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]">
          <div className="mb-6">
            <p className="eyebrow">Knowledge space</p>
            <h1 className="mt-2 text-xl font-semibold tracking-tight">Nothing imported yet</h1>
          </div>
          <div className="rounded-xl border border-dashed border-[var(--line)] bg-white/60 p-4 text-sm leading-6 text-[var(--muted)]">
            The knowledge tree will appear after imported conversations have been analyzed and
            reviewed.
          </div>
        </aside>

        <div className="space-y-6">
          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-7 shadow-[var(--shadow)]">
            <p className="eyebrow">Phase 2 · normalized sources</p>
            <div className="mt-3">
              <div>
                <h2 className="text-3xl font-semibold tracking-[-0.035em]">
                  Ready for source conversations.
                </h2>
                <p className="mt-3 max-w-2xl leading-7 text-[var(--muted)]">
                  Imported messages keep their provider, order, and source identity. No concepts are
                  shown until a later analysis phase generates them from real conversation content.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)]">
            <div className="flex items-start gap-4">
              <span
                className="mt-1 size-2.5 shrink-0 rounded-full bg-[var(--signal)]"
                aria-hidden="true"
              />
              <div>
                <h2 className="font-semibold">No generated knowledge</h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                  This empty state is intentional. Names, categories, and relationships will come
                  from the knowledge engine—not from examples embedded in the interface.
                </p>
              </div>
            </div>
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
