/**
 * GitHub Integration Configuration
 *
 * Status map, custom field definitions, TX signing policy,
 * Andamio status labels, and webhook config constants.
 */

import type {
  StatusTransition,
  AndamioStatusLabel,
  TaskStatus,
} from "~/lib/github/types";

// =============================================================================
// GitHub Project Status → Andamio Action Mapping
// =============================================================================

/**
 * Maps GitHub Project column/status values to Andamio status transitions.
 * These are the standard column names expected on the GitHub Project board.
 */
export const STATUS_TRANSITIONS: StatusTransition[] = [
  {
    fromStatus: null,
    toStatus: "Todo",
    action: "create_draft_task",
    serverAutoSign: false, // No TX needed, just DB
    description: "Create a draft task in Andamio when issue added to project",
  },
  {
    fromStatus: "Todo",
    toStatus: "Ready",
    action: "publish_task",
    serverAutoSign: true,
    description: "Publish task on-chain (server wallet auto-signs)",
  },
  {
    fromStatus: "Ready",
    toStatus: "In Progress",
    action: "commit_contributor",
    serverAutoSign: true,
    description: "Lock contributor into task (server wallet auto-signs)",
  },
  {
    fromStatus: "In Progress",
    toStatus: "In Review",
    action: "submit_evidence",
    serverAutoSign: true,
    description: "Submit evidence on-chain (server wallet auto-signs)",
  },
  {
    fromStatus: "In Review",
    toStatus: "Done",
    action: "assess_accept",
    serverAutoSign: false, // Requires manager wallet
    description: "Accept assessment — requires manager wallet signature",
  },
  {
    fromStatus: "In Review",
    toStatus: "Rejected",
    action: "assess_refuse",
    serverAutoSign: false, // Requires manager wallet
    description: "Refuse assessment — requires manager wallet signature",
  },
];

// =============================================================================
// GitHub Custom Field Definitions
// =============================================================================

/**
 * Custom fields we create on the GitHub Project V2.
 * Names must be unique within the project.
 */
export const GITHUB_CUSTOM_FIELDS = {
  andamioStatus: {
    name: "Andamio Status",
    dataType: "SINGLE_SELECT" as const,
    options: [
      "Draft",
      "On-Chain",
      "Committed",
      "Submitted",
      "Accepted",
      "Refused",
    ] as AndamioStatusLabel[],
  },
  taskHash: {
    name: "Andamio Task Hash",
    dataType: "TEXT" as const,
  },
  txHash: {
    name: "Andamio TX Hash",
    dataType: "TEXT" as const,
  },
  reward: {
    name: "Andamio Reward",
    dataType: "NUMBER" as const,
  },
  expiration: {
    name: "Expiration",
    dataType: "DATE" as const,
  },
} as const;

// =============================================================================
// TX Signing Policy
// =============================================================================

/**
 * Which TX types the server wallet can auto-sign vs.
 * which require the manager's browser wallet.
 */
export const TX_SIGNING_POLICY = {
  /** These TX types can be auto-signed by the server wallet */
  serverSigned: [
    "create_draft_task", // Actually no TX, just API call
    "publish_task", // Metadata only, ~0.2 ADA fee
    "commit_contributor", // Commitment only, ~0.2 ADA fee
    "submit_evidence", // Evidence hash, ~0.2 ADA fee
  ] as const,

  /** These TX types ALWAYS require the manager's wallet */
  managerSigned: [
    "assess_accept", // Treasury payout, up to N ADA
    "assess_refuse", // No payout, but on-chain record
  ] as const,
} as const;

// =============================================================================
// Andamio Status → Task Status Mapping
// =============================================================================

/**
 * Maps Andamio status labels (shown on GitHub) to internal task statuses.
 */
export const ANDAMIO_STATUS_TO_TASK_STATUS: Record<
  AndamioStatusLabel,
  TaskStatus
> = {
  Draft: "draft",
  "On-Chain": "on_chain",
  Committed: "committed",
  Submitted: "submitted",
  Accepted: "accepted",
  Refused: "refused",
};

/**
 * Maps internal task statuses to Andamio status labels (for GitHub display).
 */
export const TASK_STATUS_TO_ANDAMIO_LABEL: Partial<
  Record<TaskStatus, AndamioStatusLabel>
> = {
  draft: "Draft",
  on_chain: "On-Chain",
  committed: "Committed",
  submitted: "Submitted",
  accepted: "Accepted",
  refused: "Refused",
  // "publishing" has no label — it's a transient state
};

// =============================================================================
// Webhook Configuration
// =============================================================================

/**
 * GitHub webhook events we listen for.
 */
export const WEBHOOK_EVENTS = [
  "projects_v2_item",
  "issues",
  "pull_request",
] as const;

/**
 * Regex for parsing "Fixes #N" / "Closes #N" from PR bodies.
 * Captures the issue number.
 */
export const PR_ISSUE_LINK_REGEX =
  /(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?)\s+#(\d+)/gi;

// =============================================================================
// Timing Constants
// =============================================================================

export const GITHUB_CONFIG = {
  /** How long pending approvals remain valid before expiring */
  approvalExpiryHours: 24,

  /** Polling interval for sync status in the frontend (ms) */
  syncStatusPollInterval: 10_000,

  /** Max retries for GitHub API calls on transient errors */
  maxRetries: 3,

  /** Installation token cache duration (slightly under GitHub's 1-hour limit) */
  installationTokenTtlMs: 55 * 60 * 1000, // 55 minutes

  /** GitHub expects webhook responses within this time */
  webhookTimeoutMs: 10_000,

  /** SQLite database file path (relative to project root) */
  dbPath: "data/github-bridge.db",
} as const;
