/**
 * Colorful status line
 *
 * Shows live metrics in the footer with each metric color-coded:
 *   ● model • ctx:42% • in:12.3k out:4.5k • $0.023 • think:high • turn:3
 *
 * Color scheme (values vs. dim labels):
 *   - status dot:  dim idle / accent spinning / red error
 *   - model:       accent + bold
 *   - ctx %:       green <70%, yellow 70-89%, red >=90%
 *   - input tokens: muted
 *   - output tokens: success (green)
 *   - cost:        accent
 *   - thinking:    warning (yellow)
 *   - turn count:  muted
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export default function (pi: ExtensionAPI) {
  const state = {
    modelId: undefined as string | undefined,
    thinkingLevel: "off",
    turn: 0,
    input: 0,
    output: 0,
    cost: 0,
    status: "idle" as "idle" | "working" | "error",
    spinnerIndex: 0,
  };

  let ctx: any = undefined;
  let spinnerTimer: ReturnType<typeof setInterval> | undefined;

  function fmtTokens(n: number): string {
    if (!n || n <= 0) return "0";
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
    return String(Math.round(n));
  }

  function fmtCost(c: number): string {
    if (!c || c <= 0) return "";
    if (c < 0.0001) return "<$0.0001";
    return `$${c.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  }

  function ctxColor(percent: number): string {
    if (percent >= 90) return "error";
    if (percent >= 70) return "warning";
    return "success";
  }

  function render() {
    if (!ctx) return;
    const t = ctx.ui.theme;
    const sep = ` ${t.fg("dim", "•")} `;
    const parts: string[] = [];

    // Status indicator
    if (state.status === "working") {
      const frame = SPINNER_FRAMES[state.spinnerIndex % SPINNER_FRAMES.length];
      parts.push(t.fg("accent", frame));
    } else if (state.status === "error") {
      parts.push(t.fg("error", "✖"));
    } else {
      parts.push(t.fg("dim", "●"));
    }

    // Model
    if (state.modelId) {
      parts.push(t.fg("accent", t.bold(state.modelId)));
    }

    // Context usage %
    const usage = ctx.getContextUsage?.();
    if (usage?.percent != null) {
      parts.push(
        `${t.fg("dim", "ctx")}:${t.fg(ctxColor(usage.percent), `${Math.round(usage.percent)}%`)}`
      );
    }

    // Tokens from last response
    if (state.input > 0 || state.output > 0) {
      parts.push(
        `${t.fg("dim", "in")}:${t.fg("muted", fmtTokens(state.input))}`,
        `${t.fg("dim", "out")}:${t.fg("success", fmtTokens(state.output))}`
      );
    }

    // Cost
    const cost = fmtCost(state.cost);
    if (cost) parts.push(t.fg("accent", cost));

    // Thinking level
    parts.push(`${t.fg("dim", "think")}:${t.fg("warning", state.thinkingLevel)}`);

    // Turn count
    parts.push(`${t.fg("dim", "turn")}:${t.fg("muted", String(state.turn))}`);

    ctx.ui.setStatus("status-line", parts.join(sep));
  }

  function setStatus(s: "idle" | "working" | "error") {
    state.status = s;
    if (s === "working") {
      if (!spinnerTimer) {
        spinnerTimer = setInterval(() => {
          state.spinnerIndex++;
          render();
        }, 120);
      }
    } else if (spinnerTimer) {
      clearInterval(spinnerTimer);
      spinnerTimer = undefined;
    }
    render();
  }

  function init(c: any) {
    ctx = c;
    state.modelId = c.model?.id;
    state.thinkingLevel = c.thinkingLevel ?? "off";
    setStatus(c.isIdle() ? "idle" : "working");
  }

  pi.on("session_start", async (_event, c) => init(c));

  pi.on("session_shutdown", async () => {
    if (spinnerTimer) clearInterval(spinnerTimer);
    spinnerTimer = undefined;
  });

  pi.on("model_select", async (event) => {
    state.modelId = event.model.id;
    render();
  });

  pi.on("thinking_level_select", async (event) => {
    state.thinkingLevel = event.level;
    render();
  });

  pi.on("turn_start", async () => {
    state.turn++;
    render();
  });

  pi.on("message_end", async (event) => {
    if (event.message.role !== "assistant") return;
    const u = event.message.usage;
    if (!u) return;
    state.input = u.input;
    state.output = u.output;
    if (u.cost?.total) state.cost = u.cost.total;
    render();
  });

  pi.on("agent_start", async () => setStatus("working"));

  pi.on("tool_result", async (event) => {
    if (event.isError) setStatus("error");
  });

  pi.on("agent_settled", async () => setStatus("idle"));
}
