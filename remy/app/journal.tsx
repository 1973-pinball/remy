"use client";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import { Brand } from "@/components/brand";
import {
  Sun,
  Utensils,
  Footprints,
  MessageCircle,
  Plus,
  Settings,
  Plug,
  Sparkles,
  CalendarDays,
  Upload,
  Pencil,
  Bookmark,
  ShieldCheck,
  Leaf,
  Info,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  RefreshCw,
  MoreHorizontal,
  Trash2,
  LogOut,
} from "lucide-react";
import {
  SidebarProvider,
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarFooter,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  MealDialog,
  DayDialog,
  TrainingDialog,
  ImportDialog,
  etlFields,
  type SaveRecord,
} from "./forms";
import { TrainingView, ConnectionsView, SettingsView } from "./secondary-views";
import { HistoricalNutritionTable, HistoricalSummaryNotice } from "./historical-nutrition";
import { TodayOverview } from "./today-overview";
import { JournalSectionBoundary } from "./journal-section-boundary";
import { MealPhoto } from "./meal-photo";
import { COACH_TARGETS } from "@/lib/coach-context";
import { boundedJournalDate, journalDateAfterRollover, journalDestination, type JournalView, type JournalUtility } from "@/lib/journal-navigation";
import layout from "./journal-layout.module.css";
import { ownedDeviceDrafts, claimUnassignedDeviceDrafts, deviceDraftReview, type DeviceDraftReview, type DeviceDraftText } from "@/lib/device-drafts";
import { nextMealSuggestion } from "@/lib/next-meal";
import {
  summarize,
  ofKind,
  localDate,
  addDays,
  round,
  type Entry,
  type Meal,
  type Workout,
  type Day,
} from "@/lib/domain";
import { sampleEntries } from "@/lib/fixtures";
import { insights, type InsightItem } from "@/lib/insights";
const loadingSection = () => <div className="card journal-loading" role="status"><LoaderCircle size={20} className="animate-spin" /> Loading your view…</div>;
const NutritionTrends = dynamic(() => import("./nutrition-trends").then(module => module.NutritionTrends), { loading: loadingSection });
const HistoryExertion = dynamic(() => import("./history-exertion").then(module => module.HistoryExertion), { loading: loadingSection });
const CoachView = dynamic(() => import("./coach").then(module => module.CoachView), { loading: loadingSection });
const LogFoodDialog = dynamic(() => import("./log-food").then(module => module.LogFoodDialog), { loading: loadingSection });
const LogFoodComposer = dynamic(() => import("./log-food").then(module => module.LogFoodComposer), { loading: loadingSection });
type View = JournalView;
const nav = [
  ["Today", Sun],
  ["History", CalendarDays],
] as const;
const value = (n: number | null | undefined, unit = "") =>
  n == null ? "—" : `${Math.round(n).toLocaleString()}${unit}`;
const number = (n: number | null | undefined, unit = "") =>
  n == null ? "—" : `${round(n).toLocaleString()}${unit}`;
const preferredScroll = (): ScrollBehavior =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
const reviewFoodEstimates = "Review the saved meals for this date. Propose corrections that fill missing calories, regular flex, run fuel, and detailed ETL amounts using the ingredients and portions in each saved entry. Estimate identifiable amounts, use zero for clearly absent categories, and leave uncertain detailed amounts blank. Keep known values, dates, and serving sizes unless the saved notes clearly contradict them. Flag likely duplicates for me to review.";

