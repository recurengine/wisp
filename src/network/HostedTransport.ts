import { requestHttp } from "./HttpClient";

/** JSON and form requests use Obsidian's native transport. requestUrl buffers
 * the entire response and cannot cancel transport, so only the CORS-enabled
 * Deepdian SSE and media endpoints use browser streaming. This is required for
 * incremental output, bounded-memory downloads and AbortSignal cancellation.
 * Never use this transport for arbitrary BYOK provider endpoints. */
export function requestHosted(url: string, init: RequestInit): Promise<Response> {
  const path = new URL(url).pathname;
  if (path === "/api/hosted/chat/completions" || path === "/api/hosted/media/download") {
    return window.fetch(url, init);
  }
  return requestHttp(url, init);
}
