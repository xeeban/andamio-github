/**
 * GitHub Bridge Database (SQLite)
 *
 * Manages the local SQLite database that stores bridge state:
 * - project_links: GitHub Project ↔ Andamio Project mappings
 * - task_mappings: GitHub Issue ↔ Andamio Task mappings
 * - user_links: GitHub User ↔ Andamio Alias mappings
 * - pending_approvals: High-value TX approval queue
 *
 * Schema is auto-created on first access (no migration step).
 * Database location: data/github-bridge.db (configurable via GITHUB_CONFIG.dbPath)
 */

import Database from "better-sqlite3";
import path from "node:path";
import { GITHUB_CONFIG } from "~/config/github";
import type {
  ProjectLink,
  ProjectLinkRow,
  TaskMapping,
  PendingApproval,
  PendingApprovalRow,
  UserLink,
  TaskStatus,
  ApprovalStatus,
  GitHubFieldIds,
} from "./types";

// =============================================================================
// Database Singleton
// =============================================================================

let _db: Database.Database | null = null;

/**
 * Get the database instance (creates it + schema on first call).
 */
export function getDb(): Database.Database {
  if (!_db) {
    const dbPath = path.resolve(process.cwd(), GITHUB_CONFIG.dbPath);
    _db = new Database(dbPath);

    // Enable WAL mode for better concurrent read performance
    _db.pragma("journal_mode = WAL");
    _db.pragma("foreign_keys = ON");

    // Create tables on first access
    initializeSchema(_db);
  }
  return _db;
}

/**
 * Close the database connection (for graceful shutdown).
 */
export function closeDb(): void {
  if (_db) {
    _db.close();
    _db = null;
  }
}

// =============================================================================
// Schema
// =============================================================================

function initializeSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_links (
      id TEXT PRIMARY KEY,
      andamio_project_id TEXT NOT NULL,
      contributor_state_id TEXT NOT NULL,
      gh_installation_id INTEGER NOT NULL,
      gh_org_login TEXT NOT NULL,
      gh_repo_name TEXT NOT NULL,
      gh_project_number INTEGER NOT NULL,
      gh_project_node_id TEXT NOT NULL,
      gh_field_ids TEXT NOT NULL DEFAULT '{}',
      server_wallet_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(andamio_project_id),
      UNIQUE(gh_project_node_id)
    );

    CREATE TABLE IF NOT EXISTS task_mappings (
      id TEXT PRIMARY KEY,
      project_link_id TEXT NOT NULL REFERENCES project_links(id) ON DELETE CASCADE,
      gh_issue_node_id TEXT NOT NULL,
      gh_issue_number INTEGER NOT NULL,
      gh_project_item_id TEXT NOT NULL,
      andamio_task_hash TEXT,
      andamio_task_index INTEGER,
      task_status TEXT NOT NULL DEFAULT 'draft',
      reward_lovelace INTEGER,
      last_synced_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_gh_event_id TEXT,
      UNIQUE(gh_issue_node_id, project_link_id)
    );

    CREATE TABLE IF NOT EXISTS user_links (
      id TEXT PRIMARY KEY,
      gh_user_id INTEGER NOT NULL UNIQUE,
      gh_login TEXT NOT NULL,
      andamio_alias TEXT NOT NULL,
      andamio_wallet_address TEXT,
      linked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pending_approvals (
      id TEXT PRIMARY KEY,
      project_link_id TEXT NOT NULL REFERENCES project_links(id) ON DELETE CASCADE,
      task_mapping_id TEXT NOT NULL REFERENCES task_mappings(id) ON DELETE CASCADE,
      tx_type TEXT NOT NULL,
      tx_params TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      gh_issue_number INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_task_mappings_project ON task_mappings(project_link_id);
    CREATE INDEX IF NOT EXISTS idx_task_mappings_hash ON task_mappings(andamio_task_hash);
    CREATE INDEX IF NOT EXISTS idx_pending_approvals_status ON pending_approvals(status);
    CREATE INDEX IF NOT EXISTS idx_pending_approvals_project ON pending_approvals(project_link_id);
  `);
}

// =============================================================================
// ID Generation
// =============================================================================

function generateId(): string {
  return crypto.randomUUID();
}

// =============================================================================
// Project Links CRUD
// =============================================================================

function parseProjectLink(row: ProjectLinkRow): ProjectLink {
  return {
    ...row,
    gh_field_ids: JSON.parse(row.gh_field_ids) as GitHubFieldIds,
  };
}

export function createProjectLink(
  data: Omit<
    ProjectLink,
    | "id"
    | "created_at"
    | "updated_at"
    | "gh_field_ids"
    | "server_wallet_address"
  > & {
    gh_field_ids?: GitHubFieldIds;
    server_wallet_address?: string | null;
  },
): ProjectLink {
  const db = getDb();
  const id = generateId();
  const fieldIds = data.gh_field_ids ?? {
    andamio_status: null,
    task_hash: null,
    tx_hash: null,
    reward: null,
    expiration: null,
  };

  const stmt = db.prepare(`
    INSERT INTO project_links (
      id, andamio_project_id, contributor_state_id, gh_installation_id,
      gh_org_login, gh_repo_name, gh_project_number, gh_project_node_id,
      gh_field_ids, server_wallet_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    id,
    data.andamio_project_id,
    data.contributor_state_id,
    data.gh_installation_id,
    data.gh_org_login,
    data.gh_repo_name,
    data.gh_project_number,
    data.gh_project_node_id,
    JSON.stringify(fieldIds),
    data.server_wallet_address ?? null,
  );

  return getProjectLinkById(id)!;
}

export function getProjectLinkById(id: string): ProjectLink | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM project_links WHERE id = ?").get(id) as
    | ProjectLinkRow
    | undefined;
  return row ? parseProjectLink(row) : null;
}

