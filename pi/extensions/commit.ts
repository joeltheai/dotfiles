/**
 * /commit — generate a commit message from the current git changes and commit them.
 *
 * Behavior:
 * - If there are staged changes, those are used (untracked files are listed but not included).
 * - Otherwise unstaged changes are used, and untracked files are previewed so the
 *   model can include them in the commit.
 * - The model generates the message, stages what's needed, and runs `git commit`.
 *
 * Safety:
 * - Every `git commit` run through the bash tool is confirmed interactively before
 *   it executes (TUI/RPC modes only).
 *
 * Usage:
 *   /commit — gather changes and let the model write + commit
 *   (or just ask pi to commit your changes — it can call the `commit_changes` tool itself)
 */

import { readFile } from "node:fs/promises";
import { isToolCallEventType, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const MAX_DIFF_CHARS = 60_000;
const MAX_PREVIEW_TOTAL = 40_000;
const MAX_PREVIEW_FILE = 20_000;

export default function (pi: ExtensionAPI) {
  // ---------------------------------------------------------------------------
  // Safety gate: confirm every `git commit` before it runs
  // ---------------------------------------------------------------------------
  pi.on("tool_call", async (event, ctx) => {
    if (!ctx.hasUI) return;
    if (isToolCallEventType("bash", event) && /\bgit\s+commit\b/.test(event.input.command)) {
      const ok = await ctx.ui.confirm("Commit changes?", event.input.command);
      if (!ok) return { block: true, reason: "Commit cancelled by user" };
    }
  });

  // ---------------------------------------------------------------------------
  // Gather changes: staged first, fall back to unstaged + untracked
  // ---------------------------------------------------------------------------
  type GatherResult =
    | { kind: "not-a-repo" }
    | { kind: "nothing" }
    | { kind: "commit-request"; staged: boolean; prompt: string };

  async function gather(): Promise<GatherResult> {
    const staged = await pi.exec("git", ["diff", "--cached", "--no-color"]);
    if (staged.code !== 0) return { kind: "not-a-repo" };

    const untrackedRes = await pi.exec("git", ["ls-files", "--others", "--exclude-standard"]);
    const untracked = untrackedRes.stdout
      .split("\n")
      .map((f) => f.trim())
      .filter(Boolean);

    const stagedDiff = staged.stdout.trim();
    if (stagedDiff) {
      return {
        kind: "commit-request",
        staged: true,
        prompt: stagedPrompt(limitDiff(stagedDiff), untracked),
      };
    }

    const unstaged = await pi.exec("git", ["diff", "--no-color"]);
    const unstagedDiff = unstaged.stdout.trim();
    if (!unstagedDiff && untracked.length === 0) return { kind: "nothing" };

    const preview = await previewUntracked(untracked);
    return {
      kind: "commit-request",
      staged: false,
      prompt: unstagedPrompt(limitDiff(unstagedDiff), untracked, preview),
    };
  }

  function limitDiff(diff: string): string {
    if (diff.length <= MAX_DIFF_CHARS) return diff;
    return (
      diff.slice(0, MAX_DIFF_CHARS) +
      `\n\n... [diff truncated at ${MAX_DIFF_CHARS} chars — run git diff for the rest]`
    );
  }

  async function previewUntracked(files: string[]): Promise<string> {
    if (files.length === 0) return "";
    const parts: string[] = [];
    let total = 0;
    for (const file of files) {
      if (total >= MAX_PREVIEW_TOTAL) {
        parts.push("... (more untracked files not previewed)");
        break;
      }
      parts.push(`### ${file}`);
      try {
        const data = await readFile(file);
        if (data.length > MAX_PREVIEW_FILE) {
          parts.push(`_(file too large to preview: ${data.length} bytes)_`);
        } else if (data.includes(0)) {
          parts.push("_(binary file)_");
        } else {
          const text = data.toString("utf8").trim();
          total += text.length;
          parts.push(text ? `\`\`\`\n${text}\n\`\`\`` : "_(empty file)_");
        }
      } catch (err) {
        parts.push(`_(unreadable: ${err instanceof Error ? err.message : String(err)})_`);
      }
    }
    return parts.join("\n");
  }

  const instructions = [
    "Instructions:",
    "1. Check the repo's commit style first: `git log --oneline -10`",
    "2. Write a concise single-line commit message (no trailing period) that describes the changes; match the repo's existing style if it has one",
    '3. Run `git commit -m "<message>"` with the bash tool to commit',
    "4. Reply with the commit message you used",
  ].join("\n");

  function stagedPrompt(diff: string, untracked: string[]): string {
    const lines = [
      "Generate a commit message for the changes staged in git, then commit them.",
      "",
      "Staged changes (`git diff --cached`):",
      "```diff",
      diff,
      "```",
    ];
    if (untracked.length > 0) {
      lines.push(
        "",
        `Untracked files exist but are NOT staged and will not be committed: ${untracked.join(", ")}`
      );
    }
    lines.push("", instructions);
    return lines.join("\n");
  }

  function unstagedPrompt(diff: string, untracked: string[], preview: string): string {
    const lines = [
      "Generate a commit message for the uncommitted changes below, then stage and commit them.",
      "",
      "Unstaged changes (`git diff`):",
      "```diff",
      diff || "(no unstaged changes — only untracked files)",
      "```",
    ];
    if (untracked.length > 0) {
      lines.push("", "Untracked files:", untracked.map((f) => `- ${f}`).join("\n"));
      if (preview) lines.push("", "Preview of untracked files:", "", preview);
    }
    lines.push("", instructions);
    return lines.join("\n");
  }

  // ---------------------------------------------------------------------------
  // /commit command
  // ---------------------------------------------------------------------------
  pi.registerCommand("commit", {
    description: "Generate a commit message for staged (or unstaged) changes and commit them",
    handler: async (_args, ctx) => {
      await ctx.waitForIdle();
      const result = await gather();
      switch (result.kind) {
        case "not-a-repo":
          ctx.ui.notify("Not a git repository", "error");
          return;
        case "nothing":
          ctx.ui.notify("Nothing to commit — no staged, unstaged, or untracked changes", "info");
          return;
        case "commit-request":
          ctx.ui.notify(
            `Commit request sent (${result.staged ? "staged" : "unstaged"} changes)`,
            "info"
          );
          pi.sendUserMessage(result.prompt);
      }
    },
  });

  // ---------------------------------------------------------------------------
  // commit_changes tool — the model can invoke this itself
  // ---------------------------------------------------------------------------
  pi.registerTool({
    name: "commit_changes",
    label: "Commit Changes",
    description:
      "Generate a commit message for the current git changes and commit them. " +
      "Uses staged changes if present, otherwise unstaged and untracked files. " +
      "Commits require interactive user confirmation before they execute.",
    parameters: Type.Object({}),
    async execute(_toolCallId, _params, _signal, _onUpdate, _ctx) {
      const result = await gather();
      switch (result.kind) {
        case "not-a-repo":
          return { content: [{ type: "text", text: "Not a git repository." }], details: {} };
        case "nothing":
          return {
            content: [
              {
                type: "text",
                text: "Nothing to commit — no staged, unstaged, or untracked changes.",
              },
            ],
            details: {},
          };
        case "commit-request":
          return { content: [{ type: "text", text: result.prompt }], details: {} };
      }
    },
  });
}
