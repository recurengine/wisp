# Deepdian Agent

**Put the knowledge in your notes to work.**

[简体中文](README.md) · [English](README.en.md) · [Website](https://deepdian.rrecurengine.com) · [Download](https://github.com/recurengine/wisp/releases/latest)

<img src="assets/deepdian-logo.png" alt="Deepdian Agent whale logo" width="160">

Deepdian Agent is an AI assistant for your Obsidian vault on desktop and mobile. Find notes in plain language, connect project context, extract tasks, and save useful results as local Markdown.

Use Deepdian membership for hosted services, or bring your own provider keys in the separate **BYOK** settings tab.

## See it in action

Read a meeting note, approve a write, and open the resulting action plan.

<img src="assets/deepdian-demo.gif" alt="Real desktop workflow: read a meeting note, approve the write, and save a local action plan" width="100%">

[Watch the clearer MP4](assets/deepdian-demo.mp4)

Captured with the 1.2.0 client, a test account, and fictional notes. Waiting time is edited or sped up; the tool operations and saved results are real.

<img src="assets/deepdian-desktop.png" alt="Local action plan with its source link and completed agent operations" width="100%">

Remember the content, not the filename: ask for your latest salmon diary entry and open the matching note.

<img src="assets/deepdian-search.png" alt="Natural-language search opens the matching local diary entry" width="100%">

## Features

- Search and read notes, folders, metadata, links, recent notes, and the active note.
- Summarize project context and extract tasks, owners, deadlines, and sources.
- Create or update notes after approval; find attachments and references, copy or move files, and reveal them in the file tree.
- Voice transcription, image attachments, streaming chat, and persistent conversation tabs.
- Web search and member content-capture skills for accessible Xiaohongshu and Douyin metadata and text.
- Media downloads with progress, server-configured device limits, and no exposed CDN links in chat.

## Membership or BYOK

Sign in with an email code under **Settings → Deepdian Agent → Account**. Eligible new accounts start a trial automatically. Hosted chat, transcription, search, and content skills use the same account; separate provider configuration is not required. View membership periods and remaining allowance percentages, or purchase a plan inside the plugin.

Alternatively, configure your own Claude Messages API or OpenAI-compatible provider in **BYOK**. Speech and search providers can be configured separately. API keys use Obsidian SecretStorage. Vision requires a model that supports image input.

Current plans and entitlements are available on the [website](https://deepdian.rrecurengine.com/pricing).

## Installation

Requires **Obsidian 1.13.0+**. In Community Plugins, search for **Deepdian Agent**, or **Wisp** if the directory still uses the original name. Verify the repository is `recurengine/wisp`.

For manual installation, download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/recurengine/wisp/releases/latest) into:

```text
<your-vault>/.obsidian/plugins/wisp/
```

Reload and enable Deepdian Agent. The plugin ID remains `wisp`, so existing installations keep their directory. [Installation guide](https://deepdian.rrecurengine.com/guide).

Use **Ctrl / Command + Enter** to send. Keep separate conversations for different projects.

## Privacy

Notes remain in your vault. Note excerpts needed for a response are sent to your selected provider or Deepdian hosted services. Voice, search, and content capture contact the relevant service when used. This is not an entirely offline tool.

The project has no background note synchronization or telemetry. Common keys and tokens are redacted in diagnostics; review them before sharing. For cross-device synchronization, you can use [PickPen](https://www.pickpen.net/) independently.

## Development

Node.js 18+ is required for building, not for running the plugin.

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run check:release
```

Use `npm run dev` for watch mode. `./scripts/release.sh <version>` validates, builds, commits all non-ignored changes, and publishes the branch, tag, and release; review your worktree first.

Ordinary requests use Obsidian `requestUrl`. Controlled hosted SSE and media endpoints retain browser streaming for incremental reads, bounded memory, and transport cancellation. Production code uses no Node.js or Electron APIs.

[Membership integration](docs/membership-integration.md) · [Testing](docs/TESTING.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

## License

[MIT License](LICENSE)
