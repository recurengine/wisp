import { MembershipClient } from "./MembershipClient";
import { OpenAiCompatibleProvider } from "../providers/OpenAiCompatibleProvider";
import type { LiteAgentProvider, LiteAgentProviderRequest, LiteAgentProviderEvent } from "../core/LiteAgentTypes";
import type { TranscriptionProvider, TranscriptionOptions } from "../voice/VoiceTypes";
import { createSilentWav } from "../voice/TestAudio";
import type { WebSearchProvider, WebSearchOptions, WebSearchResponse, WebSearchResult } from "../websearch/WebSearchTypes";

export class HostedChatProvider implements LiteAgentProvider {
  constructor(private readonly client: MembershipClient) {}
  async *stream(request: LiteAgentProviderRequest): AsyncIterable<LiteAgentProviderEvent> {
    const provider = new OpenAiCompatibleProvider({baseUrl: this.client.config.api + "/api/hosted", apiKey: "", model: "", strictStream: true, maxTokens: 2048,
      transport: async (_url, init = {}) => {
        const body = fitHostedChatBody(String(init.body));
        return this.client.hostedRequest("/chat/completions", {...init, body});
      }});
    const messages = request.messages;
    const current = messages.map(message => message.role).lastIndexOf("user");
    if ((messages[current]?.attachments?.length ?? 0) > 4) throw new Error("每次最多发送 4 张图片。");
    let encodedSize = 0;
    yield* provider.stream({...request, messages, loadImage: async attachment => {
      if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(attachment.mimeType))
        throw new Error("请使用 PNG、JPEG、GIF 或 WebP 图片。");
      const data = await request.loadImage?.(attachment);
      if (!data) throw new Error("无法读取图片，请重新添加附件。");
      encodedSize += data.length;
      if (encodedSize > 8 * 1024 * 1024) throw new Error("图片过大，请压缩后重试。");
      return data;
    }});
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

// The gateway reserves 4096 bytes and adds the default model and streaming options.
const HOSTED_BODY_BUDGET = 128000 - 4096 - 256;
const HOSTED_MAX_MESSAGES = 256;
const encoder = new TextEncoder();

type HostedMessage = {
  role: LiteAgentProviderRequest["messages"][number]["role"];
  content?: string | Array<{type: "text"; text: string} | {type: "image_url"; image_url: {url: string}}>;
  name?: string;
};

function gatewayJsonSize(value: unknown): number {
  // Go's JSON encoder escapes these characters when it serializes the upstream request.
  return encoder.encode(JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, "\\u0000")).length;
}

function fitHostedChatBody(wireBody: string): string {
  const body = JSON.parse(wireBody) as {tool_choice?: string; messages: HostedMessage[]};
  delete body.tool_choice;
  const messages = body.messages;
  const sizes = messages.map((message) => {
    delete message.name;
    if (message.role === "tool" && typeof message.content === "string") {
      message.content = boundedToolContent(message.content);
    }
    if (Array.isArray(message.content)) {
      // The gateway replaces each data URL with a 1024-token image reservation.
      const content = message.content.map(part => part.type === "image_url"
        ? {type: part.type, image_url: {url: "x".repeat(1024)}} : part);
      return gatewayJsonSize({...message, content}) + 1;
    }
    return gatewayJsonSize(message) + 1; // Include a separator per message as headroom.
  });
  let size = gatewayJsonSize({...body, messages: []}) + sizes.reduce((sum, bytes) => sum + bytes, 0);
  let keptCount = messages.length;
  const firstTurn = messages.findIndex((message) => message.role === "user");
  let keepFrom = firstTurn;
  for (let i = firstTurn + 1; firstTurn >= 0 && i < messages.length; i++) {
    if (size <= HOSTED_BODY_BUDGET && keptCount <= HOSTED_MAX_MESSAGES) break;
    if (messages[i].role !== "user") continue;
    while (keepFrom < i) {
      size -= sizes[keepFrom++];
      keptCount--;
    }
  }
  if (keepFrom > firstTurn) {
    messages.splice(firstTurn, keepFrom - firstTurn);
    sizes.splice(firstTurn, keepFrom - firstTurn);
  }
  // Leave every tool response paired with its call and shorten older results first.
  for (const limit of [1024, 0]) {
    for (let i = 0; i < messages.length && size > HOSTED_BODY_BUDGET; i++) {
      const message = messages[i];
      if (message.role !== "tool" || typeof message.content !== "string") continue;
      const content = limit === 0
        ? "[Earlier tool result omitted for context. Do not assume what it contained.]"
        : boundedToolContent(message.content, limit);
      const bytes = gatewayJsonSize({...message, content}) + 1;
      if (bytes >= sizes[i]) continue;
      message.content = content;
      size += bytes - sizes[i];
      sizes[i] = bytes;
    }
  }
  if (size > HOSTED_BODY_BUDGET || keptCount > HOSTED_MAX_MESSAGES) {
    throw new Error("本轮请求仍超过托管上下文上限，请拆分任务或减少本轮提供的内容。");
  }
  const result = JSON.stringify(body);
  if (encoder.encode(result).length > 8 * 1024 * 1024) throw new Error("图片过大，请压缩后重试。");
  return result;
}

/** Bound provider context only; persisted tool output remains intact. */
export function boundedToolContent(content: string, maxBytes = 6000): string {
  const bytes = encoder.encode(content);
  if (bytes.length <= maxBytes) return content;
  const prefix = new TextDecoder().decode(bytes.subarray(0, maxBytes), {stream: true});
  return prefix + "\n[Tool output truncated for context. This is a partial result, not complete JSON. Use a narrower query or read_note with offset and limit if more detail is needed.]";
}