function SourceLine({ entries }: { entries: Entry<any>[] }) {
  return (
    <div className="source-line">
      <ShieldCheck size={13} />
      <span>
        {entries.length
          ? `${entries.length} source records · refreshed ${new Date(entries.reduce((a, e) => (e.updatedAt > a ? e.updatedAt : a), "")).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
          : "No source records yet"}
      </span>
    </div>
  );
}
export default function Journal() {
  return (
    <SidebarProvider
      style={{ "--sidebar-width": "236px" } as React.CSSProperties}
    >
      <JournalContent />
    </SidebarProvider>
  );
}
function JournalContent() {
  const { setOpenMobile } = useSidebar();
  const refreshVersion = useRef(0);
  const [view, setView] = useState<View>("Today"),
    [utility, setUtility] = useState<JournalUtility>(null),
    [section, setSection] = useState<ReturnType<typeof journalDestination>["section"]>(null),
    [date, setDate] = useState(localDate()),
    [entries, setEntries] = useState<Entry[]>([]),
    [demo, setDemo] = useState(false),
    [demoEntries, setDemoEntries] = useState<Entry[]>([]),
    [loading, setLoading] = useState(true),
    [connectionError, setConnectionError] = useState(""),
    [user, setUser] = useState<{
      id: string;
      name: string;
      email: string;
      isOwner?: boolean;
    } | null>(null),
    [modal, setModal] = useState<
      "meal" | "offline-meal" | "day" | "import" | "run" | "plan" | "drafts" | null
    >(null),
    [editing, setEditing] = useState<Entry<any> | null>(null),
    [drafts, setDrafts] = useState<any[]>([]);
  const [coachOpened, setCoachOpened] = useState(false);
  const [coachMealId, setCoachMealId] = useState<string | null>(null);
  const [coachStarter, setCoachStarter] = useState("");
  const [coachStarterVersion, setCoachStarterVersion] = useState(0);
  const [deletingMeal, setDeletingMeal] = useState<Entry<Meal> | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [foodComposerOpened, setFoodComposerOpened] = useState(false);
  const [foodSeed, setFoodSeed] = useState<DeviceDraftText | null>(null);
  const [sendingDraft, setSendingDraft] = useState(false);
  const [foodSession, setFoodSession] = useState(0);
  const [inlineFoodDraft, setInlineFoodDraft] = useState(false);
  const foodComposerRef = useRef<HTMLDivElement>(null);
  const pendingFoodFocus = useRef(false);
  const [today, setToday] = useState(() => localDate());
  const previousToday = useRef(today);
  const ownedDrafts = ownedDeviceDrafts(drafts, user?.id ?? null);
  const hasUnassignedDrafts = !!user && drafts.some((draft) => draft && draft.ownerId == null);
  const records = demo ? demoEntries : entries,
    summary = useMemo(() => summarize(records, date), [records, date]),
    nextMeal = useMemo(() => nextMealSuggestion(summary), [summary]),
    brief = useMemo(() => section === "insights" ? insights(records, date) : null, [records, date, section]),
    profile = summary.profile,
    workouts = ofKind<Workout>(records, "workout"),
    savedMeals = ofKind<Meal>(records, "savedMeal");
  useEffect(() => {
    setInlineFoodDraft(false);
    pendingFoodFocus.current = false;
    setFoodSeed(null);
  }, [demo, user?.id]);
  useEffect(() => {
    if (view !== "Today") pendingFoodFocus.current = false;
  }, [view]);
  useEffect(() => {
    setCoachMealId(null);
    setCoachStarter("");
    setDeletingMeal(null);
  }, [date]);
  const focusFoodComposer = useCallback(() => {
    if (!pendingFoodFocus.current || view !== "Today") return;
    const composer = foodComposerRef.current;
    const field = Array.from(composer?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([type=hidden]):not([type=file])") ?? [])
      .find(element => !element.closest("[hidden]") && !element.disabled);
    if (!field) return;
    composer?.scrollIntoView({ block: "start" });
    field.focus({ preventScroll: true });
    pendingFoodFocus.current = false;
  }, [view]);
  useEffect(() => { focusFoodComposer(); }, [focusFoodComposer]);
  useEffect(() => {
    const updateToday = () => setToday(localDate(new Date(), profile.timezone));
    updateToday();
    const timer = window.setInterval(updateToday, 30000);
    window.addEventListener("focus", updateToday);
    document.addEventListener("visibilitychange", updateToday);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", updateToday);
      document.removeEventListener("visibilitychange", updateToday);
    };
  }, [profile.timezone]);
  useEffect(() => {
    if (modal || utility || inlineFoodDraft) return;
    const nextDate = journalDateAfterRollover(date, previousToday.current, today);
    previousToday.current = today;
    if (nextDate === date) return;
    setDate(nextDate);
    const url = new URL(window.location.href);
    url.searchParams.set("date", nextDate);
    url.searchParams.delete("record");
    url.hash = "";
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [today, date, modal, utility, inlineFoodDraft]);
  const clearPrivateView = useCallback(() => {
    refreshVersion.current++;
    setEntries([]);
    setUser(null);
    setEditing(null);
    setModal(null);
    setUtility(null);
    setCoachMealId(null);
    setCoachStarter("");
    setDeletingMeal(null);
    setInlineFoodDraft(false);
    setFoodComposerOpened(false);
    setFoodSeed(null);
    pendingFoodFocus.current = false;
    setLoading(false);
  }, []);
  const requireActiveSession = useCallback((response: Response) => {
    if (response.status === 401 || response.status === 403) {
      clearPrivateView();
      setConnectionError("Sign in again to open your private journal.");
      throw new Error("Sign in again to open your private journal.");
    }
  }, [clearPrivateView]);
  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    setLoading(true);
    try {
      const r = await fetch("/api/journal", { cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (version !== refreshVersion.current) return;
      requireActiveSession(r);
      const data = await r.json();
      if (version !== refreshVersion.current) return;
      if (!r.ok) throw new Error(data.error ?? "Could not open journal");
      setEntries(data.entries);
      setUser(data.user);
      setConnectionError("");
    } catch (e) {
      if (version === refreshVersion.current) setConnectionError(e instanceof Error && e.name === "TimeoutError" ? "Your journal is taking longer than expected. Please try again." : (e as Error).message);
    } finally {
      if (version === refreshVersion.current) setLoading(false);
    }
  }, [requireActiveSession]);
  useEffect(() => {
    const url = new URL(window.location.href);
    const destination = journalDestination(url.searchParams.get("view"));
    setView(destination.view);
    setUtility(destination.utility ?? journalDestination(url.searchParams.get("utility")).utility);
    setSection(destination.section);
    const day = url.searchParams.get("date");
    const defaultToToday = destination.view === "Today" && !destination.section && !url.searchParams.has("record");
    const bounded = boundedJournalDate(defaultToToday ? null : day);
    setDate(bounded);
    if (day && day !== bounded) { url.searchParams.set("date", bounded); window.history.replaceState(null, "", url.pathname + url.search + url.hash); }
    setDemoEntries(sampleEntries(localDate()));
    try {
      const stored = JSON.parse(localStorage.getItem("remy-offline-drafts") ?? "[]");
      if (Array.isArray(stored)) setDrafts(stored.filter((draft) => draft && typeof draft === "object" && typeof draft.id === "string"));
    } catch {}
    if ("serviceWorker" in navigator)
      navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  useEffect(() => {
    if (!demo) void refresh();
  }, [refresh, demo]);
  useEffect(() => {
    if (section === "coach") setCoachOpened(true);
  }, [section]);
  useEffect(() => {
    if (demo) return;
    let lastCheck = 0;
    const revalidate = () => {
      if (document.visibilityState === "hidden" || Date.now() - lastCheck < 1000) return;
      lastCheck = Date.now();
      void refresh();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) { clearPrivateView(); lastCheck = 0; revalidate(); }
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
      window.removeEventListener("pageshow", restored);
    };
  }, [demo, refresh, clearPrivateView]);
  useEffect(() => {
    const target =
      new URL(window.location.href).searchParams.get("record") ||
      decodeURIComponent(window.location.hash.slice(1));
    if (target)
      document.getElementById(target)?.scrollIntoView({ block: "center" });
  }, [view, date, records]);
  useEffect(() => {
    const bounded = boundedJournalDate(date, profile.timezone);
    if (bounded === date) return;
    setDate(bounded);
    const url = new URL(window.location.href); url.searchParams.set("date", bounded);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, [date, profile.timezone, today]);
  const selectDate = (requestedDate: string, selectedView: string = view, recordId?: string) => {
    const currentToday = localDate(new Date(), profile.timezone);
    previousToday.current = currentToday;
    setToday(currentToday);
    const selectedDate = boundedJournalDate(requestedDate, profile.timezone);
    const destination = journalDestination(selectedView);
    setDate(selectedDate);
    setView(destination.utility ? view : destination.view);
    setUtility(destination.utility);
    setSection(destination.section);
    setOpenMobile(false);
    const u = new URL(window.location.href);
    u.searchParams.set("view", destination.utility ? view : destination.view);
    if (destination.utility) u.searchParams.set("utility", destination.utility);
    else u.searchParams.delete("utility");
    u.searchParams.set("date", selectedDate);
    if (recordId) u.searchParams.set("record", recordId);
    else u.searchParams.delete("record");
    u.hash = recordId ? encodeURIComponent(recordId) : "";
    window.history.replaceState(null, "", u.pathname + u.search + u.hash);
  };
  const go = (v: string) => {
    selectDate(v === "Today" ? localDate(new Date(), profile.timezone) : date, v);
    if (v === "Today" || v === "History") window.scrollTo({ top: 0, behavior: "instant" });
  };
  const openFood = () => {
    if (demo || user) {
      pendingFoodFocus.current = true;
      setFoodComposerOpened(true);
      if (view === "Today") requestAnimationFrame(focusFoodComposer);
      else selectDate(date, "Today");
      return;
    }
    setEditing(null);
    setModal("meal");
  };
  const openHistorySection = (target: "food" | "training", id: string) => {
    setSection(target);
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
  };
  const openCoach = (starter = "") => {
    if (view !== "Today") selectDate(date, "Today");
    if (starter) setCoachMealId(null);
    setCoachStarter(starter);
    if (starter) setCoachStarterVersion(current => current + 1);
    setSection("coach");
    setOpenMobile(false);
    requestAnimationFrame(() => document.getElementById("ask-remy")?.scrollIntoView({ behavior: preferredScroll(), block: "start" }));
  };
  const removeDeviceDraft = useCallback((id: string) => {
    try {
      const stored = JSON.parse(localStorage.getItem("remy-offline-drafts") ?? "[]");
      if (!Array.isArray(stored)) throw new Error("Invalid device draft list.");
      const next = stored.filter(draft => draft?.id !== id);
      localStorage.setItem("remy-offline-drafts", JSON.stringify(next));
      setDrafts(next);
    } catch {
      toast.error("Food was saved, but its device draft could not be cleared.");
    }
  }, []);
  const consumeFoodSeed = useCallback(() => {
    if (!foodSeed) return;
    removeDeviceDraft(foodSeed.id);
    setFoodSeed(null);
  }, [foodSeed, removeDeviceDraft]);
  const recordDraft = (r: SaveRecord) => {
    const draft = {
      ...r,
      id: r.id ?? crypto.randomUUID(),
      ownerId: user?.id ?? null,
      queuedAt: new Date().toISOString(),
    };
    const next = [...drafts.filter((d) => d.id !== draft.id), draft];
    localStorage.setItem("remy-offline-drafts", JSON.stringify(next));
    setDrafts(next);
    toast("Saved on this device. Review & classify it when online.");
  };
  async function save(r: SaveRecord, queueOffline = true, successMessage = "Saved to your journal") {
    if (demo) {
      const id = r.id ?? `sample-${crypto.randomUUID()}`;
      setDemoEntries((old) => {
        const existing = old.find((e) => e.id === id),
          record: Entry = {
            id,
            kind: r.kind as Entry["kind"],
            localDate: r.localDate,
            source: "fixture",
            sourceId: id,
            revision: (existing?.revision ?? 0) + 1,
            updatedAt: new Date().toISOString(),
            data: r.data as Record<string, unknown>,
            deleted: r.deleted,
          };
        return [...old.filter((e) => e.id !== id), record];
      });
      toast(r.deleted ? "Removed from the sample. Your real journal is unchanged." : "Sample updated. Your real journal is unchanged.");
      return;
    }
    if (!navigator.onLine && r.kind === "meal") {
      if (!queueOffline) throw new Error(r.deleted ? "You are offline. Reconnect before deleting this food." : "You are offline. This draft stays on your device until it is saved successfully.");
      recordDraft(r);
      return;
    }
    const pending = { ...r, id: r.id ?? crypto.randomUUID() };
    let response: Response;
    try {
      response = await fetch("/api/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pending),
      });
    } catch (e) {
      if (r.kind === "meal" && queueOffline) {
        recordDraft(pending);
        return;
      }
      throw e;
    }
    requireActiveSession(response);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    await refresh();
    toast(successMessage, result.duplicate ? undefined : {
      action: { label: "Undo", onClick: () => void undo(result.entry) },
    });
  }
  async function reviewDeviceDraft(draft: (typeof drafts)[number], review: DeviceDraftReview | null) {
    if (!user || demo || sendingDraft) return;
    try {
      if (draft.ownerId !== user.id) throw new Error("This draft belongs to a different account.");
      if (!review) throw new Error("This device draft is missing a usable date or description.");
      if (review.kind === "text") {
        if (inlineFoodDraft) throw new Error("Finish or clear the open food draft first.");
        setFoodSeed(review);
        setFoodComposerOpened(true);
        pendingFoodFocus.current = true;
        setModal(null);
        selectDate(review.localDate, "Today");
        return;
      }
      if (!review.classified) {
        setEditing({
          id: review.id, kind: "meal", localDate: review.localDate,
          revision: review.revision ?? 0, data: review.data,
          source: "manual", sourceId: review.id, updatedAt: draft.queuedAt,
        });
        setModal("offline-meal");
        return;
      }
      setSendingDraft(true);
      await save({ id: review.id, kind: "meal", localDate: review.localDate, revision: review.revision, data: review.data }, false);
      removeDeviceDraft(review.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not review this draft.");
    } finally {
      setSendingDraft(false);
    }
  }
  async function undo(entry: Entry) {
    try {
      const r = await fetch("/api/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "undo",
          id: entry.id,
          revision: entry.revision,
        }),
      });
      requireActiveSession(r);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      await refresh();
      toast("Change undone");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const saveDay = (day: Day) => {
    const old = ofKind<Day>(records, "day").find((d) => d.localDate === date);
    return save({
      id: old?.id ?? `day:${date}`,
      kind: "day",
      localDate: date,
      revision: old?.revision,
      data: day,
    });
  };
  const meals = summary.meals;
  const coachMeal = coachMealId ? meals.find(meal => meal.id === coachMealId) ?? null : null;
  function askRemyAbout(meal: Entry<Meal>) {
    if (view !== "Today") selectDate(meal.localDate ?? date, "Today");
    setCoachMealId(meal.id);
    setCoachStarter("");
    setSection("coach");
    requestAnimationFrame(() => document.getElementById("ask-remy")?.scrollIntoView({ behavior: preferredScroll(), block: "start" }));
  }
  async function deleteSelectedMeal() {
    if (!deletingMeal || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await save({
        id: deletingMeal.id, kind: "meal", localDate: deletingMeal.localDate,
        revision: deletingMeal.revision, data: deletingMeal.data, deleted: true,
      }, false, `Deleted ${deletingMeal.data.title}`);
      if (coachMealId === deletingMeal.id) setCoachMealId(null);
      setDeletingMeal(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete this food.");
    } finally {
      setDeleteBusy(false);
    }
  }
  function mealList(list: Entry<Meal>[]) {
    return list.length ? (
      <div className="meal-list">
        {list.map((m) => (
          <article className={`meal-row${coachMealId === m.id ? " meal-row-selected" : ""}`} key={m.id} id={m.id}>
            <div className="meal-main">
              <button type="button" className="meal-select" aria-current={coachMealId === m.id ? "true" : undefined}
                aria-label={`Ask Remy about ${m.data.title}`} onClick={() => askRemyAbout(m)}>
                <span className="meal-icon"><Utensils size={18} /></span>
                <span className="meal-info">
                  <span>
                    {m.data.mealType === "Run fuel" && <span className="eyebrow">Running fuel</span>}
                    <span className="mini-tag">{m.data.confidence}</span>
                    {m.source === "remy-etl" && <span className="mini-tag">REMY ETL</span>}
                  </span>
                  <h3>{m.data.title}</h3>
                  <p>P {number(m.data.protein, " g")} · C {number(m.data.carbs, " g")} · F {number(m.data.fat, " g")} · Fiber {number(m.data.fiber, " g")}</p>
                  {(m.data.workoutId || m.data.mealType === "Run fuel") && <small>Run fuel · included once in daily intake</small>}
                  {coachMealId === m.id && <small className="meal-coach-chip"><MessageCircle size={12} /> Editing in Ask Remy</small>}
                </span>
              </button>
              {m.data.photoId && <MealPhoto entryId={m.id} title={m.data.title} />}
            </div>
            <div className="meal-end">
              <strong>
                {value(m.data.calories)}
                <small> kcal</small>
              </strong>
              <div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><button type="button" aria-label={`Actions for ${m.data.title}`}><MoreHorizontal size={17} /></button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => askRemyAbout(m)}><MessageCircle /> Ask Remy to edit</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => { setEditing(m); setModal("meal"); }}><Pencil /> Edit numbers</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void save({ kind: "savedMeal", localDate: null, data: { ...m.data, photoId: undefined } }).catch(error => toast.error(error.message))}><Bookmark /> Save for reuse</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeletingMeal(m)}><Trash2 /> Delete food</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </article>
        ))}
      </div>
    ) : summary.nutritionSource === "historical-summary" ? (
      <div className="empty-block historical-meals-empty">
        <h3>Meal details are not available for this date.</h3>
        <p>Your historical daily estimate is shown in the totals above. New meal entries become the source of totals for the whole date.</p>
        <button className="text-button" onClick={() => { setEditing(null); setModal("meal"); }}>
          Add meal details <Plus size={16} />
        </button>
      </div>
    ) : (
      <div className="empty-block">
        <span className="empty-icon">
          <Utensils />
        </span>
        <h3>Your first meal goes here.</h3>
        <p>
          Unlogged food stays unknown. Bring in your REMY history or start with
          a meal.
        </p>
        <button
          className="text-button"
          onClick={() => {
            setEditing(null);
            setModal("meal");
          }}
        >
          Log a meal <Plus size={16} />
        </button>
      </div>
    );
  }
  function etlPanel() {
    return (
      <section className="card etl-card">
        <div className="section-heading">
          <h2>
            <Leaf size={18} /> Eat to Live · {date}
          </h2>
          <span>{summary.nutritionSource === "historical-summary" ? "Historical daily estimate · coverage unknown" : "From individual meals"}</span>
        </div>
        <div className="etl-grid">
          {etlFields.slice(0, 10).map(([key, label, unit]) => (
            <div key={key}>
              <span>{label}</span>
              <strong>
                {number(summary.etl[key]?.value)}
                <small>{unit}</small>
              </strong>
              {key in COACH_TARGETS && <small className="coverage-note">Usual range {COACH_TARGETS[key as keyof typeof COACH_TARGETS].join("–")} {unit}</small>}
              {summary.nutritionSource !== "historical-summary" && summary.etl[key] &&
                !summary.etl[key].complete &&
                summary.etl[key].known > 0 && (
                  <small className="coverage-note">
                    Known for {summary.etl[key].known}/{meals.length} meals
                  </small>
                )}
            </div>
          ))}
        </div>
        <p className="microcopy">
          {summary.nutritionSource === "historical-summary"
            ? "A dash means the source did not provide a value. These are historical daily estimates; meal coverage is unknown."
            : "A dash means unknown. Partial sums show their coverage. Your usual ranges are preferences for maintenance and training, not required quotas or restrictive caps."}
        </p>
        <details>
          <summary>Flex and run fuel</summary>
          <p className="muted">
            These are portions of logged intake, never extra calories.
          </p>
          {etlFields.slice(10).map(([key, label]) => (
            <p key={key}>
              {label}:{" "}
              {summary.etl[key]?.value == null
                ? "Not specified"
                : value(summary.etl[key].value, " kcal")}
            </p>
          ))}
        </details>
      </section>
    );
  }
  function citations(item: InsightItem) {
    return (
      <div className="evidence-links">
        {item.recordLinks.slice(0, 6).map((l) => (
          <a
            key={l.id}
            href={l.href}
            onClick={(e) => {
              e.preventDefault();
              const u = new URL(l.href, window.location.origin);
              selectDate(l.date ?? date, u.searchParams.get("view") as View, l.id);
              requestAnimationFrame(() =>
                document
                  .getElementById(l.id)
                  ?.scrollIntoView({ block: "center" }),
              );
            }}
          >
            {l.kind} · {l.date ?? "profile"} · v{l.revision}
          </a>
        ))}
      </div>
    );
  }
  const dateTitle = new Date(date + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  return (
    <>
      <Sidebar className="remy-sidebar">
        <SidebarHeader>
          <Brand />
          <p className="sidebar-label">YOUR DAILY COMPANION</p>
        </SidebarHeader>
        <SidebarContent>
          <SidebarMenu>
            {nav.map(([label, Icon]) => (
              <SidebarMenuItem key={label}>
                <SidebarMenuButton
                  isActive={view === label}
                  aria-current={view === label ? "page" : undefined}
                  onClick={() => go(label)}
                >
                  <Icon />
                  <span>{label}</span>
                  {view === label && <span className="nav-dot" />}
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarContent>
        <SidebarFooter>
          <div className="race-note">
            <Footprints size={22} />
            <p>
              {profile.raceDate
                ? `${Math.max(0, Math.ceil((Date.parse(profile.raceDate) - Date.parse(date)) / 86400000))} days to race day`
                : "One day at a time."}
            </p>
            <span>{profile.raceDate ?? "Your marathon starts here."}</span>
          </div>
          <details className={layout.utility}>
            <summary><Settings size={17} /> Settings</summary>
            <div className={layout.utilityMenu}>
              <button onClick={() => go("Connections")}><Plug size={15} /> Connections</button>
              <button onClick={() => go("Settings")}><Settings size={15} /> Profile & goals</button>
              {user?.isOwner && !demo && <a href="/access-requests">Access requests</a>}
              <button onClick={() => demo ? toast("Exit sample mode to import your history.") : setModal("import")}><Upload size={15} /> Import history</button>
            </div>
          </details>
          <a className="privacy-link" href="/privacy">Privacy policy</a>
          <div className="account">
            <span>{(profile.name || "R")[0]}</span>
            <div>
              {demo ? "Sample runner" : profile.name || "Your private journal"}
              <small>
                {demo
                  ? "Synthetic data only"
                  : user
                    ? "Private · signed in"
                    : "Sign in to save"}
              </small>
            </div>
          </div>
        </SidebarFooter>
      </Sidebar>
      <main className="workspace">
        <header className="topbar">
          <div>
            <SidebarTrigger />
            <span>PRIVATE PERFORMANCE JOURNAL</span>
            <div className="mobile-topbar-brand"><Brand /></div>
          </div>
          <div className="topbar-actions desktop-topbar-actions">
            {user && !demo && (ownedDrafts.length > 0 || hasUnassignedDrafts) && (
              <button
                className="quiet-button"
                onClick={() => setModal("drafts")}
              >
                {ownedDrafts.length ? `${ownedDrafts.length} drafts` : "Review device drafts"}
              </button>
            )}
            <button className="quiet-button" onClick={() => setDemo(!demo)}>
              {demo ? "Exit sample" : "Explore sample"}
            </button>
            {user ? (
              <form id="remy-signout" action="/auth/signout" method="POST">
                <button className="quiet-button">Sign out</button>
              </form>
            ) : (
              <a href="/login" className="quiet-button">
                Sign in
              </a>
            )}
          </div>
          <div className="mobile-topbar-actions">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="quiet-button" aria-label="Account and app actions"><MoreHorizontal size={20} /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {user && !demo && (ownedDrafts.length > 0 || hasUnassignedDrafts) && (
                  <DropdownMenuItem onSelect={() => setModal("drafts")}><Upload /> {ownedDrafts.length ? `${ownedDrafts.length} device drafts` : "Review device drafts"}</DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => setDemo(!demo)}><Sparkles /> {demo ? "Exit sample" : "Explore sample"}</DropdownMenuItem>
                <DropdownMenuSeparator />
                {user ? (
                  <DropdownMenuItem asChild><button type="submit" form="remy-signout"><LogOut /> Sign out</button></DropdownMenuItem>
                ) : (
                  <DropdownMenuItem asChild><a href="/login"><LogOut /> Sign in</a></DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <div className="page-content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">{dateTitle.toUpperCase()}</p>
              <h1>{view === "Today" ? "Food for the work ahead." : "Your history, in context."}</h1>
              <p>{view === "Today" ? "Your next meal, daily totals, and running — together." : "Food, ETL preferences, running and recovery over time."}</p>
            </div>
            <button
              className="primary-button desktop-log-button"
              onClick={openFood}
            >
              <Plus size={18} />
              Log food or photo
            </button>
          </div>
          {demo ? (
            <div className="notice demo-notice">
              <span className="pill">SAMPLE MODE</span>Synthetic records for
              exploring Remy Mux. They are not your data and won’t be saved.
            </div>
          ) : connectionError ? (
            <div className="notice setup-notice" role="alert">
              <Info size={18} />
              <span>{connectionError}</span>
              {!user && <a href="/login" className="text-button">Sign in</a>}
              <button className="text-button" disabled={loading} onClick={() => void refresh()}><RefreshCw size={15} /> {loading ? "Retrying…" : "Try again"}</button>
            </div>
          ) : loading && user ? <p className="microcopy" role="status">Refreshing your records…</p> : null}
          <div className="date-toolbar">
            <div>
              <button
                aria-label="Previous day"
                onClick={() => selectDate(addDays(date, -1))}
              >
                <ChevronLeft size={16} />
              </button>
              <Input
                type="date"
                aria-label="Journal date"
                max={today}
                value={date}
                onChange={(e) => e.target.value && selectDate(e.target.value)}
              />
              <button
                aria-label="Next day"
                disabled={date >= today}
                onClick={() => selectDate(addDays(date, 1))}
              >
                <ChevronRight size={16} />
              </button>
              <button
                className="text-button"
                disabled={date === today}
                onClick={() => selectDate(localDate(new Date(), profile.timezone))}
              >
                Today
              </button>
            </div>
            {view === "History" && (
              <button
                className="text-button"
                onClick={() => {
                  if (demo) {
                    toast(
                      "Import is available in your real journal after sign-in.",
                    );
                    return;
                  }
                  setModal("import");
                }}
              >
                <Upload size={15} /> Import history
              </button>
            )}
          </div>
          {!demo && !user && loading && <div className="card journal-loading" role="status"><LoaderCircle size={20} className="animate-spin" /><div><strong>Opening your journal</strong><p>Your food, running and recovery records are on their way.</p></div></div>}
          {(demo || user) && view === "Today" && <>
            <TodayOverview records={records} date={date} onAdjust={() => setModal("day")} onConnections={() => go("Connections")} onClassify={() => openCoach(reviewFoodEstimates)} />
            <section className={layout.nextMeal} aria-labelledby="next-meal-heading">
              <div><p className="eyebrow"><Sparkles size={14} /> WHAT TO EAT NEXT</p>
                <h2 id="next-meal-heading">{nextMeal.title}</h2>
                <p>{nextMeal.body}</p>
                <span>{nextMeal.note}</span>
              </div>
              <button type="button" className="quiet-button" onClick={() => openCoach()}>Ask Remy <MessageCircle size={16}/></button>
            </section>
          </>}
          {(demo || user) && foodComposerOpened && <div ref={foodComposerRef} className={layout.foodComposer} hidden={view !== "Today"}>
            <LogFoodComposer key={`${user?.id ?? "guest"}:${demo}:${foodSession}:${foodSeed?.id ?? "new"}`} date={date} initialDate={foodSeed?.localDate} initialText={foodSeed?.text} zone={profile.timezone} records={records} workouts={workouts} demo={demo} authenticated={!!user} onSave={foodSeed ? record => save({ ...record, id: foodSeed.id }, false) : save} onChanged={refresh} onDraftStateChange={setInlineFoodDraft} onReady={focusFoodComposer} onSaved={foodSeed ? consumeFoodSeed : undefined} onDismiss={() => { setFoodComposerOpened(false); setFoodSeed(null); pendingFoodFocus.current = false; }} />
          </div>}
          {(demo || user) && (view === "Today" ? <>
            <details id="ask-remy" className={`card ${layout.disclosure}`} open={section === "coach"} onToggle={e => { if(!e.currentTarget.open && section === "coach") setSection(null); }}>
              <summary onClick={e => { e.preventDefault(); setSection(section === "coach" ? null : "coach"); }}><span><MessageCircle size={18}/> Ask Remy <small>Personal guidance, photos & meal review</small></span></summary>
              {(coachOpened || section === "coach") && (
                <CoachView compact key={`${user?.id ?? "signed-out"}:${date}:${demo}`} records={records} date={date} demo={demo} authenticated={!!user} onChanged={refresh} selectedMeal={coachMeal} initialPrompt={coachStarter} initialPromptKey={coachStarterVersion} onClearSelectedMeal={() => setCoachMealId(null)} />
              )}
            </details>
            {(meals.length > 0 || summary.nutritionSource === "historical-summary") && <details className={`card ${layout.disclosure}`}>
              <summary><span><Utensils size={18}/> Food recorded <small>{meals.length ? `${meals.length} meals` : "Historical daily estimate"}</small></span></summary>
              {summary.historicalSummary && <HistoricalSummaryNotice entry={summary.historicalSummary} active={summary.nutritionSource === "historical-summary"}/>}
              {mealList(meals)}
              <div className="completion-row">
                {meals.length > 0 && <button type="button" className="text-button" onClick={() => openCoach(reviewFoodEstimates)}>Review food estimates</button>}
                <button type="button" className="text-button" onClick={() => go("Food")}>Food history & ETL</button>
              </div>
            </details>}
          </> : <>
            <nav className={layout.historyNav} aria-label="History sections"><span>Jump to</span><button onClick={() => openHistorySection("food", "food-journal")}><Utensils size={16} /> Food journal</button><button onClick={() => openHistorySection("training", "running-journal")}><Footprints size={16} /> Running & plans</button></nav>
            <JournalSectionBoundary key={`${demo}:${user?.id ?? "signed-out"}`}>
            <NutritionTrends records={records} selectedDate={date} onOpenDate={historyDate => selectDate(historyDate,"Food")}/>
            <HistoryExertion records={records} selectedDate={date}/>
            </JournalSectionBoundary>
            {etlPanel()}
            <details className={`card ${layout.disclosure}`}>
              <summary><span><CalendarDays size={18}/> Imported source summaries <small>Original daily estimates</small></span></summary>
              <HistoricalNutritionTable records={records} selectedDate={date} onOpenDate={historyDate => {selectDate(historyDate,"Food"); requestAnimationFrame(() => document.getElementById("food-journal")?.scrollIntoView({behavior:preferredScroll(),block:"start"})); }}/>
            </details>
            <details id="food-journal" className={`card ${layout.disclosure}`} open={section === "food"} onToggle={e => { if(!e.currentTarget.open && section === "food")setSection(null); }}>
              <summary onClick={e => {e.preventDefault();setSection(section === "food" ? null : "food");}}><span><Utensils size={18}/> Food journal <small>{date} · {meals.length} meals</small></span></summary>
              {summary.historicalSummary && <HistoricalSummaryNotice entry={summary.historicalSummary} active={summary.nutritionSource === "historical-summary"}/>}{mealList(meals)}
              <div className="completion-row">
                {meals.length > 0 && <button type="button" className="text-button" onClick={() => openCoach(reviewFoodEstimates)}>Review food estimates</button>}
                <button type="button" className="text-button" onClick={() => setModal("day")}>Daily target</button>
              </div>
              {savedMeals.length > 0 && <div className={layout.savedMeals}><h3>Reusable meals</h3><div className="saved-meals">{savedMeals.map(m => <button className="quiet-button" key={m.id} onClick={() => {setEditing({...m,id:crypto.randomUUID(),kind:"meal",localDate:date,revision:0,data:{...m.data,photoId:undefined,mealTime:null,messageTime:null,workoutId:null}});setModal("meal");}}><Plus size={15}/>{m.data.title}</button>)}</div></div>}
            </details>
            <details id="running-journal" className={`card ${layout.disclosure}`} open={section === "training"} onToggle={e=>{if(!e.currentTarget.open&&section === "training")setSection(null);}}>
              <summary onClick={e=>{e.preventDefault();setSection(section === "training" ? null : "training");}}><span><Footprints size={18}/> Running & plans <small>Browse or add activity</small></span></summary>
              {section === "training" && <TrainingView entries={records} date={date} onEdit={(entry,planned)=>{setEditing(entry??null);setModal(planned?"plan":"run");}} onSave={save}/>}
            </details>
            <details className={`card ${layout.disclosure}`} open={section === "insights"} onToggle={e=>{if(!e.currentTarget.open&&section === "insights")setSection(null);}}>
              <summary onClick={e=>{e.preventDefault();setSection(section === "insights" ? null : "insights");}}><span><Sparkles size={18}/> More context <small>Fueling, observations & sources</small></span></summary>
              {brief && <div className={layout.historyDetail}><h3>{brief.headline.title}</h3><p>{brief.headline.body}</p>{citations(brief.headline)}
                {[...brief.actions,...brief.observations].map(item=><article key={item.id}><h3>{item.title}</h3><p>{item.body}</p>{citations(item)}{item.references.map(reference=><a className="reference-link" key={reference.url} href={reference.url} target="_blank" rel="noreferrer">{reference.title} ↗</a>)}</article>)}
                <article><h3>Carbohydrate context</h3><p>{summary.carbs.reason}</p><p>{summary.carbs.range ? `${summary.carbs.range[0]}–${summary.carbs.range[1]} g/day is a broad training reference, not a required quota.` : "Confirm your current weight in your profile to personalize gram references."}</p></article>
                <details><summary>Coverage and limitations</summary>{brief.limitations.map(note=><p key={note}>{note}</p>)}<SourceLine entries={records.filter(e=>summary.inputs.some(i=>i.id===e.id))}/></details>
              </div>}
            </details>
          </>)}
          <footer className="page-footer">
            <span>Built around your records. Always open to correction.</span>
            <span>REMY MUX / NUTRITION IN CONTEXT</span>
          </footer>
        </div>
      </main>
      <nav className={layout.mobileNav} aria-label="Journal navigation">
        <button type="button" aria-current={view === "Today" && section !== "coach" ? "page" : undefined} onClick={() => go("Today")}><Sun size={20} /><span>Today</span></button>
        <button type="button" aria-current={view === "History" ? "page" : undefined} onClick={() => go("History")}><CalendarDays size={20} /><span>History</span></button>
        <button type="button" className={layout.mobileLog} onClick={openFood}><Plus size={23} /><span>Log food</span></button>
        <button type="button" aria-current={view === "Today" && section === "coach" ? "page" : undefined} onClick={() => openCoach()}><MessageCircle size={20} /><span>Coach</span></button>
        <button type="button" aria-current={utility ? "page" : undefined} onClick={() => go("Settings")}><Settings size={20} /><span>Settings</span></button>
      </nav>
      <Toaster position="bottom-right" mobileOffset={{ bottom: "calc(86px + env(safe-area-inset-bottom))", left: 12, right: 12 }} />
      <AlertDialog open={!!deletingMeal} onOpenChange={open => { if (!open && !deleteBusy) setDeletingMeal(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deletingMeal?.data.title}?</AlertDialogTitle>
            <AlertDialogDescription>This removes the food from {deletingMeal?.localDate} and recalculates the day. You can undo the deletion from the confirmation toast.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Keep food</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleteBusy} onClick={event => { event.preventDefault(); void deleteSelectedMeal(); }}>{deleteBusy ? "Deleting…" : "Delete food"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {utility && <Dialog open onOpenChange={open=>{if(!open)selectDate(date,view);}}>
        <DialogContent className={layout.utilityDialog}><DialogHeader><DialogTitle>{utility === "Connections" ? "Connections" : "Your profile & goals"}</DialogTitle><DialogDescription>{utility === "Connections" ? "Manage your running and recovery sources." : "Preferences that shape your food and training context."}</DialogDescription></DialogHeader>
          {utility === "Connections" ? <ConnectionsView demo={demo} onImport={()=>{if(demo)toast("Exit sample mode to import your history.");else{setUtility(null);setModal("import");}}} onRefresh={refresh}/> : <SettingsView entries={records} demo={demo} onSave={save} onRefresh={refresh} onDeleted={() => {
            refreshVersion.current++;
            setEntries([]);
            setFoodSession(current => current + 1);
            setInlineFoodDraft(false);
            pendingFoodFocus.current = false;
            setCoachOpened(false);
            setCoachMealId(null);
            setCoachStarter("");
            setDeletingMeal(null);
            setEditing(null);
            setModal(null);
          }}/>}
        </DialogContent>
      </Dialog>}

      {(modal === "meal" || modal === "offline-meal") && editing && (
        <MealDialog
          entry={editing as Entry<Meal> | null}
          date={date}
          zone={profile.timezone}
          workouts={workouts}
          onSave={modal === "offline-meal" ? async record => {
            await save(record, false);
            removeDeviceDraft(editing.id);
          } : save}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "meal" && !editing && <LogFoodDialog key={`${user?.id ?? "guest"}:${date}:${demo}`} date={date} zone={profile.timezone} records={records} workouts={workouts} demo={demo} authenticated={!!user} onSave={save} onChanged={refresh} onClose={() => setModal(null)} />}
      {modal === "day" && (
        <DayDialog
          day={summary.day}
          onSave={saveDay}
          onClose={() => setModal(null)}
        />
      )}
      {(modal === "run" || modal === "plan") && (
        <TrainingDialog
          entry={editing ?? undefined}
          planned={modal === "plan"}
          date={date}
          zone={profile.timezone}
          onSave={save}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "import" && (
        <ImportDialog onClose={() => setModal(null)} onImported={refresh} />
      )}
      {modal === "drafts" && user && !demo && (
        <Dialog open onOpenChange={(v) => !v && setModal(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Offline drafts</DialogTitle>
              <DialogDescription>
                Review your drafts and fill in any missing classification before saving.
              </DialogDescription>
            </DialogHeader>
            {hasUnassignedDrafts && <div className="card">
              <p className="muted">Some drafts on this device were created while signed out. Their contents stay hidden until you confirm that you created them.</p>
              <button className="quiet-button" onClick={() => {
                try {
                  const next = claimUnassignedDeviceDrafts(drafts, user.id);
                  localStorage.setItem("remy-offline-drafts", JSON.stringify(next));
                  setDrafts(next);
                } catch (error) { toast.error(error instanceof Error ? error.message : "Could not claim these drafts."); }
              }}>Confirm these drafts are mine</button>
            </div>}
            {ownedDrafts.map((d) => {
              const review = deviceDraftReview(d);
              return (
                <div className="draft-row" key={d.id}>
                  <strong>{d.data?.title ?? d.text ?? "Food draft"}</strong>
                  <small>{d.localDate ?? d.queuedAt}</small>
                  <button
                    type="button"
                    className="text-button"
                    disabled={!user || demo || sendingDraft}
                    onClick={() => void reviewDeviceDraft(d, review)}
                  >
                    {review?.kind === "meal" && review.classified ? "Send to journal" : "Review & classify"}
                  </button>
                </div>
              );
            })}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
