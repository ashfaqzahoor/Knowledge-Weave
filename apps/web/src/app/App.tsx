import type {
  AuthResponse,
  ConceptDetailView,
  ConversationDetailView,
  FileImportView,
  InboxSuggestionView,
  KnowledgeOverview,
  KnowledgeSearchResponseView,
  KnowledgeSpaceSummary,
  NoteView,
  SearchSourceView,
  TaskView,
  UrlImportView,
  WorkspaceSummary,
} from "@conversation-knowledge/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactNode, useState } from "react";
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { ApiRequestError, apiRequest, messageFromError } from "../lib/api";
import { flattenKnowledgeTree } from "../lib/knowledge-tree";
import { GuestApp } from "./GuestApp";
import { ConflictsPanel } from "./ConflictsPanel";
import { LearningPanel } from "./LearningPanel";
import { AskPanel } from "./AskPanel";
import { DecisionsPanel } from "./DecisionsPanel";

const inputClass =
  "w-full rounded-xl border border-[var(--line-strong)] bg-white px-3.5 py-3 text-sm outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";
const primaryButton =
  "rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--accent-dark)] disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton =
  "rounded-xl border border-[var(--line-strong)] bg-white px-4 py-2.5 text-sm font-semibold transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50";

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

function useCurrentUser() {
  return useQuery({
    queryKey: ["current-user"],
    queryFn: () => apiRequest<AuthResponse>("/api/v1/auth/me"),
    retry: false,
  });
}

function Brand(): React.JSX.Element {
  return (
    <Link className="flex items-center gap-3" to="/">
      <span className="grid size-10 place-items-center rounded-xl bg-[var(--accent)] text-sm font-bold text-white">
        KW
      </span>
      <span>
        <span className="block text-sm font-semibold">Knowledge Weave</span>
        <span className="block text-xs text-[var(--muted)]">Your source-backed memory</span>
      </span>
    </Link>
  );
}

function FullPageState({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <main className="grid min-h-screen place-items-center bg-[var(--canvas)] p-6">
      <p className="text-sm text-[var(--muted)]">{children}</p>
    </main>
  );
}

function PanelState({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--line-strong)] bg-white/50 p-6 text-sm leading-6 text-[var(--muted)]">
      {children}
    </div>
  );
}

function ImportDeltaRows({
  result,
}: {
  result: FileImportView | UrlImportView;
}): React.JSX.Element {
  return (
    <>
      <div className="flex justify-between gap-3">
        <dt>New messages</dt>
        <dd className="font-semibold">{result.newMessageCount}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt>Updated messages</dt>
        <dd className="font-semibold">{result.changedMessageCount}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt>Unchanged messages</dt>
        <dd className="font-semibold">{result.unchangedMessageCount}</dd>
      </div>
      <div className="flex justify-between gap-3">
        <dt>Removed messages</dt>
        <dd className="font-semibold">{result.removedMessageCount}</dd>
      </div>
    </>
  );
}

