/**
 * Status Engine
 *
 * The heart of the GitHub ↔ Andamio integration.
 * Maps GitHub Project status transitions to Andamio on-chain actions.
 *
 * When a GitHub issue moves between columns (Todo → Ready → In Progress → etc.),
 * this engine determines the corresponding Andamio action and orchestrates it.
 *
 * Signing boundaries:
 * - DRAFT → ON_CHAIN: Server wallet (metadata only, ~0.2 ADA fee)
 * - ON_CHAIN → COMMITTED: Server wallet (commitment only, ~0.2 ADA fee)
 * - COMMITTED → SUBMITTED: Server wallet (evidence hash, ~0.2 ADA fee)
 * - SUBMITTED → ACCEPTED: Manager's wallet (treasury payout, up to N ADA)
 * - SUBMITTED → REFUSED: Manager's wallet (no payout, but on-chain record)
 */

import { env } from "~/env";
import {
  STATUS_TRANSITIONS,
  TX_SIGNING_POLICY,
  GITHUB_CONFIG,
} from "~/config/github";
import {
  getProjectLinkByGitHubNodeId,
  getTaskMappingByIssueNodeId,
  createTaskMapping,
  updateTaskMappingStatus,
  createPendingApproval,
  isEventProcessed,
} from "./db";
import type {
  ProjectLink,
  TaskMapping,
  StatusAction,
  TransitionResult,
} from "./types";

// =============================================================================
// Gateway Server Client
// =============================================================================

/**
 * Make a server-side call to the Andamio Gateway API directly
 * (not through the Next.js proxy, since we're already on the server).
 */
async function gatewayServerPost<T>(path: string, body: unknown): Promise<T> {
  const gatewayUrl = env.NEXT_PUBLIC_ANDAMIO_GATEWAY_URL;
  const apiKey = env.ANDAMIO_API_KEY;

  const response = await fetch(`${gatewayUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gateway API error ${response.status}: ${errorText}`);
  }

  return response.json() as Promise<T>;
}

