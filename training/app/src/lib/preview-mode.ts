// /preview shows the owner's plan before there is an account (development only,
// see src/middleware.ts and app/preview). Nothing there may call the server: what
// is marked lives in the open tab, and what cannot live there says so.
export function isPreview(): boolean {
  return typeof window !== "undefined" && window.location.pathname === "/preview";
}

export const PREVIEW_ONLY = "זו תצוגה מקדימה, אז זה לא נשמר. באפליקציה עצמה זה עובד.";