function importResultLabel(result: FileImportView | UrlImportView): string {
  const hasChanges =
    result.newMessageCount + result.changedMessageCount + result.removedMessageCount > 0;
  if (result.reused && !hasChanges) return "No changes found";
  if (
    result.status === "PENDING" ||
    result.status === "FETCHING" ||
    result.status === "PARSING" ||
    result.status === "ANALYZING"
  ) {
    return "Import in progress";
  }
  return "Import complete";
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

function AuthPage({ mode }: { mode: "login" | "register" }): React.JSX.Element {
  const [error, setError] = useState<string>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (body: { email: string; password: string; displayName?: string }) =>
      apiRequest<AuthResponse>(`/api/v1/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async (response) => {
      queryClient.setQueryData(["current-user"], response);
      await navigate("/app", { replace: true });
    },
    onError: (reason) => setError(messageFromError(reason)),
  });
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const displayName = fieldString(data, "displayName").trim();
    mutation.mutate({
      email: fieldString(data, "email"),
      password: fieldString(data, "password"),
      ...(displayName ? { displayName } : {}),
    });
  };

  return (
    <main className="grid min-h-screen bg-[var(--canvas)] lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-[var(--ink)] p-12 text-white lg:flex">
        <Brand />
        <div className="max-w-xl">
          <p className="eyebrow !text-[var(--accent-light)]">Personal knowledge, with evidence</p>
          <h1 className="mt-5 text-5xl font-semibold leading-[1.05] tracking-[-0.045em]">
            Turn conversations into knowledge you can trust.
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-8 text-white/65">
            Concepts, relationships, and source messages stay connected, so every idea keeps its
            origin.
          </p>
        </div>
        <p className="text-sm text-white/45">Local-first workspace · Private by design</p>
      </section>
      <section className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="mb-10 lg:hidden">
            <Brand />
          </div>
          <p className="eyebrow">{mode === "login" ? "Welcome back" : "Create your account"}</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.035em]">
            {mode === "login" ? "Sign in to your workspace" : "Start your knowledge workspace"}
          </h2>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
            {mode === "login"
              ? "Continue where you left off."
              : "Your structure will be generated from your own conversations."}
          </p>
          <form className="mt-8 space-y-4" onSubmit={submit}>
            {mode === "register" && (
              <label className="block text-sm font-medium">
                Display name
                <input className={`${inputClass} mt-2`} name="displayName" autoComplete="name" />
              </label>
            )}
            <label className="block text-sm font-medium">
              Email
              <input
                className={`${inputClass} mt-2`}
                name="email"
                type="email"
                autoComplete="email"
                required
              />
            </label>
            <label className="block text-sm font-medium">
              Password
              <input
                className={`${inputClass} mt-2`}
                name="password"
                type="password"
                minLength={12}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
              />
              {mode === "register" && (
                <span className="mt-1 block text-xs font-normal text-[var(--muted)]">
                  Use at least 12 characters.
                </span>
              )}
            </label>
            {error && (
              <p className="rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
                {error}
              </p>
            )}
            <button className={`${primaryButton} w-full`} disabled={mutation.isPending}>
              {mutation.isPending
                ? "Please wait…"
                : mode === "login"
                  ? "Sign in"
                  : "Create account"}
            </button>
          </form>
          <p className="mt-6 text-center text-sm text-[var(--muted)]">
            {mode === "login" ? "New here?" : "Already have an account?"}{" "}
            <Link
              className="font-semibold text-[var(--accent)]"
              to={mode === "login" ? "/register" : "/login"}
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </Link>
          </p>
          <div className="my-5 flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            <span className="h-px flex-1 bg-[var(--line)]" />
            Or
            <span className="h-px flex-1 bg-[var(--line)]" />
          </div>
          <Link className={`${secondaryButton} block w-full text-center`} to="/guest/knowledge">
            Continue without signing in
          </Link>
          <p className="mt-2 text-center text-xs leading-5 text-[var(--muted)]">
            Guest work stays only in the current tab and is cleared when it closes or refreshes.
          </p>
        </div>
      </section>
    </main>
  );
}

function RequireAuth({ children }: { children: ReactNode }): React.JSX.Element {
  const current = useCurrentUser();
  const location = useLocation();
  if (current.isPending) return <FullPageState>Opening your workspace…</FullPageState>;
  if (current.error instanceof ApiRequestError && current.error.status === 401) {
    return <Navigate replace state={{ from: location.pathname }} to="/login" />;
  }
  if (!current.data) return <FullPageState>{messageFromError(current.error)}</FullPageState>;
  return <>{children}</>;
}

function EntryRoute(): React.JSX.Element {
  const current = useCurrentUser();
  if (current.isPending) return <FullPageState>Opening Knowledge Weave…</FullPageState>;
  if (current.data) return <Navigate replace to="/app" />;
  if (current.error instanceof ApiRequestError && current.error.status === 401) {
    return <Navigate replace to="/guest/knowledge" />;
  }
  return <FullPageState>{messageFromError(current.error)}</FullPageState>;
}

function AppHeader(): React.JSX.Element {
  const current = useCurrentUser();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const logout = useMutation({
    mutationFn: () => apiRequest<void>("/api/v1/auth/logout", { method: "POST" }),
    onSuccess: async () => {
      queryClient.clear();
      await navigate("/guest/knowledge", { replace: true });
    },
  });
  return (
    <header className="border-b border-[var(--line)] bg-[var(--surface)]">
      <div className="mx-auto flex max-w-[1500px] items-center justify-between px-4 py-3 sm:px-6">
        <Brand />
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-[var(--muted)] sm:block">
            {current.data?.user.displayName ?? current.data?.user.email}
          </span>
          <button
            className={secondaryButton}
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}

function ResourceForm(props: {
  label: string;
  submitLabel: string;
  pending: boolean;
  error?: string;
  onSubmit: (value: { name: string; description?: string }) => void;
}): React.JSX.Element {
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const description = fieldString(data, "description").trim();
    props.onSubmit({
      name: fieldString(data, "name"),
      ...(description ? { description } : {}),
    });
  };
  return (
    <form className="space-y-4" onSubmit={submit}>
      <label className="block text-sm font-medium">
        {props.label}
        <input className={`${inputClass} mt-2`} name="name" maxLength={160} required />
      </label>
      <label className="block text-sm font-medium">
        Description <span className="font-normal text-[var(--muted)]">(optional)</span>
        <textarea className={`${inputClass} mt-2 min-h-24 resize-y`} name="description" />
      </label>
      {props.error && <p className="text-sm text-[var(--danger)]">{props.error}</p>}
      <button className={primaryButton} disabled={props.pending}>
        {props.pending ? "Creating…" : props.submitLabel}
      </button>
    </form>
  );
}

function WorkspaceHome(): React.JSX.Element {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const workspaces = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => apiRequest<WorkspaceSummary[]>("/api/v1/workspaces"),
  });
  const create = useMutation({
    mutationFn: (body: { name: string; description?: string }) =>
      apiRequest<WorkspaceSummary>("/api/v1/workspaces", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async (workspace) => {
      await queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      await navigate(`/app/workspaces/${workspace.id}`);
    },
  });
  return (
    <div className="min-h-screen bg-[var(--canvas)]">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <PageHeading
          eyebrow="Workspace"
          title="Choose where your knowledge lives"
          description="Workspaces keep separate collections and their knowledge spaces organized."
        />
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <section className="space-y-3">
            {workspaces.isPending && <PanelState>Loading workspaces…</PanelState>}
            {workspaces.data?.map((workspace) => (
              <Link
                className="block rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] transition hover:border-[var(--accent)]"
                key={workspace.id}
                to={`/app/workspaces/${workspace.id}`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-semibold">{workspace.name}</h2>
                    <p className="mt-2 text-sm text-[var(--muted)]">
                      {workspace.description ?? "No description yet."}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
                    {workspace.knowledgeSpaceCount} spaces
                  </span>
                </div>
              </Link>
            ))}
            {workspaces.data?.length === 0 && (
              <PanelState>No workspace yet. Create your first one here.</PanelState>
            )}
          </section>
          <section className="h-fit rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)]">
            <h2 className="text-lg font-semibold">New workspace</h2>
            <p className="mb-5 mt-2 text-sm text-[var(--muted)]">
              Give this collection a name you will recognize.
            </p>
            <ResourceForm
              error={create.error ? messageFromError(create.error) : undefined}
              label="Workspace name"
              onSubmit={(value) => create.mutate(value)}
              pending={create.isPending}
              submitLabel="Create workspace"
            />
          </section>
        </div>
      </main>
    </div>
  );
}

function SpaceHome(): React.JSX.Element {
  const { workspaceId = "" } = useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const workspaces = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => apiRequest<WorkspaceSummary[]>("/api/v1/workspaces"),
  });
  const spaces = useQuery({
    queryKey: ["spaces", workspaceId],
    queryFn: () =>
      apiRequest<KnowledgeSpaceSummary[]>(`/api/v1/workspaces/${workspaceId}/knowledge-spaces`),
  });
  const create = useMutation({
    mutationFn: (body: { name: string; description?: string }) =>
      apiRequest<KnowledgeSpaceSummary>(`/api/v1/workspaces/${workspaceId}/knowledge-spaces`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async (space) => {
      await queryClient.invalidateQueries({ queryKey: ["spaces", workspaceId] });
      await navigate(`/app/workspaces/${workspaceId}/spaces/${space.id}/knowledge`);
    },
  });
  const workspace = workspaces.data?.find((item) => item.id === workspaceId);
  return (
    <div className="min-h-screen bg-[var(--canvas)]">
      <AppHeader />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
        <Link className="text-sm font-semibold text-[var(--accent)]" to="/app">
          ← All workspaces
        </Link>
        <div className="mt-7">
          <PageHeading
            eyebrow="Knowledge spaces"
            title={workspace?.name ?? "Workspace"}
            description="Each space develops its own concepts and relationships from its assigned conversations."
          />
        </div>
        <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
          <section className="grid content-start gap-3 sm:grid-cols-2">
            {spaces.isPending && <PanelState>Loading knowledge spaces…</PanelState>}
            {spaces.data?.map((space) => (
              <Link
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] transition hover:border-[var(--accent)]"
                key={space.id}
                to={`/app/workspaces/${workspaceId}/spaces/${space.id}/knowledge`}
              >
                <h2 className="font-semibold">{space.name}</h2>
                <p className="mt-2 min-h-12 text-sm text-[var(--muted)]">
                  {space.description ?? "No description yet."}
                </p>
                <div className="mt-5 flex gap-4 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]">
                  <span>{space.conceptCount} concepts</span>
                  <span>{space.pendingSuggestionCount} in inbox</span>
                </div>
              </Link>
            ))}
            {spaces.data?.length === 0 && (
              <PanelState>No knowledge space yet. Create one to begin.</PanelState>
            )}
          </section>
          <section className="h-fit rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow)]">
            <h2 className="text-lg font-semibold">New knowledge space</h2>
            <p className="mb-5 mt-2 text-sm text-[var(--muted)]">
              Its contents and hierarchy will come from your source data.
            </p>
            <ResourceForm
              error={create.error ? messageFromError(create.error) : undefined}
              label="Knowledge space name"
              onSubmit={(value) => create.mutate(value)}
              pending={create.isPending}
              submitLabel="Create knowledge space"
            />
          </section>
        </div>
      </main>
    </div>
  );
}

const sections = [
  ["knowledge", "Knowledge"],
  ["ask", "Ask"],
  ["decisions", "Decisions"],
  ["import", "Import"],
  ["inbox", "Inbox"],
  ["conflicts", "Conflicts"],
  ["learning", "Learning"],
  ["notes", "Notes"],
  ["tasks", "Tasks"],
  ["search", "Search"],
] as const;

function KnowledgeApp(): React.JSX.Element {
  const {
    workspaceId = "",
    spaceId = "",
    section = "knowledge",
    conceptId,
    conversationId,
  } = useParams();
  const workspaces = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => apiRequest<WorkspaceSummary[]>("/api/v1/workspaces"),
  });
  const spaces = useQuery({
    queryKey: ["spaces", workspaceId],
    queryFn: () =>
      apiRequest<KnowledgeSpaceSummary[]>(`/api/v1/workspaces/${workspaceId}/knowledge-spaces`),
  });
  const overview = useQuery({
    queryKey: ["overview", spaceId],
    queryFn: () => apiRequest<KnowledgeOverview>(`/api/v1/knowledge-spaces/${spaceId}/overview`),
  });
  const workspace = workspaces.data?.find((item) => item.id === workspaceId);
  const space = spaces.data?.find((item) => item.id === spaceId) ?? overview.data?.space;
  const rootPath = `/app/workspaces/${workspaceId}/spaces/${spaceId}`;
  return (
    <div className="min-h-screen bg-[var(--canvas)]">
      <AppHeader />
      <div className="mx-auto grid max-w-[1500px] lg:grid-cols-[255px_minmax(0,1fr)]">
        <aside className="border-b border-[var(--line)] bg-[var(--surface)] p-4 lg:min-h-[calc(100vh-65px)] lg:border-b-0 lg:border-r lg:p-6">
          <Link
            className="text-xs font-semibold text-[var(--accent)]"
            to={`/app/workspaces/${workspaceId}`}
          >
            ← Knowledge spaces
          </Link>
          <div className="mt-5">
            <p className="text-xs text-[var(--muted)]">{workspace?.name ?? "Workspace"}</p>
            <h1 className="mt-1 font-semibold">{space?.name ?? "Knowledge space"}</h1>
          </div>
          <nav
            className="mt-5 flex gap-1 overflow-x-auto pb-1 lg:block lg:space-y-1"
            aria-label="Knowledge space"
          >
            {sections.map(([path, label]) => (
              <NavLink
                className={({ isActive }) =>
                  `block shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--muted)] hover:bg-white"}`
                }
                key={path}
                to={`${rootPath}/${path}`}
              >
                {label}
                {path === "inbox" && (overview.data?.space.pendingSuggestionCount ?? 0) > 0
                  ? ` · ${overview.data?.space.pendingSuggestionCount}`
                  : path === "conflicts" && (overview.data?.openConflictCount ?? 0) > 0
                    ? ` · ${overview.data?.openConflictCount}`
                    : ""}
              </NavLink>
            ))}
          </nav>
          {overview.data && (
            <div className="mt-7 hidden border-t border-[var(--line)] pt-5 text-xs leading-6 text-[var(--muted)] lg:block">
              <p>{overview.data.nodes.length} concepts</p>
              <p>{overview.data.noteCount} notes</p>
              <p>{overview.data.openTaskCount} open tasks</p>
              <p>{overview.data.openConflictCount} potential conflicts</p>
            </div>
          )}
        </aside>
        <main className="min-w-0 p-4 sm:p-6 lg:p-10">
          {overview.isError ? (
            <PanelState>{messageFromError(overview.error)}</PanelState>
          ) : conversationId ? (
            <ConversationPanel
              conversationId={conversationId}
              spaceId={spaceId}
              workspaceId={workspaceId}
            />
          ) : conceptId ? (
            <ConceptPanel conceptId={conceptId} rootPath={rootPath} spaceId={spaceId} />
          ) : section === "ask" ? (
            <AskPanel spaceId={spaceId} rootPath={rootPath} />
          ) : section === "decisions" ? (
            <DecisionsPanel rootPath={rootPath} spaceId={spaceId} />
          ) : section === "inbox" ? (
            <InboxPanel spaceId={spaceId} />
          ) : section === "conflicts" ? (
            <ConflictsPanel spaceId={spaceId} rootPath={rootPath} />
          ) : section === "learning" ? (
            <LearningPanel spaceId={spaceId} rootPath={rootPath} />
          ) : section === "import" ? (
            <ImportPanel spaceId={spaceId} workspaceId={workspaceId} />
          ) : section === "notes" ? (
            <NotesPanel spaceId={spaceId} />
          ) : section === "tasks" ? (
            <TasksPanel spaceId={spaceId} />
          ) : section === "search" ? (
            <SearchPanel spaceId={spaceId} workspaceId={workspaceId} />
          ) : (
            <KnowledgePanel
              overview={overview.data}
              pending={overview.isPending}
              rootPath={rootPath}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function ImportPanel(props: { spaceId: string; workspaceId: string }): React.JSX.Element {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File>();
  const [provider, setProvider] = useState<"CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER">("OTHER");
  const [sharedUrl, setSharedUrl] = useState("");
  const refreshKnowledge = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["overview", props.spaceId] }),
      queryClient.invalidateQueries({ queryKey: ["inbox", props.spaceId] }),
      queryClient.invalidateQueries({ queryKey: ["spaces", props.workspaceId] }),
    ]);
  };
  const mutation = useMutation({
    mutationFn: async (selected: File) =>
      apiRequest<FileImportView>(`/api/v1/knowledge-spaces/${props.spaceId}/imports/file`, {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "x-file-name": encodeURIComponent(selected.name),
          "x-file-media-type": selected.type || "application/octet-stream",
          "x-conversation-provider": provider,
        },
        body: selected,
      }),
    onSuccess: refreshKnowledge,
  });
  const urlMutation = useMutation({
    mutationFn: (url: string) =>
      apiRequest<UrlImportView>(`/api/v1/knowledge-spaces/${props.spaceId}/imports/url`, {
        method: "POST",
        body: JSON.stringify({ url }),
      }),
    onSuccess: refreshKnowledge,
  });
  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    setFile(event.target.files?.[0]);
    mutation.reset();
    urlMutation.reset();
  };
  const importedProviderName =
    urlMutation.data?.provider === "CLAUDE"
      ? "Claude"
      : urlMutation.data?.provider === "GEMINI"
        ? "Gemini"
        : "ChatGPT";
  return (
    <>
      <PageHeading
        eyebrow="Conversation import"
        title="Import conversation knowledge"
        description="Bring in a public ChatGPT, Claude, or Gemini conversation link, or upload a conversation file. The content is analyzed and kept linked to its source."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:p-7">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              urlMutation.mutate(sharedUrl.trim());
            }}
          >
            <label className="block text-sm font-semibold" htmlFor="shared-conversation-url">
              ChatGPT, Claude, or Gemini shared link
            </label>
            <p className="mt-1.5 text-sm leading-6 text-[var(--muted)]">
              Paste a public ChatGPT, Claude, or Gemini share link. Private, revoked, or deleted
              links cannot be read.
            </p>
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              <input
                autoComplete="off"
                className={inputClass}
                id="shared-conversation-url"
                inputMode="url"
                onChange={(event) => {
                  setSharedUrl(event.target.value);
                  urlMutation.reset();
                  mutation.reset();
                }}
                placeholder="https://chatgpt.com/share/… or https://gemini.google.com/share/…"
                required
                type="url"
                value={sharedUrl}
              />
              <button
                className={`${primaryButton} shrink-0`}
                disabled={sharedUrl.trim() === "" || urlMutation.isPending}
              >
                {urlMutation.isPending ? "Importing…" : "Import link"}
              </button>
            </div>
            {urlMutation.isError && (
              <p className="mt-3 rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
                {messageFromError(urlMutation.error)}
              </p>
            )}
          </form>

          <div className="my-7 flex items-center gap-3 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
            <span className="h-px flex-1 bg-[var(--line)]" />
            Or upload a file
            <span className="h-px flex-1 bg-[var(--line)]" />
          </div>

          <label className="block text-sm font-semibold" htmlFor="conversation-file">
            Conversation file
          </label>
          <label
            className="mt-3 flex min-h-48 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--line-strong)] bg-white/60 p-6 text-center transition hover:border-[var(--accent)] hover:bg-white"
            htmlFor="conversation-file"
          >
            <span
              className="grid size-12 place-items-center rounded-full bg-[var(--accent-soft)] text-xl text-[var(--accent)]"
              aria-hidden="true"
            >
              ↑
            </span>
            <span className="mt-4 font-semibold">Choose a file</span>
            <span className="mt-1 text-sm text-[var(--muted)]">
              JSON, Markdown, or TXT · maximum 2 MB
            </span>
            {file && (
              <span className="mt-4 rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm font-medium text-[var(--accent)]">
                {file.name} · {Math.max(1, Math.ceil(file.size / 1024))} KB
              </span>
            )}
          </label>
          <input
            accept=".json,.md,.markdown,.txt,application/json,text/markdown,text/plain"
            className="sr-only"
            id="conversation-file"
            onChange={chooseFile}
            type="file"
          />

          <label className="mt-5 block text-sm font-semibold">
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
            <span className="mt-1.5 block text-xs font-normal leading-5 text-[var(--muted)]">
              Used for Markdown and TXT. JSON keeps the provider declared in its validated data.
            </span>
          </label>

          <button
            className={`${primaryButton} mt-6 w-full sm:w-auto`}
            disabled={file === undefined || mutation.isPending}
            onClick={() => file && mutation.mutate(file)}
          >
            {mutation.isPending ? "Reading and analyzing…" : "Import file"}
          </button>
          {mutation.isError && (
            <p className="mt-4 rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">
              {messageFromError(mutation.error)}
            </p>
          )}
        </section>

        <aside className="space-y-4">
          {urlMutation.data ? (
            <div className="rounded-2xl border border-[var(--accent)] bg-[var(--accent-soft)] p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                {importResultLabel(urlMutation.data)}
              </p>
              <h3 className="mt-2 font-semibold">
                {urlMutation.data.title ?? `${importedProviderName} conversation`}
              </h3>
              <p className="mt-1 text-xs font-semibold text-[var(--muted)]">
                {importedProviderName} shared link
              </p>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt>Messages processed</dt>
                  <dd className="font-semibold">
                    {urlMutation.data.processedMessageCount}/{urlMutation.data.messageCount}
                  </dd>
                </div>
                <ImportDeltaRows result={urlMutation.data} />
                {urlMutation.data.conceptCount !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt>Concepts found</dt>
                    <dd className="font-semibold">{urlMutation.data.conceptCount}</dd>
                  </div>
                )}
                {urlMutation.data.suggestionCount !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt>Needs review</dt>
                    <dd className="font-semibold">{urlMutation.data.suggestionCount}</dd>
                  </div>
                )}
              </dl>
              <a
                className="mt-4 block border-t border-[var(--accent)]/20 pt-4 text-xs font-semibold text-[var(--accent)] underline-offset-4 hover:underline"
                href={urlMutation.data.sourceUrl}
                rel="noreferrer"
                target="_blank"
              >
                Open original shared conversation ↗
              </a>
            </div>
          ) : mutation.data ? (
            <div className="rounded-2xl border border-[var(--accent)] bg-[var(--accent-soft)] p-5">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
                {importResultLabel(mutation.data)}
              </p>
              <h3 className="mt-2 font-semibold">{mutation.data.fileName}</h3>
              <dl className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt>Messages processed</dt>
                  <dd className="font-semibold">
                    {mutation.data.processedMessageCount}/{mutation.data.messageCount}
                  </dd>
                </div>
                <ImportDeltaRows result={mutation.data} />
                {mutation.data.conversationCount !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt>Conversations</dt>
                    <dd className="font-semibold">{mutation.data.conversationCount}</dd>
                  </div>
                )}
                {mutation.data.conceptCount !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt>Concepts found</dt>
                    <dd className="font-semibold">{mutation.data.conceptCount}</dd>
                  </div>
                )}
                {mutation.data.suggestionCount !== undefined && (
                  <div className="flex justify-between gap-3">
                    <dt>Needs review</dt>
                    <dd className="font-semibold">{mutation.data.suggestionCount}</dd>
                  </div>
                )}
              </dl>
              <p className="mt-4 border-t border-[var(--accent)]/20 pt-4 text-xs leading-5 text-[var(--muted)]">
                Status: {mutation.data.status.replaceAll("_", " ").toLowerCase()}
              </p>
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <h3 className="font-semibold">Two safe import paths</h3>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                Public ChatGPT links keep the active conversation branch. Public Claude links keep
                the shared snapshot in message order. In text files, role labels such as User and
                Assistant preserve message turns.
              </p>
            </div>
          )}
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h3 className="font-semibold">Safe by default</h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
              Links are limited to the public ChatGPT and Claude sharing domains and blocked from
              private network addresses. Imported instructions remain inert source material.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}

