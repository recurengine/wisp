/** Deepdian enables CORS explicitly. Browser fetch preserves SSE streaming and
 * actually cancels the upstream request, unlike Obsidian requestUrl. Never use
 * this transport for arbitrary BYOK providers. */
export function requestHosted(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}
