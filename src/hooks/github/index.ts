/**
 * GitHub Integration Hooks
 *
 * Re-exports all GitHub-related React Query hooks and their types.
 */

// Project Links
export {
  useGitHubProjectLinks,
  useCreateGitHubProjectLink,
  useDeleteGitHubProjectLink,
  githubProjectLinkKeys,
} from "./use-github-project-link";

// Sync Status
export {
  useGitHubSyncStatus,
  githubSyncStatusKeys,
} from "./use-github-sync-status";

// Approvals
export {
  useGitHubApprovals,
  useApproveTransaction,
  useRejectApproval,
  githubApprovalKeys,
} from "./use-github-approvals";

// User Links
export {
  useGitHubUserLink,
  useLinkGitHubUser,
  githubUserLinkKeys,
} from "./use-github-user-link";
