export const tokenPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\.[A-Za-z0-9_-]{43}$/i;

export function getInvite() {
  const token = window.location.hash.slice(1);
  return tokenPattern.test(token) ? token : "";
}

export function subscribeInvite(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function readError(error: unknown) {
  if (error instanceof TypeError) return "Connection lost. Check your internet and try again.";
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
}

export async function api(path = "", token = "", payload?: object, extra?: Record<string, string>) {
  const headers: Record<string, string> = { ...extra };
  if (payload) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = "Bearer " + token;
  const response = await fetch("/api/split" + path, {
    headers,
    method: payload ? "POST" : "GET",
    body: payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Error(error.error || "The trip ledger is temporarily unavailable.");
  }
  return response;
}
