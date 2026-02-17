/**
 * Webhook Event Handler
 *
 * Routes incoming GitHub webhook events to the appropriate handlers.
 * Supports:
 * - projects_v2_item — Item added/edited on a GitHub Project board
 * - issues — Issue assigned/unassigned
 * - pull_request — PR opened/closed (for evidence submission)
 */

import { processStatusTransition } from "./status-engine";
import {
  getProjectLinkByGitHubNodeId,
  getTaskMappingByIssueNumber,
} from "./db";
import { PR_ISSUE_LINK_REGEX } from "~/config/github";
import type {
  WebhookEvent,
  ProjectsV2ItemPayload,
  IssuesPayload,
  PullRequestPayload,
  TransitionResult,
} from "./types";

// =============================================================================
// Main Router
// =============================================================================

/**
 * Process a verified webhook event.
 * Called after signature verification, routes to the appropriate handler.
 */
export async function handleWebhookEvent(
  event: WebhookEvent,
): Promise<TransitionResult | null> {
  const { eventType, payload, deliveryId } = event;

  console.log(
    `[GitHub Webhook] Processing ${eventType} event (delivery: ${deliveryId})`,
  );

  switch (eventType) {
    case "projects_v2_item":
      return handleProjectsV2Item(payload as ProjectsV2ItemPayload, deliveryId);

    case "issues":
      return handleIssuesEvent(payload as IssuesPayload, deliveryId);

    case "pull_request":
      return handlePullRequestEvent(payload as PullRequestPayload, deliveryId);

    default:
      console.log(
        `[GitHub Webhook] Ignoring unhandled event type: ${eventType}`,
      );
      return null;
  }
}

// =============================================================================
// Event Handlers
// =============================================================================

/**
 * Handle projects_v2_item events — the primary driver for status transitions.
 *
 * Triggered when:
 * - An issue is added to a project (action: "created")
 * - An issue is moved between status columns (action: "edited")
 * - An issue is removed from the project (action: "deleted")
 */
async function handleProjectsV2Item(
  payload: ProjectsV2ItemPayload,
  deliveryId: string,
): Promise<TransitionResult | null> {
  const { action, projects_v2_item, changes } = payload;

  // Only handle items that are Issues (not DraftIssues or PRs)
  if (projects_v2_item.content_type !== "Issue") {
    console.log(
      `[GitHub Webhook] Skipping non-Issue content type: ${projects_v2_item.content_type}`,
    );
    return null;
  }

  // Handle new items added to the project
  if (action === "created") {
    return processStatusTransition({
      projectNodeId: projects_v2_item.project_node_id,
      issueNodeId: projects_v2_item.content_node_id,
      issueNumber: 0, // Will need to be fetched from GraphQL
      projectItemId: projects_v2_item.node_id,
      toStatus: "Todo",
      fromStatus: null,
      deliveryId,
    });
  }

  // Handle status field changes
  if (action === "edited" && changes?.field_value) {
    const { to } = changes.field_value;
    const toStatus = typeof to === "string" ? to : String(to ?? "");

    if (!toStatus) {
      console.log(
        "[GitHub Webhook] No target status in field_value change, skipping",
      );
      return null;
    }

    // Determine fromStatus based on existing task mapping
    const projectLink = getProjectLinkByGitHubNodeId(
      projects_v2_item.project_node_id,
    );
    let fromStatus: string | null = null;

    if (projectLink) {
      const taskMapping = getTaskMappingByIssueNumber(0, projectLink.id);
      // We'll infer fromStatus from the current task_status in the mapping
      // This is a simplification — in production, we'd read the "from" value
      // from the field_value change event
      if (taskMapping) {
        const statusMap: Record<string, string> = {
          draft: "Todo",
          on_chain: "Ready",
          committed: "In Progress",
          submitted: "In Review",
        };
        fromStatus = statusMap[taskMapping.task_status] ?? null;
      }
    }

    return processStatusTransition({
      projectNodeId: projects_v2_item.project_node_id,
      issueNodeId: projects_v2_item.content_node_id,
      issueNumber: 0, // Will need to be fetched
      projectItemId: projects_v2_item.node_id,
      toStatus,
      fromStatus,
      deliveryId,
    });
  }

  // Handle item deletion (archive/remove)
  if (action === "deleted" || action === "archived") {
    console.log(
      `[GitHub Webhook] Item ${action} — not removing task mapping (can be restored)`,
    );
    return null;
  }

  return null;
}

/**
 * Handle issues events — primarily for issue assignment.
 *
 * When an issue is assigned, if the project status is "In Progress",
 * this triggers a contributor commitment.
 */
async function handleIssuesEvent(
  payload: IssuesPayload,
  deliveryId: string,
): Promise<TransitionResult | null> {
  const { action, issue, repository } = payload;

  // Only handle assignment events
  if (action !== "assigned" || !issue.assignee) {
    return null;
  }

  // Find the project link by repo
  if (!repository) return null;

  // We need to find which project link this repo belongs to
  // Since we track by project_node_id, we need to check all links for this repo
  // This is a limitation of the current schema — could add an index on gh_org_login + gh_repo_name
  // For now, the webhook handler has the project context from the projects_v2_item event

  console.log(
    `[GitHub Webhook] Issue #${issue.number} assigned to @${issue.assignee.login}`,
  );

  // The assignment event alone isn't enough to trigger a commit —
  // it needs to be combined with the "In Progress" status change.
  // The projects_v2_item.edited event handles the actual transition.
  // This handler is here for future use (e.g., auto-linking assignee).

  return null;
}

/**
 * Handle pull_request events — for evidence submission via linked PRs.
 *
 * When a PR is opened with "Fixes #N" / "Closes #N" in the body,
 * and the linked issue is in "In Review" status, submit evidence.
 */
async function handlePullRequestEvent(
  payload: PullRequestPayload,
  deliveryId: string,
): Promise<TransitionResult | null> {
  const { action, pull_request, repository } = payload;

  // Only handle PR opened events
  if (action !== "opened") {
    return null;
  }

  // Parse linked issues from PR body
  const linkedIssues = parseLinkedIssues(pull_request.body ?? "");
  if (linkedIssues.length === 0) {
    console.log(
      `[GitHub Webhook] PR #${pull_request.number} has no linked issues, skipping`,
    );
    return null;
  }

  console.log(
    `[GitHub Webhook] PR #${pull_request.number} links to issues: ${linkedIssues.join(", ")}`,
  );

  // For each linked issue, check if it's tracked and submit evidence
  // We process only the first linked issue for now
  // (multiple linked issues would need batch processing)
  const issueNumber = linkedIssues[0];
  if (!issueNumber || !repository) return null;

  // TODO: Look up task mapping by issue number + repo
  // This needs the project link lookup by repo (not yet implemented)
  // For now, log the event for future connection

  console.log(
    `[GitHub Webhook] Would submit evidence for issue #${issueNumber} from PR ${pull_request.html_url}`,
  );

  return null;
}

// =============================================================================
// Utilities
// =============================================================================

/**
 * Parse "Fixes #N" / "Closes #N" / "Resolves #N" from text.
 * Returns an array of issue numbers.
 */
export function parseLinkedIssues(text: string): number[] {
  const issues: number[] = [];
  let match;

  // Reset regex lastIndex since it's global
  PR_ISSUE_LINK_REGEX.lastIndex = 0;

  while ((match = PR_ISSUE_LINK_REGEX.exec(text)) !== null) {
    const num = parseInt(match[1]!, 10);
    if (!isNaN(num) && !issues.includes(num)) {
      issues.push(num);
    }
  }

  return issues;
}
