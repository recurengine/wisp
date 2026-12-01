export function formatDebugError(message: string, details?: string): string {
  const lines = [
    "Deepdian Agent debug error",
    `time: ${new Date().toISOString()}`,
    `message: ${redactSecrets(message)}`
  ];
  if (details && details !== message) lines.push(`details: ${redactSecrets(details)}`);
  return lines.join("\n");
}

export function getUserFacingError(message: string): string {
  if (/\b401\b|authentication_error|api key[^\n]*(?:invalid|failed)/i.test(message)) {
    return "Authentication failed (401). In Deepdian Agent settings, paste only the raw API key—without quotes or an ANTHROPIC_AUTH_TOKEN= prefix—then click Save changes.";
  }
  return message;
}

export function redactSecrets(value: string): string {
  return value
    .replace(/Bearer\s+[^\s]+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:sk-|tvly-)[A-Za-z0-9_.-]{8,}/g, "[REDACTED_KEY]")
    .replace(/(open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/)[A-Za-z0-9-]+/gi,"$1[REDACTED]")
    .replace(/((?:[?&#]|["']?\b)(?:access[_-]?token|refresh[_-]?token|deepdian_ticket|xsec_token|authorization|token|ticket)["']?\s*[:=]\s*["']?)[^\s,"'&}]+/gi,"$1[REDACTED]")
    .replace(
      /((?:api[-_ ]?key|ANTHROPIC_(?:AUTH_TOKEN|API_KEY))\s*["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi,
      "$1[REDACTED]"
    );
}
