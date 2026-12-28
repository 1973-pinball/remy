import type { Meal } from './domain';
import { classifiedMealSchema, dateSchema, mealSchema } from './validation';

export function ownedDeviceDrafts(drafts: any[], ownerId: string | null) {
  return ownerId ? drafts.filter((draft) => draft?.ownerId === ownerId) : [];
}

export function claimUnassignedDeviceDrafts(drafts: any[], ownerId: string | null) {
  if (!ownerId) throw new Error("Sign in before claiming drafts created on this device.");
  return drafts.map((draft) => draft && draft.ownerId == null ? { ...draft, ownerId } : draft);
}

export type DeviceDraftText = { kind: "text"; id: string; localDate: string; text: string };
export type DeviceDraftReview = DeviceDraftText | {
  kind: "meal";
  id: string;
  localDate: string;
  revision?: number;
  data: Meal;
  classified: boolean;
};

export function deviceDraftReview(draft: any): DeviceDraftReview | null {
  if (!draft || typeof draft !== "object" || typeof draft.id !== "string" || draft.deleted) return null;
  if (draft.kind !== undefined && draft.kind !== "meal") return null;
  const { id, localDate, revision } = draft;
  if (!dateSchema.safeParse(localDate).success) return null;
  if (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1)) return null;

  // The old offline page stored free-text notes inside an empty meal shell.
  // A structured edit with an original revision must always keep that identity.
  const rawMeal = draft.data;
  const oldTextDraft = revision === undefined && rawMeal?.mealType === "Dinner" &&
    rawMeal.confidence === "unknown" && rawMeal.mealTime === null && rawMeal.workoutId === null &&
    !rawMeal.etl && !rawMeal.photoId &&
    ["calories", "protein", "carbs", "fat", "fiber"].every(key => rawMeal[key] === null) &&
    typeof rawMeal.notes === "string" && rawMeal.title === rawMeal.notes.slice(0, 300);
  if (oldTextDraft || (!rawMeal && revision === undefined)) {
    const notes = oldTextDraft ? rawMeal.notes : draft.text;
    const text = typeof notes === "string" ? notes.trim().slice(0, 6000) : "";
    return text ? { kind: "text", id, localDate, text } : null;
  }

  const meal = mealSchema.safeParse(rawMeal);
  if (!meal.success) return null;
  return { kind: "meal", id, localDate, revision, data: meal.data, classified: classifiedMealSchema.safeParse(meal.data).success };
}