async function gatewayServerGet<T>(path: string): Promise<T> {
  const gatewayUrl = env.NEXT_PUBLIC_ANDAMIO_GATEWAY_URL;
  const apiKey = env.ANDAMIO_API_KEY;

  const response = await fetch(`${gatewayUrl}${path}`, {
    headers: {
      "X-API-Key": apiKey,
    },
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gateway API error ${response.status}: ${errorText}`);
  }

  return response.json() as Promise<T>;
}

// =============================================================================
// Transition Resolution
// =============================================================================

/**
 * Find the matching status transition for a given status change.
 */
export function resolveTransition(fromStatus: string | null, toStatus: string) {
  return STATUS_TRANSITIONS.find(
    (t) =>
      (t.fromStatus === null || t.fromStatus === fromStatus) &&
      t.toStatus === toStatus,
  );
}

/**
 * Check if an action can be auto-signed by the server wallet.
 */
export function canServerAutoSign(action: StatusAction): boolean {
  return (TX_SIGNING_POLICY.serverSigned as readonly string[]).includes(action);
}

// =============================================================================
// Status Transition Handlers
// =============================================================================

/**
 * Process a status transition triggered by a GitHub webhook event.
 *
 * @param projectNodeId - The GitHub Project V2 node ID
 * @param issueNodeId - The GitHub issue node ID
 * @param issueNumber - The GitHub issue number
 * @param projectItemId - The GitHub project item ID
 * @param toStatus - The new status column name
 * @param fromStatus - The previous status column name (null for new items)
 * @param deliveryId - GitHub webhook delivery ID (for idempotency)
 * @param issueTitle - Issue title (for draft task creation)
 * @param issueBody - Issue body (for draft task creation)
 * @param rewardLovelace - Reward amount in lovelace (from custom field)
 * @param assigneeGhUserId - GitHub user ID of the assignee (for commit)
 * @param evidenceUrl - PR URL or evidence URL (for submit)
 */
export async function processStatusTransition(params: {
  projectNodeId: string;
  issueNodeId: string;
  issueNumber: number;
  projectItemId: string;
  toStatus: string;
  fromStatus: string | null;
  deliveryId: string;
  issueTitle?: string;
  issueBody?: string;
  rewardLovelace?: number;
  assigneeGhUserId?: number;
  evidenceUrl?: string;
}): Promise<TransitionResult> {
  const {
    projectNodeId,
    issueNodeId,
    issueNumber,
    projectItemId,
    toStatus,
    fromStatus,
    deliveryId,
    issueTitle,
    issueBody,
    rewardLovelace,
    evidenceUrl,
  } = params;

  // 1. Find the project link
  const projectLink = getProjectLinkByGitHubNodeId(projectNodeId);
  if (!projectLink) {
    return {
      success: false,
      action: "create_draft_task",
      taskMappingId: "",
      error: `No project link found for GitHub project ${projectNodeId}`,
    };
  }

  // 2. Idempotency check
  if (isEventProcessed(deliveryId, projectLink.id)) {
    return {
      success: true,
      action: "create_draft_task",
      taskMappingId: "",
      error: "Event already processed (idempotent skip)",
    };
  }

  // 3. Resolve transition
  const transition = resolveTransition(fromStatus, toStatus);
  if (!transition) {
    return {
      success: false,
      action: "create_draft_task",
      taskMappingId: "",
      error: `No transition defined for ${fromStatus} → ${toStatus}`,
    };
  }

  // 4. Dispatch to the appropriate handler
  switch (transition.action) {
    case "create_draft_task":
      return handleCreateDraftTask({
        projectLink,
        issueNodeId,
        issueNumber,
        projectItemId,
        deliveryId,
        issueTitle: issueTitle ?? `Issue #${issueNumber}`,
        issueBody: issueBody ?? "",
        rewardLovelace: rewardLovelace ?? 0,
      });

    case "publish_task":
      return handlePublishTask({
        projectLink,
        issueNodeId,
        deliveryId,
      });

    case "commit_contributor":
      return handleCommitContributor({
        projectLink,
        issueNodeId,
        deliveryId,
        assigneeGhUserId: params.assigneeGhUserId,
      });

    case "submit_evidence":
      return handleSubmitEvidence({
        projectLink,
        issueNodeId,
        deliveryId,
        evidenceUrl: evidenceUrl ?? "",
      });

    case "assess_accept":
    case "assess_refuse":
      return handleAssessment({
        projectLink,
        issueNodeId,
        issueNumber,
        deliveryId,
        outcome: transition.action === "assess_accept" ? "accept" : "refuse",
      });

    default:
      return {
        success: false,
        action: transition.action,
        taskMappingId: "",
        error: `Unknown action: ${transition.action}`,
      };
  }
}

// =============================================================================
// Individual Handlers
// =============================================================================

/**
 * Todo → Create draft task in Andamio (no TX, just API call + DB record).
 */
async function handleCreateDraftTask(params: {
  projectLink: ProjectLink;
  issueNodeId: string;
  issueNumber: number;
  projectItemId: string;
  deliveryId: string;
  issueTitle: string;
  issueBody: string;
  rewardLovelace: number;
}): Promise<TransitionResult> {
  const {
    projectLink,
    issueNodeId,
    issueNumber,
    projectItemId,
    deliveryId,
    issueTitle,
    issueBody,
    rewardLovelace,
  } = params;

  try {
    // Check if mapping already exists
    let taskMapping = getTaskMappingByIssueNodeId(issueNodeId, projectLink.id);

    if (taskMapping) {
      return {
        success: true,
        action: "create_draft_task",
        taskMappingId: taskMapping.id,
        error: "Task mapping already exists (idempotent)",
      };
    }

    // Create draft task via Andamio Gateway API
    const response = await gatewayServerPost<{
      index: number;
    }>("/api/v2/project/manager/task/create", {
      contributor_state_id: projectLink.contributor_state_id,
      title: issueTitle,
      content: issueBody,
      lovelace_amount: rewardLovelace,
    });

    // Store task mapping in SQLite
    taskMapping = createTaskMapping({
      project_link_id: projectLink.id,
      gh_issue_node_id: issueNodeId,
      gh_issue_number: issueNumber,
      gh_project_item_id: projectItemId,
      andamio_task_hash: null,
      andamio_task_index: response.index,
      task_status: "draft",
      reward_lovelace: rewardLovelace,
      last_gh_event_id: deliveryId,
    });

    return {
      success: true,
      action: "create_draft_task",
      taskMappingId: taskMapping.id,
    };
  } catch (error) {
    return {
      success: false,
      action: "create_draft_task",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error creating draft task",
    };
  }
}