function KnowledgePanel(props: {
  overview?: KnowledgeOverview;
  pending: boolean;
  rootPath: string;
}): React.JSX.Element {
  return (
    <>
      <PageHeading
        eyebrow="Knowledge tree"
        title="Your generated structure"
        description="Concepts and parent relationships come from source conversations and accepted inbox decisions."
      />
      {props.pending ? (
        <PanelState>Loading knowledge…</PanelState>
      ) : !props.overview || props.overview.nodes.length === 0 ? (
        <PanelState>
          No concepts have been generated for this space yet. Once conversations are imported and
          analyzed, their real concepts will appear here.
        </PanelState>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow)]">
          {flattenKnowledgeTree(props.overview.nodes).map(({ node, depth }) => (
            <Link
              className="flex items-center justify-between gap-4 border-b border-[var(--line)] py-4 pr-4 transition last:border-b-0 hover:bg-white sm:pr-6"
              key={node.id}
              style={{ paddingLeft: `${Math.min(depth, 6) * 24 + 24}px` }}
              to={`${props.rootPath}/concepts/${node.id}`}
            >
              <div className="min-w-0">
                <h3 className="truncate font-medium">{node.name}</h3>
                {node.description && (
                  <p className="mt-1 truncate text-sm text-[var(--muted)]">{node.description}</p>
                )}
              </div>
              <div className="flex shrink-0 gap-4 text-xs text-[var(--muted)]">
                <span>{Math.round(node.confidence * 100)}%</span>
                <span>{node.sourceCount} sources</span>
                <span aria-hidden="true">→</span>
              </div>
            </Link>
          ))}
        </section>
      )}
    </>
  );
}

