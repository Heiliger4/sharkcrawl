// Shared, live app data: the project list (for the sidebar) and service health.
import { useEffect, useState } from "react";
import { api, Health, Project, User } from "./api";

// The signed-in user, for pages that show admin-only controls.
let me: User | null = null;
export const setMe = (u: User | null) => void (me = u);
export const getMe = () => me;
export const isAdmin = () => me?.role === "admin";

type State = { projects: Project[]; health: Health | null; loaded: boolean };
let state: State = { projects: [], health: null, loaded: false };
const subs = new Set<(s: State) => void>();
const emit = () => subs.forEach((fn) => fn(state));

export async function refreshProjects() {
  try {
    // Read first, then copy the state: copying before the wait would drop changes made meanwhile.
    const projects = await api<Project[]>("/api/tables");
    state = { ...state, projects, loaded: true };
  } catch {
    state = { ...state, loaded: true };
  }
  emit();
}

export async function refreshHealth() {
  try {
    const health = await api<Health>("/api/health");
    state = { ...state, health };
  } catch {
    state = { ...state, health: null };
  }
  emit();
}

export function useStore() {
  const [s, set] = useState(state);
  useEffect(() => {
    subs.add(set);
    return () => void subs.delete(set);
  }, []);
  return s;
}