/**
 * Ready → Publish task on-chain (server wallet auto-signs).
 */
async function handlePublishTask(params: {
  projectLink: ProjectLink;
  issueNodeId: string;
  deliveryId: string;
}): Promise<TransitionResult> {
  const { projectLink, issueNodeId, deliveryId } = params;

  try {
    const taskMapping = getTaskMappingByIssueNodeId(
      issueNodeId,
      projectLink.id,
    );

    if (!taskMapping) {
      return {
        success: false,
        action: "publish_task",
        taskMappingId: "",
        error: "No task mapping found for this issue",
      };
    }

    if (taskMapping.task_status !== "draft") {
      return {
        success: false,
        action: "publish_task",
        taskMappingId: taskMapping.id,
        error: `Cannot publish task in status '${taskMapping.task_status}' (expected 'draft')`,
      };
    }

    // Update status to publishing
    updateTaskMappingStatus(taskMapping.id, "publishing", {
      last_gh_event_id: deliveryId,
    });

    // Build unsigned TX via Gateway
    const buildResult = await gatewayServerPost<{
      unsigned_tx: string;
      tx_hash: string;
    }>("/api/v2/tx/project-manager/tasks-manage", {
      contributor_state_id: projectLink.contributor_state_id,
      tasks: [
        {
          index: taskMapping.andamio_task_index,
          action: "publish",
        },
      ],
    });

    // Server wallet signs and submits
    // NOTE: server-wallet.ts handles the signing — this is a placeholder
    // that will be connected in Phase 4 when server-wallet.ts is created.
    // For now, we record the TX hash and update status.
    // TODO: Connect to server-wallet.ts for actual signing + submission

    return {
      success: true,
      action: "publish_task",
      taskMappingId: taskMapping.id,
      txHash: buildResult.tx_hash,
    };
  } catch (error) {
    return {
      success: false,
      action: "publish_task",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error publishing task",
    };
  }
}

/**
 * In Progress → Commit contributor (server wallet auto-signs).
 */
async function handleCommitContributor(params: {
  projectLink: ProjectLink;
  issueNodeId: string;
  deliveryId: string;
  assigneeGhUserId?: number;
}): Promise<TransitionResult> {
  const { projectLink, issueNodeId, deliveryId, assigneeGhUserId } = params;

  try {
    const taskMapping = getTaskMappingByIssueNodeId(
      issueNodeId,
      projectLink.id,
    );

    if (!taskMapping) {
      return {
        success: false,
        action: "commit_contributor",
        taskMappingId: "",
        error: "No task mapping found for this issue",
      };
    }

    if (taskMapping.task_status !== "on_chain") {
      return {
        success: false,
        action: "commit_contributor",
        taskMappingId: taskMapping.id,
        error: `Cannot commit contributor for task in status '${taskMapping.task_status}' (expected 'on_chain')`,
      };
    }

    if (!assigneeGhUserId) {
      return {
        success: false,
        action: "commit_contributor",
        taskMappingId: taskMapping.id,
        error: "No assignee found on the GitHub issue",
      };
    }

    // Look up the Andamio user linked to this GitHub user
    // NOTE: This import is deferred to avoid circular deps
    const { getUserLinkByGitHubId } = await import("./db");
    const userLink = getUserLinkByGitHubId(assigneeGhUserId);

    if (!userLink) {
      return {
        success: false,
        action: "commit_contributor",
        taskMappingId: taskMapping.id,
        error: `GitHub user ${assigneeGhUserId} has not linked their Andamio wallet`,
      };
    }

    // Build TX via Gateway
    const buildResult = await gatewayServerPost<{
      unsigned_tx: string;
      tx_hash: string;
    }>("/api/v2/tx/project-contributor/task-commit", {
      contributor_state_id: projectLink.contributor_state_id,
      task_hash: taskMapping.andamio_task_hash,
      alias: userLink.andamio_alias,
    });

    // TODO: Connect to server-wallet.ts for actual signing + submission

    updateTaskMappingStatus(taskMapping.id, "committed", {
      last_gh_event_id: deliveryId,
    });

    return {
      success: true,
      action: "commit_contributor",
      taskMappingId: taskMapping.id,
      txHash: buildResult.tx_hash,
    };
  } catch (error) {
    return {
      success: false,
      action: "commit_contributor",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error committing contributor",
    };
  }
}

