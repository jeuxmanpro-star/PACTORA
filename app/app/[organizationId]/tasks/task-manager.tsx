"use client";

import { useMemo, useState, type FormEvent } from "react";
import { calendarDateKey, getCalendarMonthDays, taskDueDateKey } from "@/lib/task-calendar";

type Task = {
  id: string; title: string; description: string | null;
  priority: "low" | "normal" | "high";
  status: "open" | "in_progress" | "completed" | "cancelled";
  due_at: string | null; created_at: string; updated_at: string; completed_at: string | null;
  created_by: string | null; assigned_to: string | null; source_workflow_id: string | null;
};
type Member = { userId: string; role: string; name: string };
type Event = { id: string; task_id: string; actor_user_id: string | null; event_type: string; old_values: Record<string, unknown>; new_values: Record<string, unknown>; created_at: string };
type TaskComment = { id: string; task_id: string; author_user_id: string; author_name: string; body: string; created_at: string };
const statusLabels: Record<Task["status"], string> = { open: "À faire", in_progress: "En cours", completed: "Terminée", cancelled: "Annulée" };
const priorityLabels: Record<Task["priority"], string> = { low: "Basse", normal: "Normale", high: "Haute" };
const eventLabels: Record<string, string> = { created: "Tâche créée", updated: "Informations modifiées", status_changed: "Statut modifié", assigned: "Tâche affectée", unassigned: "Affectation retirée", deadline_changed: "Échéance modifiée" };
const dateValue = (value: string | null) => taskDueDateKey(value) ?? "";
const dueLabel = (value: string | null) => {
  const key = taskDueDateKey(value);
  if (!key) return "Sans échéance";
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day, 12).toLocaleDateString("fr-FR");
};

