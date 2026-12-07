let sessionRequest: Promise<string> | null = null;
const TOKEN = "proofr.session";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function session(): Promise<string> {
  const stored = localStorage.getItem(TOKEN);
  if (stored) return stored;
  if (!sessionRequest)
    sessionRequest = fetch("/api/sessions", { method: "POST" })
      .then(async (response) => {
        if (!response.ok)
          throw new ApiError(
            response.status,
            "Could not start a session. Please try again.",
          );
        const result = await response.json();
        localStorage.setItem(TOKEN, result.token);
        return result.token as string;
      })
      .finally(() => {
        sessionRequest = null;
      });
  return sessionRequest;
}

export async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
    public?: boolean;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (!options.public) headers["X-Session-Token"] = await session();
  const isFile = options.body instanceof FormData;
  if (options.body !== undefined && !isFile)
    headers["Content-Type"] = "application/json";
  const response = await fetch(path, {
    method: options.method || "GET",
    headers,
    signal: options.signal,
    body:
      options.body === undefined
        ? undefined
        : isFile
          ? (options.body as FormData)
          : JSON.stringify(options.body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    let message =
      typeof data.detail === "string"
        ? data.detail
        : "Please check the information and try again.";
    if (response.status === 429)
      message =
        "You have reached the current request limit. Please try again later. Your work is saved.";
    if (response.status === 401)
      message =
        "This session is unavailable. You can start a new background or open the demo.";
    throw new ApiError(response.status, message.replace(/\u2014/g, "."));
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export async function download(path: string, filename: string) {
  const response = await fetch(path, {
    headers: { "X-Session-Token": await session() },
  });
  if (!response.ok)
    throw new ApiError(
      response.status,
      "The download could not be opened. Please try again.",
    );
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function allItems<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  let total = 1;
  while (items.length < total) {
    const response = await request<{ total: number; items: T[] }>(
      `${path}${path.includes("?") ? "&" : "?"}limit=100&offset=${items.length}`,
    );
    items.push(...response.items);
    total = response.total;
    if (!response.items.length) break;
  }
  return items;
}

export const errorMessage = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "We could not connect. Check your connection and try again. Your text is still here.";