function ConceptPanel(props: {
  spaceId: string;
  conceptId: string;
  rootPath: string;
}): React.JSX.Element {
  const detail = useQuery({
    queryKey: ["concept", props.spaceId, props.conceptId],
    queryFn: () =>
      apiRequest<ConceptDetailView>(
        `/api/v1/knowledge-spaces/${props.spaceId}/concepts/${props.conceptId}`,
      ),
  });
  if (detail.isPending) return <PanelState>Loading concept and sources…</PanelState>;
  if (!detail.data) return <PanelState>{messageFromError(detail.error)}</PanelState>;
  return (
    <>
      <Link
        className="text-sm font-semibold text-[var(--accent)]"
        to={`${props.rootPath}/knowledge`}
      >
        ← Knowledge tree
      </Link>
      <div className="mt-7">
        <PageHeading
          eyebrow="Concept"
          title={detail.data.name}
          description={detail.data.description ?? "This concept does not have a description yet."}
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <section className="space-y-4">
          <h3 className="text-lg font-semibold">Source messages</h3>
          {detail.data.sources.length === 0 ? (
            <PanelState>No source ranges are linked yet.</PanelState>
          ) : (
            detail.data.sources.map((source) => (
              <article
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
                key={source.id}
              >
                <div className="flex flex-wrap justify-between gap-2 border-b border-[var(--line)] pb-4">
                  <div>
                    <p className="text-xs font-semibold text-[var(--accent)]">{source.provider}</p>
                    <h4 className="mt-1 font-medium">
                      {source.conversationTitle ?? "Untitled conversation"}
                    </h4>
                  </div>
                  <span className="text-xs text-[var(--muted)]">
                    Messages {source.startPosition}–{source.endPosition}
                  </span>
                </div>
                <div className="mt-4 space-y-3">
                  {source.messages.map((message) => (
                    <div
                      className={`rounded-xl p-4 text-sm leading-6 ${message.role === "USER" ? "bg-[var(--accent-soft)]" : "bg-white"}`}
                      key={message.id}
                    >
                      <p className="mb-1 text-[0.68rem] font-bold uppercase tracking-wider text-[var(--muted)]">
                        {message.role}
                      </p>
                      <p className="whitespace-pre-wrap">{message.content}</p>
                    </div>
                  ))}
                </div>
                {safeExternalUrl(source.sourceUrl) && (
                  <a
                    className="mt-4 inline-block text-sm font-semibold text-[var(--accent)]"
                    href={safeExternalUrl(source.sourceUrl)}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Open original source ↗
                  </a>
                )}
              </article>
            ))
          )}
        </section>
        <aside className="space-y-5">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <p className="text-xs text-[var(--muted)]">Confidence</p>
            <p className="mt-1 text-2xl font-semibold">
              {Math.round(detail.data.confidence * 100)}%
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
            <h3 className="font-semibold">Relationships</h3>
            {detail.data.relationships.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--muted)]">No accepted relationships yet.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {detail.data.relationships.map((relationship) => (
                  <li className="text-sm" key={relationship.id}>
                    <Link
                      className="font-medium text-[var(--accent)]"
                      to={`${props.rootPath}/concepts/${relationship.conceptId}`}
                    >
                      {relationship.conceptName}
                    </Link>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">
                      {relationship.direction.toLowerCase()} ·{" "}
                      {relationship.type.replaceAll("_", " ").toLowerCase()}
                    </p>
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

function InboxPanel({ spaceId }: { spaceId: string }): React.JSX.Element {
  const queryClient = useQueryClient();
  const inbox = useQuery({
    queryKey: ["inbox", spaceId],
    queryFn: () => apiRequest<InboxSuggestionView[]>(`/api/v1/knowledge-spaces/${spaceId}/inbox`),
  });
  const review = useMutation({
    mutationFn: (body: { id: string; decision: "ACCEPTED" | "REJECTED" | "IGNORED" }) =>
      apiRequest(`/api/v1/inbox/${body.id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision: body.decision }),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["inbox", spaceId] }),
        queryClient.invalidateQueries({ queryKey: ["overview", spaceId] }),
      ]);
    },
  });
  return (
    <>
      <PageHeading
        eyebrow="Knowledge inbox"
        title="Review proposed changes"
        description="Accept, reject, or ignore generated changes before they alter your knowledge structure."
      />
      {inbox.isPending ? (
        <PanelState>Loading suggestions…</PanelState>
      ) : inbox.data?.length === 0 ? (
        <PanelState>
          Your inbox is clear. New uncertain changes will wait here for review.
        </PanelState>
      ) : (
        <section className="space-y-4">
          {inbox.data?.map((item) => (
            <article
              className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:p-6"
              key={item.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="rounded-full bg-[var(--signal-soft)] px-3 py-1 text-xs font-bold text-[var(--signal-dark)]">
                  {item.type.replaceAll("_", " ")}
                </span>
                <span className="text-sm font-semibold">
                  {Math.round(item.confidence * 100)}% confidence
                </span>
              </div>
              <h3 className="mt-5 text-lg font-semibold">
                {item.subject?.name ?? "Generated knowledge change"}
                {item.candidate ? ` → ${item.candidate.name}` : ""}
              </h3>
              <p className="mt-2 leading-7 text-[var(--muted)]">{item.rationale}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  className={primaryButton}
                  disabled={review.isPending}
                  onClick={() => review.mutate({ id: item.id, decision: "ACCEPTED" })}
                >
                  Accept
                </button>
                <button
                  className={secondaryButton}
                  disabled={review.isPending}
                  onClick={() => review.mutate({ id: item.id, decision: "REJECTED" })}
                >
                  Reject
                </button>
                <button
                  className="px-3 py-2 text-sm font-semibold text-[var(--muted)]"
                  disabled={review.isPending}
                  onClick={() => review.mutate({ id: item.id, decision: "IGNORED" })}
                >
                  Ignore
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

function NotesPanel({ spaceId }: { spaceId: string }): React.JSX.Element {
  const queryClient = useQueryClient();
  const notes = useQuery({
    queryKey: ["notes", spaceId],
    queryFn: () => apiRequest<NoteView[]>(`/api/v1/knowledge-spaces/${spaceId}/notes`),
  });
  const create = useMutation({
    mutationFn: (body: { title?: string; body: string }) =>
      apiRequest<NoteView>(`/api/v1/knowledge-spaces/${spaceId}/notes`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: async () => queryClient.invalidateQueries({ queryKey: ["notes", spaceId] }),
  });
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const title = fieldString(data, "title").trim();
    create.mutate(
      { ...(title ? { title } : {}), body: fieldString(data, "body") },
      { onSuccess: () => form.reset() },
    );
  };
  return (
    <>
      <PageHeading
        eyebrow="Notes"
        title="Add your own context"
        description="Personal notes live beside generated knowledge without being mistaken for source evidence."
      />
      <div className="grid gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
        <form
          className="h-fit space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"
          onSubmit={submit}
        >
          <h3 className="font-semibold">New note</h3>
          <input className={inputClass} name="title" placeholder="Title (optional)" />
          <textarea
            className={`${inputClass} min-h-40 resize-y`}
            name="body"
            placeholder="Write your note"
            required
          />
          <button className={primaryButton} disabled={create.isPending}>
            Save note
          </button>
          {create.isError && (
            <p className="text-sm text-[var(--danger)]">{messageFromError(create.error)}</p>
          )}
        </form>
        <section className="space-y-3">
          {notes.isPending ? (
            <PanelState>Loading notes…</PanelState>
          ) : notes.data?.length === 0 ? (
            <PanelState>No notes yet.</PanelState>
          ) : (
            notes.data?.map((note) => (
              <article
                className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
                key={note.id}
              >
                <h3 className="font-semibold">{note.title ?? "Untitled note"}</h3>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[var(--muted)]">
                  {note.body}
                </p>
                <p className="mt-4 text-xs text-[var(--muted)]">
                  Updated {new Date(note.updatedAt).toLocaleDateString()}
                </p>
              </article>
            ))
          )}
        </section>
      </div>
    </>
  );
}

function TasksPanel({ spaceId }: { spaceId: string }): React.JSX.Element {
  const queryClient = useQueryClient();
  const tasks = useQuery({
    queryKey: ["tasks", spaceId],
    queryFn: () => apiRequest<TaskView[]>(`/api/v1/knowledge-spaces/${spaceId}/tasks`),
  });
  const refresh = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["tasks", spaceId] }),
      queryClient.invalidateQueries({ queryKey: ["overview", spaceId] }),
    ]);
  };
  const create = useMutation({
    mutationFn: (body: { title: string; description?: string }) =>
      apiRequest<TaskView>(`/api/v1/knowledge-spaces/${spaceId}/tasks`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: (body: { id: string; status: TaskView["status"] }) =>
      apiRequest<TaskView>(`/api/v1/tasks/${body.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: body.status }),
      }),
    onSuccess: refresh,
  });
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const description = fieldString(data, "description").trim();
    create.mutate(
      {
        title: fieldString(data, "title"),
        ...(description ? { description } : {}),
      },
      { onSuccess: () => form.reset() },
    );
  };
  return (
    <>
      <PageHeading
        eyebrow="Tasks"
        title="Turn knowledge into action"
        description="Track work attached to this knowledge space, including generated tasks."
      />
      <form
        className="mb-6 grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 md:grid-cols-[1fr_1.4fr_auto]"
        onSubmit={submit}
      >
        <input className={inputClass} name="title" placeholder="Task title" required />
        <input className={inputClass} name="description" placeholder="Description (optional)" />
        <button className={primaryButton} disabled={create.isPending}>
          Add task
        </button>
      </form>
      {tasks.isPending ? (
        <PanelState>Loading tasks…</PanelState>
      ) : tasks.data?.length === 0 ? (
        <PanelState>No tasks yet.</PanelState>
      ) : (
        <section className="space-y-3">
          {tasks.data?.map((task) => (
            <article
              className="flex flex-col gap-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] sm:flex-row sm:items-center sm:justify-between"
              key={task.id}
            >
              <div>
                <h3
                  className={`font-semibold ${task.status === "COMPLETED" ? "text-[var(--muted)] line-through" : ""}`}
                >
                  {task.title}
                </h3>
                {task.description && (
                  <p className="mt-1 text-sm text-[var(--muted)]">{task.description}</p>
                )}
              </div>
              <select
                aria-label={`Status for ${task.title}`}
                className={`${inputClass} w-full sm:w-44`}
                disabled={update.isPending}
                onChange={(event) =>
                  update.mutate({ id: task.id, status: event.target.value as TaskView["status"] })
                }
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

function SearchPanel(props: { spaceId: string; workspaceId: string }): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [mode, setMode] = useState<"TEXT" | "SEMANTIC" | "HYBRID">("HYBRID");
  const [scope, setScope] = useState<"SPACE" | "WORKSPACE">("SPACE");
  const [kind, setKind] = useState<"ALL" | "CONCEPT" | "MESSAGE" | "CONVERSATION">("ALL");
  const [provider, setProvider] = useState<"" | "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER">("");
  const [conversationId, setConversationId] = useState("");
  const sourceQuery = new URLSearchParams({ scope });
  if (provider) sourceQuery.set("provider", provider);
  const sourceOptions = useQuery({
    queryKey: ["search-sources", props.spaceId, scope, provider],
    queryFn: () =>
      apiRequest<SearchSourceView[]>(
        `/api/v1/knowledge-spaces/${props.spaceId}/search/sources?${sourceQuery.toString()}`,
      ),
  });
  const results = useQuery({
    queryKey: ["search", props.spaceId, submitted, mode, scope, kind, provider, conversationId],
    queryFn: () =>
      apiRequest<KnowledgeSearchResponseView>(`/api/v1/knowledge-spaces/${props.spaceId}/search`, {
        method: "POST",
        body: JSON.stringify({
          q: submitted,
          mode,
          scope,
          kind,
          limit: 30,
          ...(provider ? { provider } : {}),
          ...(conversationId ? { conversationId } : {}),
        }),
      }),
    enabled: submitted.length >= 2,
  });
  const clearSourceForChangedScope = (nextScope: "SPACE" | "WORKSPACE"): void => {
    setScope(nextScope);
    setConversationId("");
  };
  const clearSourceForChangedProvider = (
    nextProvider: "" | "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER",
  ): void => {
    setProvider(nextProvider);
    setConversationId("");
  };
  return (
    <>
      <PageHeading
        eyebrow="Search"
        title="Find knowledge and its original evidence"
        description="Combine exact full-text matching with local semantic similarity, then narrow results by scope, source, provider, or result type."
      />
      <form
        className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow)] sm:p-5"
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(query.trim());
        }}
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            aria-label="Search knowledge"
            className={inputClass}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search concepts, source messages, or conversation titles"
            value={query}
          />
          <button className={primaryButton} disabled={query.trim().length < 2}>
            Search
          </button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <label className="text-xs font-semibold text-[var(--muted)]">
            Match
            <select
              className={`${inputClass} mt-1.5`}
              onChange={(event) => setMode(event.target.value as typeof mode)}
              value={mode}
            >
              <option value="HYBRID">Text + meaning</option>
              <option value="TEXT">Text only</option>
              <option value="SEMANTIC">Meaning only</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--muted)]">
            Scope
            <select
              className={`${inputClass} mt-1.5`}
              onChange={(event) => clearSourceForChangedScope(event.target.value as typeof scope)}
              value={scope}
            >
              <option value="SPACE">This knowledge space</option>
              <option value="WORKSPACE">Whole workspace</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--muted)]">
            Result type
            <select
              className={`${inputClass} mt-1.5`}
              onChange={(event) => setKind(event.target.value as typeof kind)}
              value={kind}
            >
              <option value="ALL">Everything</option>
              <option value="CONCEPT">Concepts</option>
              <option value="MESSAGE">Messages</option>
              <option value="CONVERSATION">Conversations</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--muted)]">
            Provider
            <select
              className={`${inputClass} mt-1.5`}
              onChange={(event) =>
                clearSourceForChangedProvider(event.target.value as typeof provider)
              }
              value={provider}
            >
              <option value="">All providers</option>
              <option value="CHATGPT">ChatGPT</option>
              <option value="CLAUDE">Claude</option>
              <option value="GEMINI">Gemini</option>
              <option value="OTHER">Other</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--muted)]">
            Source conversation
            <select
              className={`${inputClass} mt-1.5`}
              disabled={
                sourceOptions.isPending || sourceOptions.isError || sourceOptions.data?.length === 0
              }
              onChange={(event) => setConversationId(event.target.value)}
              value={conversationId}
            >
              <option value="">All sources</option>
              {sourceOptions.data?.map((source) => (
                <option key={source.id} value={source.id}>
                  {scope === "WORKSPACE" ? `${source.knowledgeSpaceName} · ` : ""}
                  {source.title} · {source.provider}
                </option>
              ))}
            </select>
          </label>
        </div>
        {sourceOptions.isError && (
          <p className="mt-3 text-xs text-[var(--danger)]">
            Source filters are temporarily unavailable. Other search filters still work.
          </p>
        )}
      </form>
      {submitted && results.data && (
        <p className="mt-5 text-sm text-[var(--muted)]">
          {results.data.results.length} result{results.data.results.length === 1 ? "" : "s"} for “
          {results.data.query}”
        </p>
      )}
      <section className="mt-6 space-y-3">
        {results.isFetching ? (
          <PanelState>Searching…</PanelState>
        ) : results.isError ? (
          <PanelState>{messageFromError(results.error)}</PanelState>
        ) : submitted && results.data?.results.length === 0 ? (
          <PanelState>No matching concepts, messages, or conversations.</PanelState>
        ) : (
          results.data?.results.map((result) => {
            const content = (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-semibold">{result.title}</h3>
                  <div className="flex flex-wrap gap-2 text-[0.68rem] font-bold uppercase tracking-wider">
                    <span className="text-[var(--accent)]">{result.kind}</span>
                    <span className="text-[var(--muted)]">{result.matchType}</span>
                    {result.provider && (
                      <span className="text-[var(--muted)]">{result.provider}</span>
                    )}
                  </div>
                </div>
                <p className="mt-2 line-clamp-3 text-sm leading-6 text-[var(--muted)]">
                  {result.excerpt}
                </p>
                <div className="mt-3 flex flex-wrap gap-3 text-xs text-[var(--muted)]">
                  {scope === "WORKSPACE" && <span>{result.knowledgeSpaceName}</span>}
                  {result.messagePosition !== undefined && (
                    <span>Message {result.messagePosition}</span>
                  )}
                  <span>{Math.round(result.score * 100)}% relevance</span>
                </div>
              </>
            );
            return result.conceptId ? (
              <Link
                className="block rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] hover:border-[var(--accent)]"
                key={result.id}
                to={`/app/workspaces/${props.workspaceId}/spaces/${result.knowledgeSpaceId}/concepts/${result.conceptId}`}
              >
                {content}
              </Link>
            ) : result.conversationId ? (
              <Link
                className="block rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow)] hover:border-[var(--accent)]"
                key={result.id}
                to={`/app/workspaces/${props.workspaceId}/spaces/${result.knowledgeSpaceId}/conversations/${result.conversationId}${result.messagePosition === undefined ? "" : `?position=${result.messagePosition}`}`}
              >
                {content}
              </Link>
            ) : null;
          })
        )}
      </section>
    </>
  );
}

