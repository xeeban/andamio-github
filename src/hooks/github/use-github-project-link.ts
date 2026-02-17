/**
 * GitHub Project Link Hooks
 *
 * React Query hooks for managing GitHub Project ↔ Andamio project links.
 * Uses authenticatedFetch pattern (same as use-project-owner.ts).
 */

"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAndamioAuth } from "~/hooks/auth/use-andamio-auth";
import type {
  ProjectLink,
  ProjectLinksResponse,
  CreateProjectLinkRequest,
} from "~/lib/github/types";

// =============================================================================
// Query Keys
// =============================================================================

export const githubProjectLinkKeys = {
  all: ["github-project-links"] as const,
  list: () => [...githubProjectLinkKeys.all, "list"] as const,
  detail: (linkId: string) =>
    [...githubProjectLinkKeys.all, "detail", linkId] as const,
};

// =============================================================================
// Hooks
// =============================================================================

/**
 * Fetch all GitHub project links.
 */
export function useGitHubProjectLinks() {
  const { isAuthenticated, authenticatedFetch } = useAndamioAuth();

  return useQuery({
    queryKey: githubProjectLinkKeys.list(),
    queryFn: async (): Promise<ProjectLink[]> => {
      const response = await authenticatedFetch("/api/github/project-links");
      if (!response.ok) {
        throw new Error(
          `Failed to fetch project links: ${response.statusText}`,
        );
      }
      const data = (await response.json()) as ProjectLinksResponse;
      return data.links;
    },
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
}

/**
 * Create a new GitHub project link.
 */
export function useCreateGitHubProjectLink() {
  const { authenticatedFetch } = useAndamioAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      data: CreateProjectLinkRequest,
    ): Promise<ProjectLink> => {
      const response = await authenticatedFetch("/api/github/project-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        const error = (await response.json()) as { error?: string };
        throw new Error(
          error.error ??
            `Failed to create project link: ${response.statusText}`,
        );
      }

      return response.json() as Promise<ProjectLink>;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: githubProjectLinkKeys.all,
      });
    },
  });
}

/**
 * Delete a GitHub project link.
 */
export function useDeleteGitHubProjectLink() {
  const { authenticatedFetch } = useAndamioAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (linkId: string): Promise<void> => {
      const response = await authenticatedFetch(
        `/api/github/project-links/${linkId}`,
        { method: "DELETE" },
      );

      if (!response.ok) {
        throw new Error(
          `Failed to delete project link: ${response.statusText}`,
        );
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: githubProjectLinkKeys.all,
      });
    },
  });
}
