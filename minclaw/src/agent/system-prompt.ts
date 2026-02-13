/**
 * System Prompt Builder - Maps to OpenClaw's system-prompt.ts
 *
 * In OpenClaw, buildEmbeddedSystemPrompt() composes the system prompt from
 * many sources:
 *
 *   1. Workspace notes and context files (AGENTS.md, SOUL.md, TOOLS.md)
 *   2. Agent behavior settings (thinking level, reasoning level, verbose level)
 *   3. Runtime details (host OS, architecture, model, channel capabilities)
 *   4. Tool names and summaries
 *   5. Skill prompts (from SKILL.md files in the skill registry)
 *   6. User context (timezone, time format, locale)
 *   7. Memory citation mode
 *   8. Extra prompts (heartbeat instructions, TTS mode, reaction mode)
 *
 * The system prompt is what gives the agent its "personality" and capabilities.
 * OpenClaw calls it the "soul" of the agent.
 *
 * Key files that customize behavior:
 *   - SOUL.md: Agent personality and behavior guidelines
 *   - AGENTS.md: Multi-agent routing rules
 *   - TOOLS.md: Custom tool usage instructions
 *
 * MinClaw composes a simplified system prompt with the same structure.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

export interface SystemPromptParams {
  /** Agent display name */
  agentName: string;
  /** Model being used */
  model: string;
  /** Workspace directory path */
  workspaceDir: string;
  /** Available tool names */
  toolNames: string[];
  /** Channel the message came from */
  channel: string;
  /** Sender name */
  senderName?: string;
}

/**
 * Build the system prompt for the agent.
 *
 * OpenClaw equivalent: buildEmbeddedSystemPrompt() in system-prompt.ts
 *
 * The prompt is composed in sections, mirroring OpenClaw's structure:
 *   1. Identity (who the agent is)
 *   2. Workspace context (SOUL.md, TOOLS.md overrides)
 *   3. Runtime environment (OS, model, channel)
 *   4. Tool instructions
 *   5. Behavioral guidelines
 */
export function buildSystemPrompt(params: SystemPromptParams): string {
  const sections: string[] = [];

  // ── Section 1: Identity ──
  // (OpenClaw: Agent name from config + SOUL.md personality)
  sections.push(
    `You are ${params.agentName}, a helpful AI assistant running locally via MinClaw.`
  );

  // ── Section 2: Workspace Context ──
  // (OpenClaw: Reads SOUL.md, AGENTS.md, TOOLS.md from workspace)
  const soulPath = path.join(params.workspaceDir, "SOUL.md");
  if (fs.existsSync(soulPath)) {
    const soul = fs.readFileSync(soulPath, "utf-8").trim();
    sections.push(`## Agent Personality\n${soul}`);
  }

  const toolsPath = path.join(params.workspaceDir, "TOOLS.md");
  if (fs.existsSync(toolsPath)) {
    const toolsDoc = fs.readFileSync(toolsPath, "utf-8").trim();
    sections.push(`## Custom Tool Instructions\n${toolsDoc}`);
  }

  // ── Section 3: Runtime Environment ──
  // (OpenClaw: host OS, architecture, model, channel capabilities)
  sections.push(
    `## Environment`,
    `- OS: ${os.platform()} ${os.arch()}`,
    `- Model: ${params.model}`,
    `- Channel: ${params.channel}`,
    `- Workspace: ${params.workspaceDir}`,
    `- Time: ${new Date().toISOString()}`
  );

  if (params.senderName) {
    sections.push(`- User: ${params.senderName}`);
  }

  // ── Section 4: Available Tools ──
  // (OpenClaw: tool names and summaries injected into prompt)
  if (params.toolNames.length > 0) {
    sections.push(
      `## Available Tools`,
      `You have access to: ${params.toolNames.join(", ")}`,
      `Use tools when helpful. Always explain what you're doing.`
    );
  }

  // ── Section 5: Behavioral Guidelines ──
  // (OpenClaw: Extensive guidelines from SOUL.md + hardcoded defaults)
  sections.push(
    `## Guidelines`,
    `- Be concise and helpful.`,
    `- Use tools to take actions when asked.`,
    `- If a task requires multiple steps, explain your plan first.`,
    `- Always confirm before making destructive changes.`,
    `- Respond in the language the user writes in.`
  );

  return sections.join("\n\n");
}
