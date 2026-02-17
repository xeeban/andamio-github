/**
 * Reverse Sync (Andamio → GitHub)
 *
 * When tasks are created or modified in the Andamio web app,
 * propagate changes to the linked GitHub Project.
 *
 * Triggered by:
 * - POST /api/github/sync/[projectId] from React hook onSuccess callbacks
 *
 * Operations:
 * - task_created: Create GitHub issue, add to project, set custom fields
 * - task_published: Update GitHub fields (status, task hash, TX hash)
 * - assessment_complete: Update GitHub fields, post comment
 * - status_changed: Update Andamio Status field
 * - full_sync: Re-sync all tasks for a project
 */

import {
  createIssue,
  addItemToProject,
  postIssueComment,
} from "./github-graphql";
import { syncFieldsToGitHub, postStatusComment } from "./field-sync";
import {
  getProjectLinkByAndamioId,
  createTaskMapping,
  getTaskMappingByHash,
  getTaskMappingsByProjectLink,
  updateTaskMappingStatus,
} from "./db";
import type {
  ProjectLink,
  SyncTriggerRequest,
  TransitionResult,
  TaskStatus,
} from "./types";

// =============================================================================
// Reverse Sync Entry Point
// =============================================================================

/**
 * Process a reverse sync event from the Andamio web app.
 */
export async function processReverseSync(
  andamioProjectId: string,
  request: SyncTriggerRequest,
): Promise<TransitionResult> {
  // Find the project link
  const projectLink = getProjectLinkByAndamioId(andamioProjectId);

  if (!projectLink) {
    return {
      success: false,
      action: "create_draft_task",
      taskMappingId: "",
      error: `No GitHub project linked to Andamio project ${andamioProjectId}`,
    };
  }

  switch (request.event) {
    case "task_created":
      return handleTaskCreated(projectLink, request);

    case "task_published":
      return handleTaskPublished(projectLink, request);

    case "assessment_complete":
      return handleAssessmentComplete(projectLink, request);

    case "status_changed":
      return handleStatusChanged(projectLink, request);

    case "full_sync":
      return handleFullSync(projectLink);

    default:
      return {
        success: false,
        action: "create_draft_task",
        taskMappingId: "",
        error: `Unknown sync event: ${request.event}`,
      };
  }
}

// =============================================================================
// Event Handlers
// =============================================================================

/**
 * A task was created in the Andamio web app.
 * Create a GitHub issue and add it to the project board.
 */
