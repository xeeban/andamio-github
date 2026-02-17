/**
 * GitHub Issue Badge
 *
 * Small badge displaying a GitHub issue number, linking to GitHub.
 * Used on task cards to show the linked issue.
 */

"use client";

import { Badge } from "~/components/ui/badge";
import { ExternalLinkIcon, GitHubIcon } from "~/components/icons";

interface GitHubIssueBadgeProps {
  issueNumber: number;
  orgLogin: string;
  repoName: string;
}

export function GitHubIssueBadge({
  issueNumber,
  orgLogin,
  repoName,
}: GitHubIssueBadgeProps) {
  const url = `https://github.com/${orgLogin}/${repoName}/issues/${issueNumber}`;

  return (
    <Badge variant="outline" className="gap-1" asChild>
      <a href={url} target="_blank" rel="noopener noreferrer">
        <GitHubIcon className="h-3 w-3" />#{issueNumber}
        <ExternalLinkIcon className="h-2.5 w-2.5" />
      </a>
    </Badge>
  );
}
