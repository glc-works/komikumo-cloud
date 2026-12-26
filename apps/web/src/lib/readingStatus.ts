export type ReadingStatus = "reading" | "plan_to_read" | "completed" | "on_hold" | "dropped";

export const READING_STATUSES: readonly ReadingStatus[] = [
  "reading",
  "plan_to_read",
  "completed",
  "on_hold",
  "dropped",
] as const;

export function formatReadingStatus(
  status: string,
  labels: {
    statusReading: string;
    statusPlan: string;
    statusCompleted: string;
    statusOnHold: string;
    statusDropped: string;
  },
): string {
  switch (status) {
    case "reading":
      return labels.statusReading;
    case "plan_to_read":
      return labels.statusPlan;
    case "completed":
      return labels.statusCompleted;
    case "on_hold":
      return labels.statusOnHold;
    case "dropped":
      return labels.statusDropped;
    default:
      return labels.statusPlan;
  }
}
