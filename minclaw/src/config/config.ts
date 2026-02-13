/**
 * Configuration - Maps to OpenClaw's config system.
 *
 * In OpenClaw, configuration is managed by:
 *   - src/config/ (136 files!) handling every aspect of the system
 *   - ~/.openclaw/openclaw.json (primary config file)
 *   - config.get / config.set / config.apply RPC methods
 *
 * OpenClaw's config covers:
 *   - Model selection (provider + model ID)
 *   - Auth profiles (multiple API keys with rotation)
 *   - Channel-specific settings (per-platform policies)
 *   - Agent definitions (multi-agent routing)
 *   - DM policies (pairing mode vs open mode)
 *   - Sandbox configuration (Docker isolation for groups)
 *   - Tailscale integration (Serve/Funnel for remote access)
 *   - Skill registry settings
 *   - Cron job definitions
 *   - Tool policies (enabled/disabled per context)
 *
 * Minimal config requires just the model:
 *   { "model": "claude-sonnet-4-5-20250929" }
 *
 * MinClaw simplifies to essential settings: model, API key, workspace dir.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

export interface Config {
  /** LLM model to use (default: claude-sonnet-4-5-20250929) */
  model: string;
  /** Anthropic API key */
  apiKey: string;
  /** Agent display name */
  agentName: string;
  /** Workspace directory for files and sessions */
  workspaceDir: string;
  /** Gateway WebSocket port */
  gatewayPort: number;
}

const DEFAULT_WORKSPACE = path.join(os.homedir(), ".minclaw");
const CONFIG_FILE = "config.json";

/**
 * Load configuration with cascading priority:
 *   1. Environment variables (highest priority)
 *   2. Config file (~/.minclaw/config.json)
 *   3. Defaults (lowest priority)
 *
 * OpenClaw equivalent: Config loading in src/config/
 * OpenClaw uses a much more elaborate system with schema validation,
 * config migrations, and live config.apply for runtime changes.
 */
export function loadConfig(): Config {
  const workspaceDir =
    process.env.MINCLAW_WORKSPACE || DEFAULT_WORKSPACE;

  // Ensure workspace exists
  if (!fs.existsSync(workspaceDir)) {
    fs.mkdirSync(workspaceDir, { recursive: true });
  }

  // Load config file if it exists
  const configPath = path.join(workspaceDir, CONFIG_FILE);
  let fileConfig: Partial<Config> = {};
  if (fs.existsSync(configPath)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    } catch {
      console.warn(`[config] Failed to parse ${configPath}`);
    }
  }

  return {
    model:
      process.env.MINCLAW_MODEL ||
      fileConfig.model ||
      "claude-sonnet-4-5-20250929",
    apiKey:
      process.env.ANTHROPIC_API_KEY ||
      fileConfig.apiKey ||
      "",
    agentName:
      process.env.MINCLAW_AGENT_NAME ||
      fileConfig.agentName ||
      "MinClaw",
    workspaceDir,
    gatewayPort:
      parseInt(process.env.MINCLAW_PORT || "") ||
      fileConfig.gatewayPort ||
      18789,
  };
}

/**
 * Save config to disk.
 *
 * OpenClaw equivalent: config.set RPC method
 */
export function saveConfig(config: Config): void {
  const configPath = path.join(config.workspaceDir, CONFIG_FILE);
  const toSave = { ...config };
  // Don't persist the API key to file for security
  // (OpenClaw: API keys are stored in auth profiles, not plain config)
  delete (toSave as any).apiKey;
  fs.writeFileSync(configPath, JSON.stringify(toSave, null, 2));
}
