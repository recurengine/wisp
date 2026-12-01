import { MembershipClient } from "./MembershipClient";
import { OpenAiCompatibleProvider } from "../providers/OpenAiCompatibleProvider";
import type { LiteAgentProvider, LiteAgentProviderRequest, LiteAgentProviderEvent } from "../core/LiteAgentTypes";
import type { TranscriptionProvider, TranscriptionOptions } from "../voice/VoiceTypes";
import { createSilentWav } from "../voice/TestAudio";
import type { WebSearchProvider, WebSearchOptions, WebSearchResponse, WebSearchResult } from "../websearch/WebSearchTypes";

export class HostedChatProvider implements LiteAgentProvider {
  constructor(private readonly client: MembershipClient) {}
  async *stream(request: LiteAgentProviderRequest): AsyncIterable<LiteAgentProviderEvent> {
    const provider = new OpenAiCompatibleProvider({baseUrl: this.client.config.api + "/api/hosted", apiKey: "", model: "", textOnly: true, strictStream: true, maxTokens: 2048,
      transport: async (_url, init = {}) => {
        const body = JSON.parse(String(init.body)) as {tool_choice?: string; messages: Record<string, unknown>[]};
        delete body.tool_choice;
        for (const message of body.messages) {
          delete message.name;
          if (message.role === "tool" && typeof message.content === "string")
            message.content = boundedToolContent(message.content);
        }
        return this.client.hostedRequest("/chat/completions", {...init, body: JSON.stringify(body)});
      }});
    yield* provider.stream(request);
  }
}
export class HostedTranscriptionProvider implements TranscriptionProvider {
  constructor(private readonly client: MembershipClient) {}
  async transcribe(audio: Blob, options: TranscriptionOptions = {}): Promise<string> {
    const body = new FormData();body.append("file", audio, options.fileName ?? "recording.wav");
    const response = await this.client.hostedRequest("/audio/transcriptions", {method:"POST", body, signal:options.signal});
    const value = await response.json() as {text?:unknown};
    if (typeof value.text !== "string") throw new Error("Invalid transcription response");
    return value.text;
  }
  async testConnection(): Promise<void> { await this.transcribe(createSilentWav()); }
}
export class HostedSearchProvider implements WebSearchProvider {
  readonly id = "hosted" as const;
  constructor(private readonly client: MembershipClient) {}
  async search(query: string, options: WebSearchOptions = {}): Promise<WebSearchResponse> {
    const response = await this.client.hostedRequest("/search", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({query, max_results:options.maxResults ?? 5}), signal:options.signal});
    const value = await response.json() as {results:WebSearchResult[]};
    if (!Array.isArray(value.results)) throw new Error("Invalid search response");
    return {provider:this.id, query, results:value.results, searchedAt:new Date().toISOString(), truncated:false};
  }
}

/** Bound provider context only; persisted tool output remains intact. */
export function boundedToolContent(content: string): string {
  const bytes = new TextEncoder().encode(content);
  if (bytes.length <= 6000) return content;
  const prefix = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 6000)).replace(/\uFFFD$/, "");
  return prefix + "\n[Tool output truncated for context. This is a partial result, not complete JSON. Use a narrower query or read a smaller section if more detail is needed.]";
}
