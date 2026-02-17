/**
 * GitHub Approvals Hooks
 *
 * React Query hooks for managing pending TX approvals.
 * High-value transactions (assessment) require manager wallet signature.
 */

"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAndamioAuth } from "~/hooks/auth/use-andamio-auth";
import type {
  PendingApproval,
  ApprovalsResponse,
  ApprovalActionRequest,
} from "~/lib/github/types";

// =============================================================================
// Query Keys
// =============================================================================

export const githubApprovalKeys = {
  all: ["github-approvals"] as const,
  list: () => [...githubApprovalKeys.all, "list"] as const,
};

// =============================================================================
// Hooks
// =============================================================================

/**
 * Fetch all pending approvals.
 */
export function useGitHubApprovals() {
  const { isAuthenticated, authenticatedFetch } = useAndamioAuth();

  return useQuery({
    queryKey: githubApprovalKeys.list(),
    queryFn: async (): Promise<PendingApproval[]> => {
      const response = await authenticatedFetch("/api/github/approvals");
      if (!response.ok) {
        throw new Error(`Failed to fetch approvals: ${response.statusText}`);
      }
      const data = (await response.json()) as ApprovalsResponse;
      return data.approvals;
    },
    enabled: isAuthenticated,
    staleTime: 30_000,
    refetchInterval: 30_000, // Poll for new approvals
  });
}

/**
 * Approve a pending TX (submit signed transaction).
 */
export function useApproveTransaction() {
  const { authenticatedFetch } = useAndamioAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      approvalId: string;
      signedTx: string;
    }): Promise<{ status: string; approval_id: string }> => {
      const body: ApprovalActionRequest = {
        action: "approve",
        signed_tx: params.signedTx,
      };

      const response = await authenticatedFetch(
        `/api/github/approvals/${params.approvalId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      if (!response.ok) {
        const error = (await response.json()) as { error?: string };
        throw new Error(
          error.error ?? `Failed to approve: ${response.statusText}`,
        );
      }

      return response.json() as Promise<{
        status: string;
        approval_id: string;
      }>;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: githubApprovalKeys.all,
      });
    },
  });
}

/**
 * Reject a pending approval.
 */
export function useRejectApproval() {
  const { authenticatedFetch } = useAndamioAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (approvalId: string): Promise<void> => {
      const body: ApprovalActionRequest = { action: "reject" };

      const response = await authenticatedFetch(
        `/api/github/approvals/${approvalId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to reject: ${response.statusText}`);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: githubApprovalKeys.all,
      });
    },
  });
}
