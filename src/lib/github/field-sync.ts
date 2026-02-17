/**
 * Field Sync
 *
 * Bidirectional custom field synchronization between
 * Andamio task state and GitHub Project V2 custom fields.
 *
 * Andamio → GitHub:
 * - Update "Andamio Status" when task status changes
 * - Update "Task Hash" when task is published on-chain
 * - Update "TX Hash" after each transaction
 *
 * GitHub → Andamio:
 * - Read "Andamio Reward" field to get reward amount
 * - Read "Expiration" field to get task expiration
 */

import {
  updateTextFieldValue,
  updateNumberFieldValue,
  postIssueComment,
  getProjectItem,
} from "./github-graphql";
import {
  TASK_STATUS_TO_ANDAMIO_LABEL,
  GITHUB_CUSTOM_FIELDS,
} from "~/config/github";
import type {
  ProjectLink,
  TaskMapping,
  TaskStatus,
  GitHubFieldIds,
  AndamioStatusLabel,
} from "./types";

// =============================================================================
// Andamio → GitHub Field Updates
// =============================================================================

/**
 * Update all Andamio custom fields on a GitHub Project item
 * after a task status change.
 */
export async function syncFieldsToGitHub(params: {
  projectLink: ProjectLink;
  taskMapping: TaskMapping;
  txHash?: string;
}): Promise<void> {
  const { projectLink, taskMapping, txHash } = params;
  const fieldIds = projectLink.gh_field_ids;

  // Update Andamio Status field
  const statusLabel = TASK_STATUS_TO_ANDAMIO_LABEL[taskMapping.task_status];
  if (statusLabel && fieldIds.andamio_status) {
    // NOTE: For single-select fields, we need the option ID, not the label.
    // This would require fetching the field options first.
    // For now, we log the intent — this will be connected when we
    // implement the single-select option ID lookup.
    console.log(
      `[Field Sync] Would update Andamio Status to "${statusLabel}" on item ${taskMapping.gh_project_item_id}`,
    );
  }

  // Update Task Hash field
  if (taskMapping.andamio_task_hash && fieldIds.task_hash) {
    await updateTextFieldValue(
      projectLink.gh_installation_id,
      projectLink.gh_project_node_id,
      taskMapping.gh_project_item_id,
      fieldIds.task_hash,
      taskMapping.andamio_task_hash,
    );
  }

  // Update TX Hash field
  if (txHash && fieldIds.tx_hash) {
    await updateTextFieldValue(
      projectLink.gh_installation_id,
      projectLink.gh_project_node_id,
      taskMapping.gh_project_item_id,
      fieldIds.tx_hash,
      txHash,
    );
  }
}

/**
 * Post a status comment on the linked GitHub issue.
 * Used for significant state changes (published, accepted, etc.).
 */
export async function postStatusComment(params: {
  projectLink: ProjectLink;
  taskMapping: TaskMapping;
  status: TaskStatus;
  txHash?: string;
  extra?: string;
}): Promise<void> {
  const { projectLink, taskMapping, status, txHash, extra } = params;
  const label = TASK_STATUS_TO_ANDAMIO_LABEL[status];

  let body = `**Andamio Status**: ${label ?? status}`;

  if (txHash) {
    // Link to Cardano explorer
    const network =
      process.env.NEXT_PUBLIC_CARDANO_NETWORK === "mainnet"
        ? "mainnet"
        : "preprod";
    const explorerUrl = `https://cardanoscan.io/transaction/${txHash}?network=${network}`;
    body += `\n\n**TX**: [${txHash.slice(0, 16)}...](${explorerUrl})`;
  }

  if (extra) {
    body += `\n\n${extra}`;
  }

  await postIssueComment(
    projectLink.gh_installation_id,
    projectLink.gh_org_login,
    projectLink.gh_repo_name,
    taskMapping.gh_issue_number,
    body,
  );
}

// =============================================================================
// GitHub → Andamio Field Reads
// =============================================================================

/**
 * Read the reward amount from a GitHub Project item's custom field.
 * Returns the reward in lovelace (1 ADA = 1,000,000 lovelace).
 */
export async function readRewardFromGitHub(params: {
  installationId: number;
  projectItemId: string;
  fieldIds: GitHubFieldIds;
}): Promise<number> {
  const { installationId, projectItemId } = params;

  const item = await getProjectItem(installationId, projectItemId);
  if (!item) return 0;

  // Find the reward field value
  const rewardField = item.fieldValues.nodes.find(
    (fv) => fv.field.name === GITHUB_CUSTOM_FIELDS.reward.name,
  );

  if (!rewardField?.number) return 0;

  // Convert ADA to lovelace
  return Math.round(rewardField.number * 1_000_000);
}

/**
 * Read the expiration date from a GitHub Project item's custom field.
 * Returns ISO date string or null.
 */
export async function readExpirationFromGitHub(params: {
  installationId: number;
  projectItemId: string;
  fieldIds: GitHubFieldIds;
}): Promise<string | null> {
  const { installationId, projectItemId } = params;

  const item = await getProjectItem(installationId, projectItemId);
  if (!item) return null;

  // Find the expiration field value
  const expirationField = item.fieldValues.nodes.find(
    (fv) => fv.field.name === GITHUB_CUSTOM_FIELDS.expiration.name,
  );

  return expirationField?.date ?? null;
}