export function getProjectLinkByAndamioId(
  andamioProjectId: string,
): ProjectLink | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM project_links WHERE andamio_project_id = ?")
    .get(andamioProjectId) as ProjectLinkRow | undefined;
  return row ? parseProjectLink(row) : null;
}

export function getProjectLinkByGitHubNodeId(
  ghProjectNodeId: string,
): ProjectLink | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM project_links WHERE gh_project_node_id = ?")
    .get(ghProjectNodeId) as ProjectLinkRow | undefined;
  return row ? parseProjectLink(row) : null;
}

export function getAllProjectLinks(): ProjectLink[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM project_links ORDER BY created_at DESC")
    .all() as ProjectLinkRow[];
  return rows.map(parseProjectLink);
}

export function updateProjectLinkFieldIds(
  id: string,
  fieldIds: GitHubFieldIds,
): void {
  const db = getDb();
  db.prepare(
    "UPDATE project_links SET gh_field_ids = ?, updated_at = datetime('now') WHERE id = ?",
  ).run(JSON.stringify(fieldIds), id);
}

export function updateProjectLinkWalletAddress(
  id: string,
  address: string,
): void {
  const db = getDb();
  db.prepare(
    "UPDATE project_links SET server_wallet_address = ?, updated_at = datetime('now') WHERE id = ?",
  ).run(address, id);
}

export function deleteProjectLink(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM project_links WHERE id = ?").run(id);
}

// =============================================================================
// Task Mappings CRUD
// =============================================================================