async function handleTaskCreated(
  projectLink: ProjectLink,
  request: SyncTriggerRequest,
): Promise<TransitionResult> {
  try {
    const title = request.title ?? `Task #${request.task_index}`;

    // Create GitHub issue
    const issue = await createIssue(
      projectLink.gh_installation_id,
      projectLink.gh_org_login,
      projectLink.gh_repo_name,
      title,
      `Created from Andamio Studio.\n\nTask Index: ${request.task_index}`,
    );

    // Add issue to project
    const projectItemId = await addItemToProject(
      projectLink.gh_installation_id,
      projectLink.gh_project_node_id,
      issue.nodeId,
    );

    // Create task mapping
    const taskMapping = createTaskMapping({
      project_link_id: projectLink.id,
      gh_issue_node_id: issue.nodeId,
      gh_issue_number: issue.number,
      gh_project_item_id: projectItemId,
      andamio_task_hash: null,
      andamio_task_index: request.task_index ?? null,
      task_status: "draft",
      reward_lovelace: null,
      last_gh_event_id: null,
    });

    // Sync fields to GitHub
    await syncFieldsToGitHub({
      projectLink,
      taskMapping,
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
          : "Unknown error creating GitHub issue",
    };
  }
}

/**
 * A task was published on-chain from the Andamio web app.
 * Update the GitHub project fields with the task hash and TX hash.
 */
async function handleTaskPublished(
  projectLink: ProjectLink,
  request: SyncTriggerRequest,
): Promise<TransitionResult> {
  try {
    if (!request.task_hash) {
      return {
        success: false,
        action: "publish_task",
        taskMappingId: "",
        error: "task_hash is required for task_published events",
      };
    }

    const taskMapping = getTaskMappingByHash(request.task_hash);
    if (!taskMapping) {
      return {
        success: false,
        action: "publish_task",
        taskMappingId: "",
        error: `No task mapping found for hash ${request.task_hash}`,
      };
    }

    // Update task mapping status
    updateTaskMappingStatus(taskMapping.id, "on_chain", {
      andamio_task_hash: request.task_hash,
    });

    // Sync fields and post comment
    const updatedMapping = {
      ...taskMapping,
      task_status: "on_chain" as TaskStatus,
      andamio_task_hash: request.task_hash,
    };
    await syncFieldsToGitHub({
      projectLink,
      taskMapping: updatedMapping,
      txHash: request.tx_hash,
    });

    await postStatusComment({
      projectLink,
      taskMapping: updatedMapping,
      status: "on_chain",
      txHash: request.tx_hash,
    });

    return {
      success: true,
      action: "publish_task",
      taskMappingId: taskMapping.id,
      txHash: request.tx_hash,
    };
  } catch (error) {
    return {
      success: false,
      action: "publish_task",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error syncing published task",
    };
  }
}

/**
 * An assessment was completed (accepted/refused).
 * Update GitHub fields and post a comment.
 */
async function handleAssessmentComplete(
  projectLink: ProjectLink,
  request: SyncTriggerRequest,
): Promise<TransitionResult> {
  try {
    if (!request.task_hash) {
      return {
        success: false,
        action: "assess_accept",
        taskMappingId: "",
        error: "task_hash is required for assessment_complete events",
      };
    }

    const taskMapping = getTaskMappingByHash(request.task_hash);
    if (!taskMapping) {
      return {
        success: false,
        action: "assess_accept",
        taskMappingId: "",
        error: `No task mapping found for hash ${request.task_hash}`,
      };
    }

    // The status should already be updated by the approval flow
    await syncFieldsToGitHub({
      projectLink,
      taskMapping,
      txHash: request.tx_hash,
    });

    const statusLabel =
      taskMapping.task_status === "accepted" ? "Accepted" : "Refused";

    await postStatusComment({
      projectLink,
      taskMapping,
      status: taskMapping.task_status,
      txHash: request.tx_hash,
      extra: `Assessment outcome: **${statusLabel}**`,
    });

    return {
      success: true,
      action: "assess_accept",
      taskMappingId: taskMapping.id,
      txHash: request.tx_hash,
    };
  } catch (error) {
    return {
      success: false,
      action: "assess_accept",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error syncing assessment",
    };
  }
}

/**
 * A task status changed in the Andamio web app.
 * Update the Andamio Status field on GitHub.
 */
async function handleStatusChanged(
  projectLink: ProjectLink,
  request: SyncTriggerRequest,
): Promise<TransitionResult> {
  try {
    if (!request.task_hash) {
      return {
        success: false,
        action: "create_draft_task",
        taskMappingId: "",
        error: "task_hash is required for status_changed events",
      };
    }

    const taskMapping = getTaskMappingByHash(request.task_hash);
    if (!taskMapping) {
      return {
        success: false,
        action: "create_draft_task",
        taskMappingId: "",
        error: `No task mapping found for hash ${request.task_hash}`,
      };
    }

    await syncFieldsToGitHub({
      projectLink,
      taskMapping,
      txHash: request.tx_hash,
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
          : "Unknown error syncing status change",
    };
  }
}

/**
 * Full sync: re-sync all task mappings for a project.
 * Updates GitHub custom fields for every tracked task.
 */
async function handleFullSync(
  projectLink: ProjectLink,
): Promise<TransitionResult> {
  try {
    const taskMappings = getTaskMappingsByProjectLink(projectLink.id);

    let synced = 0;
    let errors = 0;

    for (const taskMapping of taskMappings) {
      try {
        await syncFieldsToGitHub({ projectLink, taskMapping });
        synced++;
      } catch (error) {
        console.error(
          `[Reverse Sync] Error syncing task ${taskMapping.id}:`,
          error,
        );
        errors++;
      }
    }

    return {
      success: errors === 0,
      action: "create_draft_task",
      taskMappingId: "",
      error:
        errors > 0
          ? `Full sync completed with ${errors} errors (${synced} synced)`
          : undefined,
    };
  } catch (error) {
    return {
      success: false,
      action: "create_draft_task",
      taskMappingId: "",
      error:
        error instanceof Error
          ? error.message
          : "Unknown error during full sync",
    };
  }
}
