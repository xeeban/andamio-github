/**
 * GitHub Integration Types
 *
 * All TypeScript types for the GitHub ↔ Andamio bridge:
 * - Database entities (SQLite rows)
 * - Webhook payload types
 * - GraphQL types for GitHub Projects V2
 * - Status engine types
 * - API response types
 */

// =============================================================================
// Task Lifecycle Status
// =============================================================================

/**
 * Valid task statuses in the bridge.
 * Matches the state machine in the spec (Section 2.6).
 */
export type TaskStatus =
  | "draft" // DB only, no TX
  | "publishing" // TX submitted, awaiting confirmation
  | "on_chain" // Task exists on-chain
  | "committed" // Contributor locked in
  | "submitted" // Evidence submitted
  | "accepted" // Assessment approved (treasury payout)
  | "refused"; // Assessment rejected (no payout)

/**
 * Valid approval statuses.
 */
export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

// =============================================================================
// Database Entities (SQLite rows)
// =============================================================================

/**
 * Links an Andamio project to a GitHub Project V2.
 * 1:1 mapping (unique on andamio_project_id).
 */
export interface ProjectLink {
  id: string;
  andamio_project_id: string;
  contributor_state_id: string;
  gh_installation_id: number;
  gh_org_login: string;
  gh_repo_name: string;
  gh_project_number: number;
  gh_project_node_id: string;
  gh_field_ids: GitHubFieldIds;
  server_wallet_address: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Raw database row for project_links (gh_field_ids stored as JSON string).
 */
export interface ProjectLinkRow {
  id: string;
  andamio_project_id: string;
  contributor_state_id: string;
  gh_installation_id: number;
  gh_org_login: string;
  gh_repo_name: string;
  gh_project_number: number;
  gh_project_node_id: string;
  gh_field_ids: string; // JSON string
  server_wallet_address: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Maps a GitHub issue to an Andamio task.
 */
export interface TaskMapping {
  id: string;
  project_link_id: string;
  gh_issue_node_id: string;
  gh_issue_number: number;
  gh_project_item_id: string;
  andamio_task_hash: string | null;
  andamio_task_index: number | null;
  task_status: TaskStatus;
  reward_lovelace: number | null;
  last_synced_at: string;
  last_gh_event_id: string | null;
}

/**
 * Pending high-value TX that requires manager wallet signature.
 */
export interface PendingApproval {
  id: string;
  project_link_id: string;
  task_mapping_id: string;
  tx_type: string;
  tx_params: Record<string, unknown>;
  status: ApprovalStatus;
  gh_issue_number: number;
  created_at: string;
  expires_at: string;
}

/**
 * Raw database row for pending_approvals (tx_params stored as JSON string).
 */
export interface PendingApprovalRow {
  id: string;
  project_link_id: string;
  task_mapping_id: string;
  tx_type: string;
  tx_params: string; // JSON string
  status: ApprovalStatus;
  gh_issue_number: number;
  created_at: string;
  expires_at: string;
}

/**
 * Links a GitHub user to an Andamio alias/wallet.
 */
export interface UserLink {
  id: string;
  gh_user_id: number;
  gh_login: string;
  andamio_alias: string;
  andamio_wallet_address: string | null;
  linked_at: string;
}

// =============================================================================
// GitHub Projects V2 Custom Fields
// =============================================================================

/**
 * IDs for the custom fields we create on the GitHub Project.
 */
export interface GitHubFieldIds {
  /** "Andamio Status" single-select field */
  andamio_status: string | null;
  /** "Andamio Task Hash" text field */
  task_hash: string | null;
  /** "Andamio TX Hash" text field */
  tx_hash: string | null;
  /** "Andamio Reward" number field (in ADA) */
  reward: string | null;
  /** "Expiration" date field */
  expiration: string | null;
}

/**
 * Values for the "Andamio Status" single-select field on a GitHub project item.
 */
export type AndamioStatusLabel =
  | "Draft"
  | "On-Chain"
  | "Committed"
  | "Submitted"
  | "Accepted"
  | "Refused";

// =============================================================================
// Webhook Types
// =============================================================================

/**
 * Parsed webhook event payload (after signature verification).
 */
export interface WebhookEvent {
  /** GitHub delivery ID (for idempotency) */
  deliveryId: string;
  /** Event type from X-GitHub-Event header */
  eventType: string;
  /** Full event payload */
  payload: unknown;
  /** Installation ID from payload */
  installationId: number;
}

/**
 * GitHub Projects V2 item event payload (subset of fields we use).
 */
export interface ProjectsV2ItemPayload {
  action: "created" | "edited" | "deleted" | "archived" | "restored";
  projects_v2_item: {
    id: number;
    node_id: string;
    project_node_id: string;
    content_node_id: string;
    content_type: "Issue" | "DraftIssue" | "PullRequest";
  };
  changes?: {
    field_value?: {
      field_node_id: string;
      field_type: string;
      from?: unknown;
      to?: unknown;
    };
  };
  installation?: {
    id: number;
  };
  organization?: {
    login: string;
  };
}

/**
 * GitHub Issues event payload (subset of fields we use).
 */
export interface IssuesPayload {
  action: "assigned" | "unassigned" | "opened" | "closed" | "reopened";
  issue: {
    id: number;
    node_id: string;
    number: number;
    title: string;
    body: string | null;
    assignee: {
      id: number;
      login: string;
    } | null;
  };
  installation?: {
    id: number;
  };
  repository?: {
    owner: {
      login: string;
    };
    name: string;
  };
}

/**
 * GitHub Pull Request event payload (subset of fields we use).
 */
export interface PullRequestPayload {
  action: "opened" | "closed" | "synchronize" | "reopened";
  pull_request: {
    id: number;
    node_id: string;
    number: number;
    title: string;
    body: string | null;
    html_url: string;
    merged: boolean;
  };
  installation?: {
    id: number;
  };
  repository?: {
    owner: {
      login: string;
    };
    name: string;
  };
}

// =============================================================================
// Status Engine Types
// =============================================================================

/**
 * Status transition definition: when a GitHub status changes,
 * what Andamio action should be triggered?
 */
export interface StatusTransition {
  /** The GitHub project column/status value that triggers this */
  fromStatus: string | null;
  toStatus: string;
  /** The Andamio action to perform */
  action: StatusAction;
  /** Whether the server wallet can auto-sign, or requires manager wallet */
  serverAutoSign: boolean;
  /** Human-readable description */
  description: string;
}

/**
 * Actions the status engine can trigger.
 */
export type StatusAction =
  | "create_draft_task"
  | "publish_task"
  | "commit_contributor"
  | "submit_evidence"
  | "assess_accept"
  | "assess_refuse";

/**
 * Result of processing a status transition.
 */
export interface TransitionResult {
  success: boolean;
  action: StatusAction;
  taskMappingId: string;
  txHash?: string;
  error?: string;
}

// =============================================================================
// API Response Types (for frontend hooks)
// =============================================================================

/**
 * Response from GET /api/github/project-links
 */
export interface ProjectLinksResponse {
  links: ProjectLink[];
}

/**
 * Request body for POST /api/github/project-links
 */
export interface CreateProjectLinkRequest {
  andamio_project_id: string;
  contributor_state_id: string;
  gh_installation_id: number;
  gh_org_login: string;
  gh_repo_name: string;
  gh_project_number: number;
  gh_project_node_id: string;
}

/**
 * Response from GET /api/github/approvals
 */
export interface ApprovalsResponse {
  approvals: PendingApproval[];
}

/**
 * Request body for POST /api/github/approvals/[approvalId]
 */
export interface ApprovalActionRequest {
  action: "approve" | "reject";
  /** Signed TX CBOR (only for approve action) */
  signed_tx?: string;
}

/**
 * Response from GET /api/github/sync/[projectId]
 */
export interface SyncStatusResponse {
  project_link_id: string;
  connected: boolean;
  last_sync: string | null;
  task_count: number;
  pending_approvals: number;
  errors: SyncError[];
}

/**
 * Sync error entry.
 */
export interface SyncError {
  timestamp: string;
  event_type: string;
  message: string;
  gh_issue_number?: number;
}

/**
 * Request body for POST /api/github/sync/[projectId]
 */
export interface SyncTriggerRequest {
  event:
    | "task_created"
    | "task_published"
    | "assessment_complete"
    | "status_changed"
    | "full_sync";
  task_index?: number;
  task_hash?: string;
  title?: string;
  tx_hash?: string;
}

/**
 * Response from GET /api/github/user-link
 */
export interface UserLinkResponse {
  linked: boolean;
  user_link: UserLink | null;
}

/**
 * Request body for POST /api/github/user-link
 */
export interface CreateUserLinkRequest {
  gh_access_token: string;
  andamio_alias: string;
  andamio_wallet_address: string;
}

// =============================================================================
// GitHub GraphQL Types
// =============================================================================

/**
 * GitHub Project V2 from GraphQL API.
 */
export interface GitHubProject {
  id: string; // node_id
  title: string;
  number: number;
  url: string;
}

/**
 * GitHub Project V2 field from GraphQL API.
 */
export interface GitHubProjectField {
  id: string; // node_id
  name: string;
  dataType: "TEXT" | "NUMBER" | "DATE" | "SINGLE_SELECT" | "ITERATION";
}

/**
 * A project item (issue/PR card) on a GitHub Project V2.
 */
export interface GitHubProjectItem {
  id: string; // node_id
  content: {
    __typename: "Issue" | "DraftIssue" | "PullRequest";
    id: string;
    number: number;
    title: string;
    body?: string;
  };
  fieldValues: {
    nodes: GitHubProjectFieldValue[];
  };
}

/**
 * A field value on a project item.
 */
export interface GitHubProjectFieldValue {
  __typename: string;
  field: { name: string };
  text?: string;
  number?: number;
  date?: string;
  name?: string; // for single-select
}

// =============================================================================
// GitHub Installation Types
// =============================================================================

/**
 * Cached installation token (short-lived, ~1 hour).
 */
export interface InstallationTokenCache {
  token: string;
  expiresAt: Date;
  installationId: number;
}

/**
 * GitHub App installation info from API.
 */
export interface GitHubInstallation {
  id: number;
  account: {
    login: string;
    type: "Organization" | "User";
  };
  permissions: Record<string, string>;
  events: string[];
}