export function createTaskMapping(
  data: Omit<TaskMapping, "id" | "last_synced_at">,
): TaskMapping {
  const db = getDb();
  const id = generateId();

  const stmt = db.prepare(`
    INSERT INTO task_mappings (
      id, project_link_id, gh_issue_node_id, gh_issue_number,
      gh_project_item_id, andamio_task_hash, andamio_task_index,
      task_status, reward_lovelace, last_gh_event_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    id,
    data.project_link_id,
    data.gh_issue_node_id,
    data.gh_issue_number,
    data.gh_project_item_id,
    data.andamio_task_hash,
    data.andamio_task_index,
    data.task_status,
    data.reward_lovelace,
    data.last_gh_event_id,
  );

  return getTaskMappingById(id)!;
}

export function getTaskMappingById(id: string): TaskMapping | null {
  const db = getDb();
  return (
    (db.prepare("SELECT * FROM task_mappings WHERE id = ?").get(id) as
      | TaskMapping
      | undefined) ?? null
  );
}

export function getTaskMappingByIssueNodeId(
  ghIssueNodeId: string,
  projectLinkId: string,
): TaskMapping | null {
  const db = getDb();
  return (
    (db
      .prepare(
        "SELECT * FROM task_mappings WHERE gh_issue_node_id = ? AND project_link_id = ?",
      )
      .get(ghIssueNodeId, projectLinkId) as TaskMapping | undefined) ?? null
  );
}

export function getTaskMappingByIssueNumber(
  ghIssueNumber: number,
  projectLinkId: string,
): TaskMapping | null {
  const db = getDb();
  return (
    (db
      .prepare(
        "SELECT * FROM task_mappings WHERE gh_issue_number = ? AND project_link_id = ?",
      )
      .get(ghIssueNumber, projectLinkId) as TaskMapping | undefined) ?? null
  );
}

export function getTaskMappingByHash(
  andamioTaskHash: string,
): TaskMapping | null {
  const db = getDb();
  return (
    (db
      .prepare("SELECT * FROM task_mappings WHERE andamio_task_hash = ?")
      .get(andamioTaskHash) as TaskMapping | undefined) ?? null
  );
}

export function getTaskMappingsByProjectLink(
  projectLinkId: string,
): TaskMapping[] {
  const db = getDb();
  return db
    .prepare(
      "SELECT * FROM task_mappings WHERE project_link_id = ? ORDER BY gh_issue_number ASC",
    )
    .all(projectLinkId) as TaskMapping[];
}

export function updateTaskMappingStatus(
  id: string,
  status: TaskStatus,
  extra?: {
    andamio_task_hash?: string;
    andamio_task_index?: number;
    last_gh_event_id?: string;
  },
): void {
  const db = getDb();
  const sets = ["task_status = ?", "last_synced_at = datetime('now')"];
  const params: unknown[] = [status];

  if (extra?.andamio_task_hash !== undefined) {
    sets.push("andamio_task_hash = ?");
    params.push(extra.andamio_task_hash);
  }
  if (extra?.andamio_task_index !== undefined) {
    sets.push("andamio_task_index = ?");
    params.push(extra.andamio_task_index);
  }
  if (extra?.last_gh_event_id !== undefined) {
    sets.push("last_gh_event_id = ?");
    params.push(extra.last_gh_event_id);
  }

  params.push(id);
  db.prepare(`UPDATE task_mappings SET ${sets.join(", ")} WHERE id = ?`).run(
    ...params,
  );
}

export function deleteTaskMapping(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM task_mappings WHERE id = ?").run(id);
}

// =============================================================================
// User Links CRUD
// =============================================================================

export function createUserLink(
  data: Omit<UserLink, "id" | "linked_at">,
): UserLink {
  const db = getDb();
  const id = generateId();

  const stmt = db.prepare(`
    INSERT INTO user_links (id, gh_user_id, gh_login, andamio_alias, andamio_wallet_address)
    VALUES (?, ?, ?, ?, ?)
  `);

  stmt.run(
    id,
    data.gh_user_id,
    data.gh_login,
    data.andamio_alias,
    data.andamio_wallet_address,
  );

  return getUserLinkById(id)!;
}

export function getUserLinkById(id: string): UserLink | null {
  const db = getDb();
  return (
    (db.prepare("SELECT * FROM user_links WHERE id = ?").get(id) as
      | UserLink
      | undefined) ?? null
  );
}

export function getUserLinkByGitHubId(ghUserId: number): UserLink | null {
  const db = getDb();
  return (
    (db
      .prepare("SELECT * FROM user_links WHERE gh_user_id = ?")
      .get(ghUserId) as UserLink | undefined) ?? null
  );
}

export function getUserLinkByAlias(andamioAlias: string): UserLink | null {
  const db = getDb();
  return (
    (db
      .prepare("SELECT * FROM user_links WHERE andamio_alias = ?")
      .get(andamioAlias) as UserLink | undefined) ?? null
  );
}

export function getAllUserLinks(): UserLink[] {
  const db = getDb();
  return db
    .prepare("SELECT * FROM user_links ORDER BY linked_at DESC")
    .all() as UserLink[];
}

export function deleteUserLink(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM user_links WHERE id = ?").run(id);
}

// =============================================================================
// Pending Approvals CRUD
// =============================================================================

function parsePendingApproval(row: PendingApprovalRow): PendingApproval {
  return {
    ...row,
    tx_params: JSON.parse(row.tx_params) as Record<string, unknown>,
  };
}

export function createPendingApproval(
  data: Omit<PendingApproval, "id" | "created_at" | "status"> & {
    status?: ApprovalStatus;
  },
): PendingApproval {
  const db = getDb();
  const id = generateId();

  const stmt = db.prepare(`
    INSERT INTO pending_approvals (
      id, project_link_id, task_mapping_id, tx_type, tx_params,
      status, gh_issue_number, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    id,
    data.project_link_id,
    data.task_mapping_id,
    data.tx_type,
    JSON.stringify(data.tx_params),
    data.status ?? "pending",
    data.gh_issue_number,
    data.expires_at,
  );

  return getPendingApprovalById(id)!;
}

export function getPendingApprovalById(id: string): PendingApproval | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM pending_approvals WHERE id = ?")
    .get(id) as PendingApprovalRow | undefined;
  return row ? parsePendingApproval(row) : null;
}

