/**
 * GitHub Approval Queue Component
 *
 * Displays pending high-value TX approvals with approve/reject actions.
 * Used on the studio GitHub approvals page.
 */

"use client";

import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Badge } from "~/components/ui/badge";
import { AndamioText } from "~/components/andamio";
import {
  useGitHubApprovals,
  useApproveTransaction,
  useRejectApproval,
} from "~/hooks/github";
import { ExternalLinkIcon } from "~/components/icons";
import type { PendingApproval } from "~/lib/github/types";

interface GitHubApprovalQueueProps {
  projectLinkId?: string;
  ghOrgLogin?: string;
  ghRepoName?: string;
}

export function GitHubApprovalQueue({
  projectLinkId,
  ghOrgLogin,
  ghRepoName,
}: GitHubApprovalQueueProps) {
  const { data: approvals, isLoading } = useGitHubApprovals();

  // Filter by project if specified
  const filtered = projectLinkId
    ? approvals?.filter((a) => a.project_link_id === projectLinkId)
    : approvals;

  if (isLoading) {
    return (
      <AndamioText variant="muted">Loading pending approvals...</AndamioText>
    );
  }

  if (!filtered || filtered.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <AndamioText variant="muted">
            No pending approvals. High-value transactions will appear here when
            issues are moved to &quot;Done&quot; or &quot;Rejected&quot; on the
            GitHub board.
          </AndamioText>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-4">
      <AndamioText variant="muted">
        These assessments require your wallet signature. Treasury rewards will
        be distributed on approval.
      </AndamioText>

      {filtered.map((approval) => (
        <ApprovalCard
          key={approval.id}
          approval={approval}
          ghOrgLogin={ghOrgLogin}
          ghRepoName={ghRepoName}
        />
      ))}
    </div>
  );
}

// =============================================================================
// Approval Card
// =============================================================================

function ApprovalCard({
  approval,
  ghOrgLogin,
  ghRepoName,
}: {
  approval: PendingApproval;
  ghOrgLogin?: string;
  ghRepoName?: string;
}) {
  const approveTransaction = useApproveTransaction();
  const rejectApproval = useRejectApproval();

  const txParams = approval.tx_params as {
    outcome?: string;
    reward_lovelace?: number;
  };

  const rewardAda = txParams.reward_lovelace
    ? (txParams.reward_lovelace / 1_000_000).toFixed(2)
    : "0";

  const outcome = txParams.outcome === "accept" ? "Accept" : "Refuse";
  const expiresIn = formatExpiresIn(approval.expires_at);

  const ghUrl =
    ghOrgLogin && ghRepoName
      ? `https://github.com/${ghOrgLogin}/${ghRepoName}/issues/${approval.gh_issue_number}`
      : null;

  const handleApprove = () => {
    // TODO: Build TX and sign with manager wallet, then pass signed_tx
    // For now, this is a placeholder — the TX building flow needs
    // to be connected via useTransaction() hook
    console.log("Approve approval:", approval.id);
  };

  const handleReject = () => {
    rejectApproval.mutate(approval.id);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">
            Issue #{approval.gh_issue_number}
          </CardTitle>
          <Badge variant={outcome === "Accept" ? "default" : "destructive"}>
            {outcome}
          </Badge>
        </div>
        <CardDescription>
          Reward: {rewardAda} ADA | Expires: {expiresIn}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-2">
          {ghUrl && (
            <Button variant="outline" size="sm" asChild>
              <a href={ghUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLinkIcon className="mr-1 h-3 w-3" />
                View on GitHub
              </a>
            </Button>
          )}

          <div className="ml-auto flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleReject}
              disabled={rejectApproval.isPending}
            >
              {rejectApproval.isPending ? "Rejecting..." : "Reject"}
            </Button>
            <Button
              size="sm"
              onClick={handleApprove}
              disabled={approveTransaction.isPending}
            >
              {approveTransaction.isPending ? "Signing..." : "Approve & Sign"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function formatExpiresIn(isoDate: string): string {
  const diff = new Date(isoDate).getTime() - Date.now();
  if (diff < 0) return "Expired";

  const hours = Math.floor(diff / (60 * 60 * 1000));
  if (hours < 1) {
    const minutes = Math.floor(diff / 60_000);
    return `in ${minutes} min`;
  }

  return `in ${hours}h`;
}
