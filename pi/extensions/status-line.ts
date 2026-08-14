/**
 * Colored status footer
 *
 * Replaces the built-in footer (via ctx.ui.setFooter) with the same two lines
 * and the same metrics — nothing added — but color-codes values so they read
 * differently from labels:
 *
 *   line 1: ~/dotfiles · main · (opencode-go) deepseek-v4-flash · high
 *   line 2:                                 ↑1.2k ↓3.4k R2k W1k CH87% $0.023 42%/128k
 *
 * Color scheme (same metrics as the default footer):
 *   - ↑ input:       dim symbol, muted value
 *   - ↓ output:      dim symbol, green value
 *   - R/W cache:     dim
 *   - CH hit rate:   dim label, yellow value
 *   - $ cost:        accent
 *   - ctx %:         green <70%, yellow 70-90%, red >90%
 *   - model:         accent + bold
 *   - provider:      muted, next to model name
 *   - think level:   yellow value (no "think:" label, color differentiates)
 */

import { isAbsolute, relative, resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

interface UsageLike {
  input?: number;
  output?: number;
  cacheRead?: number;
  cacheWrite?: number;
  cost?: { total?: number };
}

export default function (pi: ExtensionAPI) {
  const state = {
    modelId: undefined as string | undefined,
    modelProvider: undefined as string | undefined,
    modelReasoning: false,
    thinkingLevel: "off",
  };

  let ctx: any = undefined;
  let tuiRef: any = undefined;

  function formatTokens(count: number): string {
    if (count < 1000) return count.toString();
    if (count < 10000) return `${(count / 1000).toFixed(1)}k`;
    if (count < 1_000_000) return `${Math.round(count / 1000)}k`;
    if (count < 10_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
    return `${Math.round(count / 1_000_000)}M`;
  }

  function formatCwdForFooter(cwd: string, home?: string): string {
    if (!home) return cwd;
    const resolvedCwd = resolve(cwd);
    const resolvedHome = resolve(home);
    const relativeToHome = relative(resolvedHome, resolvedCwd);
    const isInsideHome =
      relativeToHome === "" ||
      (relativeToHome !== ".." &&
        !relativeToHome.startsWith(`..${sep}`) &&
        !isAbsolute(relativeToHome));
    if (!isInsideHome) return cwd;
    return relativeToHome === "" ? "~" : `~${sep}${relativeToHome}`;
  }

  function accumulateUsage(entries: readonly any[]) {
    const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    let latestCacheHitRate: number | undefined;
    const add = (u?: UsageLike) => {
      if (!u) return;
      totals.input += u.input ?? 0;
      totals.output += u.output ?? 0;
      totals.cacheRead += u.cacheRead ?? 0;
      totals.cacheWrite += u.cacheWrite ?? 0;
      totals.cost += u.cost?.total ?? 0;
    };
    for (const entry of entries) {
      if (entry.type === "message" && entry.message.role === "assistant") {
        const u = entry.message.usage as UsageLike | undefined;
        add(u);
        if (u) {
          const latestPromptTokens = (u.input ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0);
          if (latestPromptTokens > 0) {
            latestCacheHitRate = ((u.cacheRead ?? 0) / latestPromptTokens) * 100;
          }
        }
      } else if (entry.type === "message" && entry.message.role === "toolResult") {
        add(entry.message.usage as UsageLike | undefined);
      } else if ((entry.type === "branch_summary" || entry.type === "compaction") && entry.usage) {
        add(entry.usage as UsageLike);
      }
    }
    return { totals, latestCacheHitRate };
  }

  function init(c: any) {
    ctx = c;
    state.modelId = c.model?.id;
    state.modelProvider = c.model?.provider;
    state.modelReasoning = !!c.model?.reasoning;
    state.thinkingLevel = c.thinkingLevel ?? "off";

    c.ui.setFooter((tui: any, theme: any, footerData: any) => {
      tuiRef = tui;
      const unsubBranch = footerData.onBranchChange(() => tui.requestRender());

      return {
        invalidate() {},
        dispose() {
          unsubBranch();
        },
        render(width: number): string[] {
          const t = theme;

          // ---- Line 1: path · branch · model · thinking (left) ----
          const leftParts: string[] = [];
          leftParts.push(
            t.fg(
              "dim",
              formatCwdForFooter(
                ctx.sessionManager.getCwd(),
                process.env.HOME || process.env.USERPROFILE
              )
            )
          );
          const branch = footerData.getGitBranch();
          if (branch) leftParts.push(t.fg("muted", branch));
          const modelPart = state.modelId
            ? t.fg("accent", t.bold(state.modelId))
            : t.fg("dim", "no-model");
          if (footerData.getAvailableProviderCount() > 1 && state.modelProvider) {
            leftParts.push(`${t.fg("muted", `(${state.modelProvider})`)} ${modelPart}`);
          } else {
            leftParts.push(modelPart);
          }
          if (state.modelReasoning) {
            leftParts.push(t.fg("warning", state.thinkingLevel));
          }
          const leftSide = leftParts.join(t.fg("dim", " · "));

          let topLine = leftSide;
          if (visibleWidth(topLine) > width) {
            topLine = truncateToWidth(topLine, width, "...");
          }

          // ---- Line 2: same metrics as the default footer, colored ----
          const { totals, latestCacheHitRate } = accumulateUsage(ctx.sessionManager.getEntries());
          const statsParts: string[] = [];

          if (totals.input) {
            statsParts.push(`${t.fg("dim", "↑")}${t.fg("muted", formatTokens(totals.input))}`);
          }
          if (totals.output) {
            statsParts.push(`${t.fg("dim", "↓")}${t.fg("success", formatTokens(totals.output))}`);
          }
          if (totals.cacheRead) {
            statsParts.push(`${t.fg("dim", "R")}${t.fg("dim", formatTokens(totals.cacheRead))}`);
          }
          if (totals.cacheWrite) {
            statsParts.push(`${t.fg("dim", "W")}${t.fg("dim", formatTokens(totals.cacheWrite))}`);
          }
          if ((totals.cacheRead > 0 || totals.cacheWrite > 0) && latestCacheHitRate !== undefined) {
            statsParts.push(
              `${t.fg("dim", "CH")}${t.fg("warning", `${latestCacheHitRate.toFixed(1)}%`)}`
            );
          }
          if (totals.cost) {
            statsParts.push(t.fg("accent", `$${totals.cost.toFixed(3)}`));
          }

          const contextUsage = ctx.getContextUsage?.();
          const contextWindow = contextUsage?.contextWindow ?? ctx.model?.contextWindow ?? 0;
          const percent = contextUsage?.percent;
          if (percent != null) {
            const display = `${percent.toFixed(1)}%/${formatTokens(contextWindow)}`;
            const color = percent > 90 ? "error" : percent > 70 ? "warning" : "success";
            statsParts.push(t.fg(color, display));
          } else if (contextWindow) {
            statsParts.push(t.fg("dim", `?/${formatTokens(contextWindow)}`));
          }

          const statsText = statsParts.join(" ");
          // Right-aligned on line 2
          const statsWidth = visibleWidth(statsText);
          let statsLine: string;
          if (statsWidth > width) {
            statsLine = truncateToWidth(statsText, width, "...");
          } else {
            statsLine = " ".repeat(width - statsWidth) + statsText;
          }

          return [topLine, statsLine];
        },
      };
    });
  }

  pi.on("session_start", async (_event, c) => init(c));

  pi.on("model_select", async (event) => {
    state.modelId = event.model.id;
    state.modelProvider = event.model.provider;
    state.modelReasoning = !!event.model.reasoning;
    tuiRef?.requestRender();
  });

  pi.on("thinking_level_select", async (event) => {
    state.thinkingLevel = event.level;
    tuiRef?.requestRender();
  });
}