/**
 * In Review → Submit evidence (server wallet auto-signs).
 */
async function handleSubmitEvidence(params: {
  projectLink: ProjectLink;
  issueNodeId: string;
  deliveryId: string;
  evidenceUrl: string;
}): Promise<TransitionResult> {
  const { projectLink, issueNodeId, deliveryId, evidenceUrl } = params;

  try {
    const taskMapping = getTaskMappingByIssueNodeId(
      issueNodeId,
      projectLink.id,
    );

    if (!taskMapping) {
      return {
        success: false,
        action: "submit_evidence",
        taskMappingId: "",
        error: "No task mapping found for this issue",
      };
    }

    if (taskMapping.task_status !== "committed") {
      return {
        success: false,
        action: "submit_evidence",
        taskMappingId: taskMapping.id,
        error: `Cannot submit evidence for task in status '${taskMapping.task_status}' (expected 'committed')`,
      };
    }

    // Build TX via Gateway
    const buildResult = await gatewayServerPost<{
      unsigned_tx: string;
      tx_hash: string;
    }>("/api/v2/tx/project-contributor/task-action", {
      contributor_state_id: projectLink.contributor_state_id,
      task_hash: taskMapping.andamio_task_hash,
      action: "submit",
      evidence: evidenceUrl,
    });

    // TODO: Connect to server-wallet.ts for actual signing + submission

    updateTaskMappingStatus(taskMapping.id, "submitted", {
      last_gh_event_id: deliveryId,
    });

    return {
      success: true,
      action: "submit_evidence",
      taskMappingId: taskMapping.id,
      txHash: buildResult.tx_hash,
    };
  } catch (error) {
    return {
      success: false,
      action: "submit_evidence",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error submitting evidence",
    };
  }
}

/**
 * Done/Rejected → Create pending approval (requires manager wallet).
 * This does NOT submit a TX — it creates a pending_approval record
 * that the manager must approve in the web app.
 */
async function handleAssessment(params: {
  projectLink: ProjectLink;
  issueNodeId: string;
  issueNumber: number;
  deliveryId: string;
  outcome: "accept" | "refuse";
}): Promise<TransitionResult> {
  const { projectLink, issueNodeId, issueNumber, deliveryId, outcome } = params;

  try {
    const taskMapping = getTaskMappingByIssueNodeId(
      issueNodeId,
      projectLink.id,
    );

    if (!taskMapping) {
      return {
        success: false,
        action: outcome === "accept" ? "assess_accept" : "assess_refuse",
        taskMappingId: "",
        error: "No task mapping found for this issue",
      };
    }

    if (taskMapping.task_status !== "submitted") {
      return {
        success: false,
        action: outcome === "accept" ? "assess_accept" : "assess_refuse",
        taskMappingId: taskMapping.id,
        error: `Cannot assess task in status '${taskMapping.task_status}' (expected 'submitted')`,
      };
    }

    // Create a pending approval (manager must sign in the web app)
    const expiresAt = new Date(
      Date.now() + GITHUB_CONFIG.approvalExpiryHours * 60 * 60 * 1000,
    );

    createPendingApproval({
      project_link_id: projectLink.id,
      task_mapping_id: taskMapping.id,
      tx_type: "PROJECT_MANAGER_TASKS_ASSESS",
      tx_params: {
        contributor_state_id: projectLink.contributor_state_id,
        task_hash: taskMapping.andamio_task_hash,
        outcome,
        reward_lovelace: taskMapping.reward_lovelace,
      },
      gh_issue_number: issueNumber,
      expires_at: expiresAt.toISOString(),
    });

    updateTaskMappingStatus(taskMapping.id, taskMapping.task_status, {
      last_gh_event_id: deliveryId,
    });

    return {
      success: true,
      action: outcome === "accept" ? "assess_accept" : "assess_refuse",
      taskMappingId: taskMapping.id,
    };
  } catch (error) {
    return {
      success: false,
      action: outcome === "accept" ? "assess_accept" : "assess_refuse",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error creating assessment approval",
    };
  }
}

// =============================================================================
// Exports for testing
// =============================================================================

export { gatewayServerPost, gatewayServerGet };