function ConversationPanel(props: {
  spaceId: string;
  conversationId: string;
  workspaceId: string;
}): React.JSX.Element {
  const [searchParams] = useSearchParams();
  const positionValue = searchParams.get("position");
  const focusPosition = positionValue === null ? undefined : Number(positionValue);
  const query = new URLSearchParams();
  if (focusPosition !== undefined && Number.isInteger(focusPosition) && focusPosition >= 0) {
    query.set("position", String(focusPosition));
  }
  const detail = useQuery({
    queryKey: ["conversation", props.spaceId, props.conversationId, focusPosition],
    queryFn: () =>
      apiRequest<ConversationDetailView>(
        `/api/v1/knowledge-spaces/${props.spaceId}/conversations/${props.conversationId}${query.size === 0 ? "" : `?${query.toString()}`}`,
      ),
  });
  if (detail.isPending) return <PanelState>Loading source conversation…</PanelState>;
  if (!detail.data) return <PanelState>{messageFromError(detail.error)}</PanelState>;
  return (
    <>
      <Link
        className="text-sm font-semibold text-[var(--accent)]"
        to={`/app/workspaces/${props.workspaceId}/spaces/${props.spaceId}/search`}
      >
        ← Search
      </Link>
      <div className="mt-7">
        <PageHeading
          eyebrow={`${detail.data.provider} source`}
          title={detail.data.title ?? "Untitled conversation"}
          description={`Showing ${detail.data.messages.length} of ${detail.data.messageCount} messages${detail.data.focusPosition === undefined ? "." : ` around message ${detail.data.focusPosition}.`}`}
        />
      </div>
      <section className="space-y-3">
        {detail.data.messages.map((message) => {
          const focused = message.position === detail.data.focusPosition;
          return (
            <article
              className={`rounded-2xl border p-5 shadow-[var(--shadow)] ${focused ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--line)] bg-[var(--surface)]"}`}
              key={message.id}
            >
              <div className="flex items-center justify-between gap-3 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                <span>{message.role}</span>
                <span>Message {message.position}</span>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm leading-7">{message.content}</p>
            </article>
          );
        })}
      </section>
      {safeExternalUrl(detail.data.sourceUrl) && (
        <a
          className="mt-6 inline-block text-sm font-semibold text-[var(--accent)]"
          href={safeExternalUrl(detail.data.sourceUrl)}
          rel="noreferrer"
          target="_blank"
        >
          Open original shared conversation ↗
        </a>
      )}
    </>
  );
}

export function App(): React.JSX.Element {
  return (
    <Routes>
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/register" element={<AuthPage mode="register" />} />
      <Route path="/guest/*" element={<GuestApp />} />
      <Route
        path="/app"
        element={
          <RequireAuth>
            <WorkspaceHome />
          </RequireAuth>
        }
      />
      <Route
        path="/app/workspaces/:workspaceId"
        element={
          <RequireAuth>
            <SpaceHome />
          </RequireAuth>
        }
      />
      <Route
        path="/app/workspaces/:workspaceId/spaces/:spaceId/:section"
        element={
          <RequireAuth>
            <KnowledgeApp />
          </RequireAuth>
        }
      />
      <Route
        path="/app/workspaces/:workspaceId/spaces/:spaceId/concepts/:conceptId"
        element={
          <RequireAuth>
            <KnowledgeApp />
          </RequireAuth>
        }
      />
      <Route
        path="/app/workspaces/:workspaceId/spaces/:spaceId/conversations/:conversationId"
        element={
          <RequireAuth>
            <KnowledgeApp />
          </RequireAuth>
        }
      />
      <Route path="/" element={<EntryRoute />} />
      <Route path="*" element={<Navigate replace to="/" />} />
    </Routes>
  );
}
