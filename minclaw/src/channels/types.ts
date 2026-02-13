/**
 * Channel Types - Maps to OpenClaw's channel abstraction layer.
 *
 * In OpenClaw, channels are messaging platform integrations:
 *   - 8 built-in: telegram, whatsapp, discord, irc, googlechat, slack, signal, imessage
 *   - 35+ extensions: matrix, teams, line, zalo, twitch, nostr, etc.
 *
 * Each channel in OpenClaw defines a "ChannelDock" (src/channels/dock.ts) with:
 *   - capabilities: Supported chat types (direct, group, channel, thread)
 *   - outbound: Text chunk size limits (Telegram 4000, Discord 2000, IRC 350)
 *   - streaming: Coalescing defaults for partial message delivery
 *   - commands: Platform-specific command adapters
 *   - mentions: Mention strip patterns
 *   - threading: Reply mode and tool context builders
 *   - groups: Group mention and tool policy resolvers
 *
 * The channel lifecycle is managed by ChannelManager:
 *   startChannel()  -> Resolve accounts, create AbortControllers, call plugin.gateway.startAccount()
 *   stopChannel()   -> Trigger abort, call stopAccount() hook, await cleanup
 *   markChannelLoggedOut() -> Update state when auth expires
 *
 * MinClaw defines the Channel interface and implements a Console channel.
 */

/**
 * Inbound message from any channel.
 *
 * OpenClaw equivalent: MsgContext (normalized message with sender identity,
 * channel ID, peer info, attachments, and platform-specific metadata).
 *
 * In OpenClaw, each channel plugin normalizes platform-specific events
 * (e.g., Baileys WhatsApp message, grammY Telegram update) into this
 * common format before routing.
 */
export interface InboundMessage {
  /** Unique message ID */
  id: string;
  /** Channel this message came from */
  channelId: string;
  /** Sender identifier (phone number, username, etc.) */
  senderId: string;
  /** Human-readable sender name */
  senderName: string;
  /** Whether the sender is the owner (primary user) */
  senderIsOwner: boolean;
  /** Peer type: direct message or group */
  peerKind: "direct" | "group";
  /** Peer identifier (DM partner ID or group ID) */
  peerId: string;
  /** Message text content */
  text: string;
  /** Optional image attachments */
  images?: string[];
  /** Timestamp */
  timestamp: Date;
}

/**
 * Outbound message to send via a channel.
 *
 * OpenClaw equivalent: The payload in onBlockReply callback.
 * Includes text, optional media URLs, voice flag, and replyToId.
 */
export interface OutboundMessage {
  /** Target peer ID */
  peerId: string;
  /** Message text */
  text: string;
  /** Reply to a specific message ID */
  replyToId?: string;
}

/**
 * Channel dock capabilities.
 *
 * OpenClaw equivalent: ChannelDock (dock.ts)
 * Defines what a channel can do: chat types, message size limits, etc.
 */
export interface ChannelDock {
  /** Channel identifier */
  id: string;
  /** Human-readable name */
  name: string;
  /** Maximum outbound message length (for chunking) */
  maxMessageLength: number;
  /** Supported peer kinds */
  supportedPeerKinds: ("direct" | "group")[];
}

/**
 * Channel interface - the contract every channel must implement.
 *
 * OpenClaw equivalent: Channel plugins implement gateway hooks:
 *   plugin.gateway.startAccount() - Start receiving messages
 *   plugin.gateway.stopAccount()  - Stop and cleanup
 *
 * The channel is responsible for:
 *   1. Connecting to the messaging platform
 *   2. Receiving messages and normalizing them to InboundMessage
 *   3. Calling the onMessage callback to route to the gateway
 *   4. Sending outbound messages back to the platform
 */
export interface Channel {
  /** Channel dock (capabilities and metadata) */
  dock: ChannelDock;

  /** Start the channel (connect to platform) */
  start(onMessage: (msg: InboundMessage) => void): Promise<void>;

  /** Stop the channel (disconnect, cleanup) */
  stop(): Promise<void>;

  /** Send a message through this channel */
  send(msg: OutboundMessage): Promise<void>;

  /** Get channel status */
  getStatus(): ChannelStatus;
}

export interface ChannelStatus {
  id: string;
  name: string;
  state: "connected" | "disconnected" | "error";
  connectedAt?: Date;
  error?: string;
}
