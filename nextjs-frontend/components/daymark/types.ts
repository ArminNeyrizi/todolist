export const colors = ["blue", "violet", "orange", "green", "pink"] as const;
export type ProjectColor = (typeof colors)[number];
export type Priority = 1 | 2 | 3 | 4;
export type Project = { id: string; name: string; color: ProjectColor };
export type Task = {
  id: string;
  title: string;
  description: string;
  due_date: string | null;
  priority: Priority;
  project_id: string | null;
  completed: boolean;
  completed_at: string | null;
};
export type Workspace = { tasks: Task[]; projects: Project[] };
export type TaskInput = Omit<Task, "id" | "completed_at">;
export type View = "today" | "inbox" | "upcoming" | "completed" | "all" | `project:${string}` | `date:${string}`;
export const STORAGE_KEY = "daymark-workspace-v1";

export function dateKey(date: Date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function dateFromKey(key: string) {
  return new Date(`${key}T12:00:00`);
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function matchesView(task: Task, view: View, today: string): boolean {
  if (view === "completed") return task.completed;
  if (view === "today") return task.due_date === today || (!task.completed && !!task.due_date && task.due_date < today);
  if (view === "inbox") return task.project_id === null;
  if (view === "upcoming") return !!task.due_date && task.due_date > today;
  if (view.startsWith("project:")) return task.project_id === view.slice(8);
  if (view.startsWith("date:")) return task.due_date === view.slice(5);
  return true;
}

export function seedWorkspace(now: Date): Workspace {
  const today = dateKey(now);
  const future = dateKey(addDays(now, 1));
  const projects: Project[] = [
    { id: "sample-studio", name: "Studio", color: "blue" },
    { id: "sample-personal", name: "Personal", color: "green" },
    { id: "sample-learning", name: "Learning", color: "violet" },
  ];
  const make = (id: string, title: string, description: string, priority: Priority, project_id: string | null, due_date: string | null, completed = false): Task => ({
    id, title, description, priority, project_id, due_date, completed,
    completed_at: completed ? now.toISOString() : null
  });
  return {
    projects,
    tasks: [
      make("sample-1", "Review the weekly priorities", "Choose the three outcomes that matter most.", 1, "sample-studio", today),
      make("sample-2", "Draft the project roadmap", "Outline the milestones and next steps.", 2, "sample-studio", today),
      make("sample-3", "Read a chapter", "Make a few notes as you go.", 3, "sample-learning", today),
      make("sample-4", "Take a walk outside", "", 4, "sample-personal", today),
      make("sample-5", "Clear the inbox", "", 4, null, today, true),
      make("sample-6", "Plan the morning", "", 4, null, today, true),
      make("sample-7", "Prepare for tomorrow", "", 2, "sample-personal", future),
      make("sample-8", "Collect new project ideas", "", 4, null, null),
    ],
  };
}

export function isWorkspace(value: unknown): value is Workspace {
  if (!value || typeof value !== "object") return false;
  const ws = value as Workspace;
  return Array.isArray(ws.tasks) && Array.isArray(ws.projects) &&
    ws.tasks.every(t => t && typeof t.id === "string" && typeof t.title === "string" && typeof t.description === "string" && typeof t.completed === "boolean" &&
      [1, 2, 3, 4].includes(t.priority) && (t.due_date === null || /^\d{4}-\d{2}-\d{2}$/.test(t.due_date)) &&
      (t.project_id === null || typeof t.project_id === "string") && (t.completed_at === null || typeof t.completed_at === "string")) &&
    ws.projects.every(p => p && typeof p.id === "string" && typeof p.name === "string" && colors.includes(p.color));
}
