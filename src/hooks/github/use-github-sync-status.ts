/**
 * GitHub Sync Status Hook
 *
 * React Query hook for polling the sync status of a project's GitHub integration.
 * Polls every 10 seconds when enabled.
 */

"use client";

import { useQuery } from "@tanstack/react-query";
import { useAndamioAuth } from "~/hooks/auth/use-andamio-auth";
import { GITHUB_CONFIG } from "~/config/github";
import type { SyncStatusResponse } from "~/lib/github/types";

// =============================================================================
// Query Keys
// =============================================================================

export const githubSyncStatusKeys = {
  all: ["github-sync-status"] as const,
  project: (projectId: string) =>
    [...githubSyncStatusKeys.all, projectId] as const,
};

// =============================================================================
// Hook
// =============================================================================

/**
 * Poll the sync status for a specific Andamio project.
 * Automatically refreshes every 10 seconds.
 */
export function useGitHubSyncStatus(projectId: string | undefined) {
  const { isAuthenticated, authenticatedFetch } = useAndamioAuth();

  return useQuery({
    queryKey: githubSyncStatusKeys.project(projectId ?? ""),
    queryFn: async (): Promise<SyncStatusResponse> => {
      const response = await authenticatedFetch(
        `/api/github/sync/${projectId}`,
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch sync status: ${response.statusText}`);
      }
      return response.json() as Promise<SyncStatusResponse>;
    },
    enabled: isAuthenticated && !!projectId,
    refetchInterval: GITHUB_CONFIG.syncStatusPollInterval,
    staleTime: GITHUB_CONFIG.syncStatusPollInterval / 2,
  });
}
