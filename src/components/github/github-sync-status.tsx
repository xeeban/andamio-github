/**
 * GitHub Sync Status Component
 *
 * Real-time sync status badge showing connection state,
 * last sync time, and error count.
 */

"use client";

import { Badge } from "~/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useGitHubSyncStatus } from "~/hooks/github";
import { GitHubIcon } from "~/components/icons";

interface GitHubSyncStatusProps {
  projectId: string;
}

export function GitHubSyncStatus({ projectId }: GitHubSyncStatusProps) {
  const { data: status, isLoading } = useGitHubSyncStatus(projectId);

  if (isLoading || !status) {
    return null;
  }

  if (!status.connected) {
    return (
      <Badge variant="outline" className="gap-1">
        <GitHubIcon className="h-3 w-3" />
        Not connected
      </Badge>
    );
  }

  const lastSyncText = status.last_sync
    ? formatRelativeTime(status.last_sync)
    : "Never";

  const hasErrors = status.errors.length > 0;

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge
            variant={hasErrors ? "destructive" : "secondary"}
            className="gap-1"
          >
            <GitHubIcon className="h-3 w-3" />
            {status.task_count} tasks
            {status.pending_approvals > 0 && (
              <span className="ml-1">({status.pending_approvals} pending)</span>
            )}
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          <p>Last sync: {lastSyncText}</p>
          {hasErrors && (
            <p className="text-destructive">
              {status.errors.length} sync error(s)
            </p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function formatRelativeTime(isoDate: string): string {
  const diff = Date.now() - new Date(isoDate).getTime();
  const minutes = Math.floor(diff / 60_000);

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
