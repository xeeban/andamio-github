/**
 * GitHub User Link Hook
 *
 * React Query hook for managing GitHub user ↔ Andamio wallet linking.
 */

"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAndamioAuth } from "~/hooks/auth/use-andamio-auth";
import type {
  UserLink,
  UserLinkResponse,
  CreateUserLinkRequest,
} from "~/lib/github/types";

// =============================================================================
// Query Keys
// =============================================================================

export const githubUserLinkKeys = {
  all: ["github-user-link"] as const,
  byAlias: (alias: string) => [...githubUserLinkKeys.all, alias] as const,
};

// =============================================================================
// Hooks
// =============================================================================

/**
 * Check if the current user has a linked GitHub account.
 */
export function useGitHubUserLink(alias: string | undefined) {
  const { isAuthenticated, authenticatedFetch } = useAndamioAuth();

  return useQuery({
    queryKey: githubUserLinkKeys.byAlias(alias ?? ""),
    queryFn: async (): Promise<UserLinkResponse> => {
      const response = await authenticatedFetch(
        `/api/github/user-link?alias=${encodeURIComponent(alias!)}`,
      );
      if (!response.ok) {
        throw new Error(`Failed to fetch user link: ${response.statusText}`);
      }
      return response.json() as Promise<UserLinkResponse>;
    },
    enabled: isAuthenticated && !!alias,
    staleTime: 120_000, // 2 minutes
  });
}

/**
 * Link a GitHub user to an Andamio wallet.
 */
export function useLinkGitHubUser() {
  const { authenticatedFetch } = useAndamioAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: CreateUserLinkRequest): Promise<UserLink> => {
      const response = await authenticatedFetch("/api/github/user-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const error = (await response.json()) as { error?: string };
        throw new Error(
          error.error ?? `Failed to link: ${response.statusText}`,
        );
      }

      return response.json() as Promise<UserLink>;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: githubUserLinkKeys.all,
      });
    },
  });
}