export function getPendingApprovalsByProjectLink(
  projectLinkId: string,
): PendingApproval[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM pending_approvals WHERE project_link_id = ? AND status = 'pending' ORDER BY created_at ASC",
    )
    .all(projectLinkId) as PendingApprovalRow[];
  return rows.map(parsePendingApproval);
}

export function getAllPendingApprovals(): PendingApproval[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM pending_approvals WHERE status = 'pending' ORDER BY created_at ASC",
    )
    .all() as PendingApprovalRow[];
  return rows.map(parsePendingApproval);
}

export function updateApprovalStatus(id: string, status: ApprovalStatus): void {
  const db = getDb();
  db.prepare("UPDATE pending_approvals SET status = ? WHERE id = ?").run(
    status,
    id,
  );
}

/**
 * Expire all pending approvals that have passed their expires_at time.
 */
export function expirePendingApprovals(): number {
  const db = getDb();
  const result = db
    .prepare(
      "UPDATE pending_approvals SET status = 'expired' WHERE status = 'pending' AND expires_at < datetime('now')",
    )
    .run();
  return result.changes;
}

// =============================================================================
// Utility Queries
// =============================================================================

/**
 * Get the count of tasks and pending approvals for a project link.
 * Used by the sync status endpoint.
 */
export function getProjectStats(projectLinkId: string): {
  taskCount: number;
  pendingApprovals: number;
} {
  const db = getDb();

  const taskCount = (
    db
      .prepare(
        "SELECT COUNT(*) as count FROM task_mappings WHERE project_link_id = ?",
      )
      .get(projectLinkId) as { count: number }
  ).count;

  const pendingApprovals = (
    db
      .prepare(
        "SELECT COUNT(*) as count FROM pending_approvals WHERE project_link_id = ? AND status = 'pending'",
      )
      .get(projectLinkId) as { count: number }
  ).count;

  return { taskCount, pendingApprovals };
}

/**
 * Check if a webhook event has already been processed (idempotency).
 */
export function isEventProcessed(
  ghEventId: string,
  projectLinkId: string,
): boolean {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT 1 FROM task_mappings WHERE last_gh_event_id = ? AND project_link_id = ?",
    )
    .get(ghEventId, projectLinkId);
  return !!row;
}