export function TaskManager({ organizationId, initialTasks, members, canEdit }: {
  organizationId: string; initialTasks: Task[]; members: Member[]; canEdit: boolean;
}) {
  const [tasks, setTasks] = useState(initialTasks);
  const [events, setEvents] = useState<Event[]>([]);
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentSavingId, setCommentSavingId] = useState("");
  const [filter, setFilter] = useState<"all" | Task["status"] | "overdue">("all");
  const [view, setView] = useState<"list" | "board" | "calendar">("list");
  const [calendarMonth, setCalendarMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(() => calendarDateKey(new Date()));
  const [draggedTaskId, setDraggedTaskId] = useState("");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [savingId, setSavingId] = useState("");
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState({ title: "", description: "", priority: "normal" as Task["priority"], dueDate: "", assignedTo: "" });
  const [edits, setEdits] = useState<Record<string, { title: string; description: string; priority: Task["priority"]; dueDate: string; assignedTo: string }>>({});

  const filtered = useMemo(() => tasks.filter(task =>
    (filter === "all" || (filter === "overdue"
      ? task.status !== "completed" && task.status !== "cancelled" && Boolean(task.due_at) && new Date(task.due_at as string).getTime() < Date.now()
      : task.status === filter))
    && (task.title + " " + (task.description ?? "")).toLocaleLowerCase("fr").includes(search.toLocaleLowerCase("fr"))
  ), [tasks, filter, search]);
  const counts = useMemo(() => ({
    all: tasks.length, open: tasks.filter(t => t.status === "open").length,
    in_progress: tasks.filter(t => t.status === "in_progress").length,
    completed: tasks.filter(t => t.status === "completed").length,
    overdue: tasks.filter(t => t.status !== "completed" && t.status !== "cancelled" && t.due_at && new Date(t.due_at).getTime() < Date.now()).length,
  }), [tasks]);
  const calendarDays = useMemo(() => getCalendarMonthDays(calendarMonth), [calendarMonth]);
  const tasksByCalendarDate = useMemo(() => {
    const grouped = new Map<string, Task[]>();
    for (const task of filtered) {
      const key = taskDueDateKey(task.due_at);
      if (!key) continue;
      grouped.set(key, [...(grouped.get(key) ?? []), task]);
    }
    return grouped;
  }, [filtered]);
  const selectedDayTasks = tasksByCalendarDate.get(selectedCalendarDate) ?? [];
  const undatedTaskCount = filtered.filter(task => !task.due_at).length;
  const todayCalendarDate = calendarDateKey(new Date());

  async function request(path: string, method: "POST" | "PATCH", body: Record<string, unknown>) {
    const response = await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Opération impossible.");
    return data;
  }

  async function refreshEvents() {
    const response = await fetch("/api/organizations/" + organizationId + "/tasks", { cache: "no-store" });
    const data = await response.json();
    if (response.ok) { setEvents(data.events ?? []); setComments(data.comments ?? []); }
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreating(true); setError(""); setNotice("");
    try {
      const data = await request("/api/organizations/" + organizationId + "/tasks", "POST", draft);
      setTasks(current => [data.task as Task, ...current]);
      setDraft({ title: "", description: "", priority: "normal", dueDate: "", assignedTo: "" });
      setNotice("Tâche créée et ajoutée au suivi.");
      void refreshEvents();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Création impossible."); }
    finally { setCreating(false); }
  }

  async function addComment(taskId: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = (commentDrafts[taskId] ?? "").trim();
    if (!body || commentSavingId) return;
    setCommentSavingId(taskId); setError(""); setNotice("");
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/tasks/" + taskId + "/comments", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ body }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Commentaire impossible à publier.");
      setComments(current => [...current, data.comment as TaskComment]);
      setCommentDrafts(current => ({ ...current, [taskId]: "" }));
      setNotice("Commentaire ajouté à la tâche.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Commentaire impossible à publier."); }
    finally { setCommentSavingId(""); }
  }

  function beginEdit(task: Task) {
    setEditingId(task.id);
    setEdits(current => ({ ...current, [task.id]: {
      title: task.title, description: task.description ?? "", priority: task.priority,
      dueDate: dateValue(task.due_at), assignedTo: task.assigned_to ?? "",
    }}));
  }

  async function updateTask(taskId: string, patch: Record<string, unknown>) {
    if (savingId) return;
    setSavingId(taskId); setError(""); setNotice("");
    try {
      const data = await request("/api/organizations/" + organizationId + "/tasks", "PATCH", { taskId, ...patch });
      setTasks(current => current.map(task => task.id === taskId ? data.task as Task : task));
      setEditingId("");
      setNotice("Tâche mise à jour.");
      void refreshEvents();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Modification impossible."); }
    finally { setSavingId(""); }
  }

  const memberName = (id: string | null) => members.find(member => member.userId === id)?.name ?? "Non affectée";
  const taskEvents = (taskId: string) => events.filter(event => event.task_id === taskId).slice(0, 8);

  return <div className="space-y-6">
    {canEdit ? <section className="workspace-section space-y-4">
      <div className="workspace-section-heading"><div><p className="eyebrow">NOUVELLE ACTION</p><h2>Créer une tâche</h2><p className="mt-1 text-sm text-[var(--muted)]">Attribuez-la immédiatement ou laissez-la sans responsable.</p></div></div>
      <form onSubmit={createTask} className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1 text-sm md:col-span-2">Intitulé
          <input required minLength={2} maxLength={180} value={draft.title} onChange={e => setDraft(v => ({ ...v, title: e.target.value }))} placeholder="Ex. Préparer le dossier client" />
        </label>
        <label className="grid gap-1 text-sm md:col-span-2">Description
          <textarea rows={2} maxLength={2000} value={draft.description} onChange={e => setDraft(v => ({ ...v, description: e.target.value }))} placeholder="Précisions, livrable attendu, contexte…" />
        </label>
        <label className="grid gap-1 text-sm">Responsable
          <select value={draft.assignedTo} onChange={e => setDraft(v => ({ ...v, assignedTo: e.target.value }))}>
            <option value="">Non affectée</option>{members.map(member => <option key={member.userId} value={member.userId}>{member.name} · {member.role}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm">Priorité
          <select value={draft.priority} onChange={e => setDraft(v => ({ ...v, priority: e.target.value as Task["priority"] }))}>
            <option value="low">Basse</option><option value="normal">Normale</option><option value="high">Haute</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm">Échéance
          <input type="date" value={draft.dueDate} onChange={e => setDraft(v => ({ ...v, dueDate: e.target.value }))} />
        </label>
        <div className="flex items-end"><button className="button-primary" type="submit" disabled={creating}>{creating ? "Création…" : "＋ Créer la tâche"}</button></div>
      </form>
    </section> : null}

    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {[["Total", counts.all],["À faire", counts.open],["En cours", counts.in_progress],["Terminées", counts.completed],["En retard", counts.overdue]].map(([label, value]) =>
        <article key={label} className="file-card p-4"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p></article>
      )}
    </section>

    <section className="workspace-section space-y-4">
      <div className="workspace-section-heading"><div><p className="eyebrow">PILOTAGE</p><h2>Tableau des tâches</h2><p className="mt-1 text-xs text-[var(--muted)]">Jusqu’à 200 tâches récentes, y compris celles générées par les automatisations.</p></div><span>{filtered.length} résultat(s)</span></div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="group" aria-label="Mode d’affichage">
          <button type="button" className={view === "list" ? "button-primary" : "quiet-button"} aria-pressed={view === "list"} onClick={() => setView("list")}>Liste</button>
          <button type="button" className={view === "board" ? "button-primary" : "quiet-button"} aria-pressed={view === "board"} onClick={() => setView("board")}>Tableau Kanban</button>
          <button type="button" className={view === "calendar" ? "button-primary" : "quiet-button"} aria-pressed={view === "calendar"} onClick={() => setView("calendar")}>Calendrier</button>
        </div>
        <span className="text-xs text-[var(--muted)]">Les changements de statut sont enregistrés immédiatement.</span>
      </div>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <input aria-label="Rechercher une tâche" value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher une tâche…" className="md:max-w-sm" />
        <div className="flex flex-wrap gap-2">
          {(["all","open","in_progress","completed","cancelled","overdue"] as const).map(value =>
            <button key={value} type="button" className={filter === value ? "button-primary" : "quiet-button"} onClick={() => setFilter(value)}>
              {value === "all" ? "Toutes" : value === "open" ? "À faire" : value === "in_progress" ? "En cours" : value === "completed" ? "Terminées" : value === "cancelled" ? "Annulées" : "En retard"}
            </button>
          )}
        </div>
      </div>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {notice ? <p className="text-sm text-[var(--muted)]" role="status">{notice}</p> : null}
      {view === "board" ? <div className="grid gap-3 xl:grid-cols-4" aria-label="Tableau Kanban des tâches">
        {(["open","in_progress","completed","cancelled"] as const).map(status => {
          const columnTasks = filtered.filter(task => task.status === status);
          return <section key={status}
            className={"min-h-64 rounded-xl border border-[var(--line)] p-3 " + (draggedTaskId ? "bg-[var(--surface)]" : "")}
            onDragOver={event => event.preventDefault()}
            onDrop={event => { event.preventDefault(); const id = draggedTaskId || event.dataTransfer.getData("text/plain"); if (id) void updateTask(id, { status }); setDraggedTaskId(""); }}
            aria-label={statusLabels[status]}>
            <header className="mb-3 flex items-center justify-between gap-2">
              <h3 className="font-semibold">{statusLabels[status]}</h3>
              <span className="rounded-full border border-[var(--line)] px-2 py-0.5 text-xs tabular-nums">{columnTasks.length}</span>
            </header>
            <div className="space-y-2">
              {columnTasks.map(task => <article key={task.id}
                draggable={canEdit && !savingId}
                onDragStart={event => { setDraggedTaskId(task.id); event.dataTransfer.setData("text/plain", task.id); event.dataTransfer.effectAllowed = "move"; }}
                onDragEnd={() => setDraggedTaskId("")}
                className={"file-card space-y-2 p-3 " + (draggedTaskId === task.id ? "opacity-50" : "")}
                aria-label={task.title}>
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm font-semibold">{task.title}</h4>
                  <span className="shrink-0 rounded-full border border-[var(--line)] px-2 py-0.5 text-[11px]">{priorityLabels[task.priority]}</span>
                </div>
                {task.description ? <p className="line-clamp-3 text-xs text-[var(--muted)]">{task.description}</p> : null}
                <p className="text-xs text-[var(--muted)]">Responsable : {memberName(task.assigned_to)}</p>
                <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2">
                  <span className="text-xs text-[var(--muted)]">{dueLabel(task.due_at)}</span>
                  <select aria-label={"Déplacer " + task.title} disabled={!canEdit || savingId === task.id}
                    value={task.status} onChange={event => void updateTask(task.id, { status: event.target.value })}>
                    <option value="open">À faire</option><option value="in_progress">En cours</option><option value="completed">Terminée</option><option value="cancelled">Annulée</option>
                  </select>
                </div>
                {task.source_workflow_id ? <span className="text-[11px] text-[var(--muted)]">Générée par automatisation</span> : null}
              </article>)}
              {!columnTasks.length ? <p className="rounded-lg border border-dashed border-[var(--line)] p-4 text-center text-xs text-[var(--muted)]">Déposez une tâche ici</p> : null}
            </div>
          </section>;
        })}
      </div> : view === "calendar" ? <div className="space-y-4">
        <section className="rounded-2xl border border-[var(--line)] p-3 sm:p-4" aria-label="Calendrier des échéances">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div><p className="eyebrow">AGENDA DE L’ÉQUIPE</p><h3 className="text-lg font-semibold capitalize">{calendarMonth.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</h3></div>
            <div className="flex items-center gap-2">
              <button type="button" className="quiet-button" onClick={() => { const next = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1); setCalendarMonth(next); setSelectedCalendarDate(calendarDateKey(next)); }} aria-label="Mois précédent">←</button>
              <button type="button" className="quiet-button" onClick={() => { const now = new Date(); setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setSelectedCalendarDate(calendarDateKey(now)); }}>Aujourd’hui</button>
              <button type="button" className="quiet-button" onClick={() => { const next = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1); setCalendarMonth(next); setSelectedCalendarDate(calendarDateKey(next)); }} aria-label="Mois suivant">→</button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[var(--muted)] sm:gap-2">{["Lun","Mar","Mer","Jeu","Ven","Sam","Dim"].map(day => <span key={day} className="py-2">{day}</span>)}</div>
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {calendarDays.map(day => {
              const key = calendarDateKey(day);
              const dayTasks = tasksByCalendarDate.get(key) ?? [];
              const inMonth = day.getMonth() === calendarMonth.getMonth();
              const selected = key === selectedCalendarDate;
              return <button key={key} type="button" onClick={() => setSelectedCalendarDate(key)} aria-pressed={selected} aria-current={key === todayCalendarDate ? "date" : undefined} aria-label={day.toLocaleDateString("fr-FR", { dateStyle: "full" }) + ", " + dayTasks.length + " tâche(s)"}
                className={"min-h-20 overflow-hidden rounded-lg border p-1.5 text-left transition-colors sm:min-h-24 sm:p-2 " + (selected ? "border-[#7428F7] bg-[#7428F7]/10" : "border-[var(--line)] hover:border-[#7428F7]") + (inMonth ? "" : " opacity-45")}>
                <span className={"block text-xs font-semibold tabular-nums " + (selected ? "text-[#7428F7]" : "")}>{day.getDate()}</span>
                <span className="mt-1 block space-y-1">{dayTasks.slice(0, 2).map(task => <span key={task.id} className={"block truncate rounded px-1 py-0.5 text-[10px] " + (task.status === "completed" ? "bg-emerald-500/10 text-emerald-700" : task.priority === "high" ? "bg-rose-500/10 text-rose-700" : "bg-[var(--surface)] text-[var(--muted)]")}>{task.title}</span>)}{dayTasks.length > 2 ? <span className="block text-[10px] text-[var(--muted)]">+{dayTasks.length - 2} autres</span> : null}</span>
              </button>;
            })}
          </div>
          <p className="mt-3 text-xs text-[var(--muted)]">{undatedTaskCount} tâche(s) sans échéance ne figurent pas dans le calendrier.</p>
        </section>
        <section className="workspace-section space-y-3" aria-live="polite">
          <div className="workspace-section-heading"><div><p className="eyebrow">PROGRAMME DU JOUR</p><h3>{new Date(selectedCalendarDate + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</h3></div><span>{selectedDayTasks.length} tâche(s)</span></div>
          {selectedDayTasks.length ? selectedDayTasks.map(task => <article key={task.id} className="file-card flex flex-wrap items-center justify-between gap-3 p-3"><div className="min-w-0"><h4 className="font-semibold">{task.title}</h4><p className="mt-1 text-xs text-[var(--muted)]">{statusLabels[task.status]} · Priorité {priorityLabels[task.priority]} · {memberName(task.assigned_to)}</p>{task.description ? <p className="mt-1 text-sm text-[var(--muted)]">{task.description}</p> : null}</div><span className="rounded-full border border-[var(--line)] px-2 py-1 text-xs">{dueLabel(task.due_at)}</span></article>) : <div className="workspace-empty"><h4>Aucune échéance ce jour-là.</h4><p>Sélectionnez une autre date ou créez une tâche avec une échéance.</p></div>}
        </section>
      </div> : filtered.length ? <div className="space-y-3">
        {filtered.map(task => {
          const isOverdue = task.status !== "completed" && task.status !== "cancelled" && task.due_at && new Date(task.due_at).getTime() < Date.now();
          const edit = edits[task.id];
          return <article key={task.id} className="file-card space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{task.title}</h3>
                <span className="rounded-full border border-[var(--line)] px-2 py-1 text-xs">{priorityLabels[task.priority]}</span>
                {isOverdue ? <span className="rounded-full border border-[var(--danger)] px-2 py-1 text-xs text-[var(--danger)]">En retard</span> : null}
                {task.source_workflow_id ? <span className="rounded-full border border-[var(--line)] px-2 py-1 text-xs">Automatisation</span> : null}
              </div>
              {task.description ? <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--muted)]">{task.description}</p> : null}
              </div>
              {canEdit ? <button type="button" className="quiet-button" onClick={() => editingId === task.id ? setEditingId("") : beginEdit(task)}>{editingId === task.id ? "Fermer" : "Modifier"}</button> : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[var(--muted)]">
              <span>Responsable : <strong>{memberName(task.assigned_to)}</strong></span>
              <span>Échéance : <strong className={isOverdue ? "text-[var(--danger)]" : ""}>{dueLabel(task.due_at)}</strong></span>
              <span>Créée le {new Date(task.created_at).toLocaleDateString("fr-FR")}</span>
              {task.completed_at ? <span>Terminée le {new Date(task.completed_at).toLocaleDateString("fr-FR")}</span> : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
              <label className="flex items-center gap-2 text-sm">Statut
                <select aria-label={"Statut de " + task.title} disabled={!canEdit || savingId === task.id} value={task.status}
                  onChange={e => void updateTask(task.id, { status: e.target.value })}>
                  <option value="open">À faire</option><option value="in_progress">En cours</option><option value="completed">Terminée</option><option value="cancelled">Annulée</option>
                </select>
              </label>
              <span className="text-xs text-[var(--muted)]">Mis à jour le {new Date(task.updated_at).toLocaleDateString("fr-FR")}</span>
            </div>
            {editingId === task.id && edit ? <div className="grid gap-3 border-t border-[var(--line)] pt-3 md:grid-cols-2">
              <label className="grid gap-1 text-sm md:col-span-2">Intitulé
                <input value={edit.title} maxLength={180} onChange={e => setEdits(v => ({ ...v, [task.id]: { ...edit, title: e.target.value } }))} />
              </label>
              <label className="grid gap-1 text-sm md:col-span-2">Description
                <textarea rows={2} maxLength={2000} value={edit.description} onChange={e => setEdits(v => ({ ...v, [task.id]: { ...edit, description: e.target.value } }))} />
              </label>
              <label className="grid gap-1 text-sm">Responsable
                <select value={edit.assignedTo} onChange={e => setEdits(v => ({ ...v, [task.id]: { ...edit, assignedTo: e.target.value } }))}>
                  <option value="">Non affectée</option>{members.map(member => <option key={member.userId} value={member.userId}>{member.name}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm">Priorité
                <select value={edit.priority} onChange={e => setEdits(v => ({ ...v, [task.id]: { ...edit, priority: e.target.value as Task["priority"] } }))}>
                  <option value="low">Basse</option><option value="normal">Normale</option><option value="high">Haute</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">Échéance
                <input type="date" value={edit.dueDate} onChange={e => setEdits(v => ({ ...v, [task.id]: { ...edit, dueDate: e.target.value } }))} />
              </label>
              <div className="flex items-end gap-2">
                <button type="button" className="button-primary" disabled={savingId === task.id} onClick={() => void updateTask(task.id, { ...edit })}>{savingId === task.id ? "Enregistrement…" : "Enregistrer"}</button>
                <button type="button" className="quiet-button" onClick={() => setEditingId("")}>Annuler</button>
              </div>
            </div> : null}
            <details onToggle={event => { if ((event.currentTarget as HTMLDetailsElement).open && events.length === 0) void refreshEvents(); }}>
              <summary className="cursor-pointer text-xs text-[var(--muted)]">Historique et discussion</summary>
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <section>
                  <h4 className="mb-2 text-xs font-semibold">Activité</h4>
                  <ol className="space-y-2 border-l border-[var(--line)] pl-4">
                    {taskEvents(task.id).length ? taskEvents(task.id).map(item => <li key={item.id} className="text-xs">
                      <strong>{eventLabels[item.event_type] ?? item.event_type}</strong>
                      <span className="ml-2 text-[var(--muted)]">{new Date(item.created_at).toLocaleString("fr-FR")}</span>
                    </li>) : <li className="text-xs text-[var(--muted)]">Aucun événement chargé pour cette tâche.</li>}
                  </ol>
                </section>
                <section>
                  <h4 className="mb-2 text-xs font-semibold">Commentaires ({comments.filter(item => item.task_id === task.id).length})</h4>
                  <div className="max-h-52 space-y-3 overflow-y-auto">
                    {comments.filter(item => item.task_id === task.id).map(item => <article key={item.id} className="rounded-lg border border-[var(--line)] p-3">
                      <div className="flex flex-wrap justify-between gap-2 text-xs"><strong>{item.author_name}</strong><time className="text-[var(--muted)]">{new Date(item.created_at).toLocaleString("fr-FR")}</time></div>
                      <p className="mt-2 whitespace-pre-wrap text-sm">{item.body}</p>
                    </article>)}
                    {!comments.some(item => item.task_id === task.id) ? <p className="text-xs text-[var(--muted)]">Aucun commentaire pour le moment.</p> : null}
                  </div>
                  {canEdit ? <form className="mt-3 grid gap-2" onSubmit={event => void addComment(task.id, event)}>
                    <label className="grid gap-1 text-xs">Ajouter un commentaire
                      <textarea rows={2} maxLength={4000} value={commentDrafts[task.id] ?? ""} onChange={event => setCommentDrafts(current => ({ ...current, [task.id]: event.target.value }))} placeholder="Échangez avec l’équipe…" />
                    </label>
                    <button type="submit" className="quiet-button justify-self-start" disabled={commentSavingId === task.id || !(commentDrafts[task.id] ?? "").trim()}>{commentSavingId === task.id ? "Publication…" : "Publier"}</button>
                  </form> : null}
                </section>
              </div>
              <ol className="mt-3 space-y-2 border-l border-[var(--line)] pl-4">
                {taskEvents(task.id).length ? taskEvents(task.id).map(item => <li key={item.id} className="text-xs">
                  <strong>{eventLabels[item.event_type] ?? item.event_type}</strong>
                  <span className="ml-2 text-[var(--muted)]">{new Date(item.created_at).toLocaleString("fr-FR")}</span>
                </li>) : <li className="text-xs text-[var(--muted)]">Aucun événement chargé pour cette tâche.</li>}
              </ol>
            </details>
          </article>;
        })}
      </div> : <div className="workspace-empty"><h3>{tasks.length ? "Aucune tâche dans ce filtre." : "Aucune tâche pour le moment."}</h3><p>{tasks.length ? "Changez le filtre ou la recherche." : "Créez une tâche ou ajoutez une action « Créer une tâche » à une automatisation."}</p></div>}
    </section>
  </div>;
}
