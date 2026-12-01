import { describe, it, expect } from "vitest";
import { boundedToolContent } from "../src/membership/HostedProviders";
describe("hosted tool context", () => {
 it("keeps short outputs unchanged",()=>{expect(boundedToolContent('{"ok":true}')).toBe('{"ok":true}');});
 it("bounds Chinese search results by bytes and marks partial output",()=>{const full="新闻".repeat(6000);const result=boundedToolContent(full);expect(new TextEncoder().encode(result).length).toBeLessThan(6300);expect(result).toContain("Tool output truncated");expect(result).not.toContain("�");expect(full.length).toBe(12000);});
});
