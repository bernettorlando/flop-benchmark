/**
 * Session Store - Maps to OpenClaw's session management system.
 *
 * In OpenClaw, sessions are managed by several components:
 *
 * SessionManager (src/agents/pi-embedded-runner/session-manager-init.ts):
 *   - File-based persistence with header entries + message entries
 *   - byId / labelsById maps for fast lookup
 *   - leafId chain for conversation threading
 *   - Acquired via session write lock (exclusive access per session)
 *
 * Session History (src/agents/pi-embedded-runner/history.ts):
 *   - limitHistoryTurns(): Constrains conversation to last N user turns
 *   - getDmHistoryLimitFromSessionKey(): Per-user/provider turn limits
 *   - History is repaired and sanitized before each agent run
 *
 * Compaction (src/agents/pi-embedded-runner/compact.ts):
 *   - compactEmbeddedPiSession(): Summarizes old turns to reduce token count
 *   - Preserves key context while shrinking history
 *   - Triggered automatically when context window overflows (up to 3 retries)
 *
 * Session files in OpenClaw are stored in the workspace (~/.openclaw/sessions/).
 * Each session file contains structured entries with a header, message role,
 * content, tool calls, and metadata.
 *
 * MinClaw implements file-based JSON session persistence with the same
 * core concepts: session key -> file, message history, and turn limiting.
 */

import * as fs from "node:fs";
import * as path from "node:path";

/**
 * A message in the conversation history.
 *
 * OpenClaw equivalent: Message entries in the session file.
 * OpenClaw tracks: role, content, tool_calls, tool_results, thinking,
 * labels, parentId, leafId chain.
 */
export interface SessionMessage {
  role: "user" | "assistant" | "tool_result";
  content: string;
  /** Tool call info (for assistant messages that invoke tools) */
  toolCalls?: Array<{
    id: string;
    name: string;
    input: Record<string, unknown>;
  }>;
  /** Tool result (for tool_result messages) */
  toolName?: string;
  toolCallId?: string;
  timestamp: number;
}

/**
 * A session represents a conversation context.
 *
 * OpenClaw equivalent: Session file with header + message entries.
 * The header contains: sessionId, sessionKey, agentId, model, created date.
 */
export interface Session {
  sessionKey: string;
  agentId: string;
  createdAt: number;
  lastActivityAt: number;
  messages: SessionMessage[];
}

export class SessionStore {
  private sessionsDir: string;
  /** In-memory cache of active sessions */
  private sessions = new Map<string, Session>();

  constructor(workspaceDir: string) {
    this.sessionsDir = path.join(workspaceDir, "sessions");
    if (!fs.existsSync(this.sessionsDir)) {
      fs.mkdirSync(this.sessionsDir, { recursive: true });
    }
  }

  /**
   * Get or create a session by key.
   *
   * OpenClaw equivalent: SessionManager initialization in session-manager-init.ts
   * OpenClaw loads the session file, parses entries, builds byId/labelsById maps.
   * If the file doesn't exist, a new session is created.
   */
  getOrCreate(sessionKey: string, agentId: string): Session {
    // Check memory cache first
    let session = this.sessions.get(sessionKey);
    if (session) return session;

    // Try loading from disk
    const filePath = this.sessionFilePath(sessionKey);
    if (fs.existsSync(filePath)) {
      try {
        const data = fs.readFileSync(filePath, "utf-8");
        session = JSON.parse(data) as Session;
        this.sessions.set(sessionKey, session);
        return session;
      } catch {
        // Corrupted file, create new
      }
    }

    // Create new session
    session = {
      sessionKey,
      agentId,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      messages: [],
    };
    this.sessions.set(sessionKey, session);
    return session;
  }

  /**
   * Append a message to a session.
   *
   * OpenClaw: Messages are appended as entries in the session file.
   * Each entry has an ID, parentId (for threading), role, and content.
   */
  addMessage(sessionKey: string, message: SessionMessage): void {
    const session = this.sessions.get(sessionKey);
    if (!session) return;

    session.messages.push(message);
    session.lastActivityAt = Date.now();
    this.persist(sessionKey);
  }

  /**
   * Get conversation history for a session, with turn limiting.
   *
   * OpenClaw equivalent: limitHistoryTurns() in history.ts
   * Constrains conversation to the last N user turns to fit within
   * the model's context window. OpenClaw also applies per-user and
   * per-provider limits via getDmHistoryLimitFromSessionKey().
   */
  getHistory(sessionKey: string, maxTurns = 50): SessionMessage[] {
    const session = this.sessions.get(sessionKey);
    if (!session) return [];

    // Simple turn limiting: keep last N messages
    // (OpenClaw counts user turns specifically, not total messages)
    const messages = session.messages;
    if (messages.length <= maxTurns * 3) return [...messages];

    // Keep the last maxTurns worth of messages
    return messages.slice(-(maxTurns * 3));
  }

  /**
   * Compact a session by summarizing old messages.
   *
   * OpenClaw equivalent: compactEmbeddedPiSession() in compact.ts
   * Uses the LLM to summarize old conversation turns, preserving
   * key context while reducing token count. Triggered when context
   * window overflows (up to 3 retries with increasing compaction).
   *
   * MinClaw: Simple truncation (a full implementation would use
   * the LLM to generate a summary).
   */
  compact(sessionKey: string, keepLastN = 20): void {
    const session = this.sessions.get(sessionKey);
    if (!session || session.messages.length <= keepLastN) return;

    const removed = session.messages.length - keepLastN;
    session.messages = session.messages.slice(-keepLastN);
    console.log(
      `[session] Compacted ${sessionKey}: removed ${removed} old messages`
    );
    this.persist(sessionKey);
  }

  /**
   * List all sessions.
   *
   * OpenClaw equivalent: sessions.list RPC handler
   */
  listSessions(): Array<{
    sessionKey: string;
    agentId: string;
    messageCount: number;
    lastActivity: number;
  }> {
    return Array.from(this.sessions.values()).map((s) => ({
      sessionKey: s.sessionKey,
      agentId: s.agentId,
      messageCount: s.messages.length,
      lastActivity: s.lastActivityAt,
    }));
  }

  /**
   * Persist session to disk.
   *
   * OpenClaw: Session files are written incrementally (append entries).
   * MinClaw: Full JSON overwrite for simplicity.
   */
  private persist(sessionKey: string): void {
    const session = this.sessions.get(sessionKey);
    if (!session) return;

    const filePath = this.sessionFilePath(sessionKey);
    fs.writeFileSync(filePath, JSON.stringify(session, null, 2));
  }

  /**
   * Convert session key to a filesystem-safe filename.
   *
   * OpenClaw: Session files are stored at deterministic paths
   * derived from the session key.
   */
  private sessionFilePath(sessionKey: string): string {
    const safeName = sessionKey.replace(/[^a-z0-9_-]/g, "_");
    return path.join(this.sessionsDir, `${safeName}.json`);
  }
}
