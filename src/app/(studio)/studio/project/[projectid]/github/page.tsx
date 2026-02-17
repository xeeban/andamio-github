/**
 * GitHub Integration Settings Page
 *
 * Studio page for managing the GitHub Project ↔ Andamio project link.
 * Shows connection status, task mapping table, and link management.
 */

"use client";

import { useEffect, use } from "react";
import { useStudioHeader } from "~/components/layout/studio-header";
import { GitHubProjectLink, GitHubSyncStatus } from "~/components/github";
import { GitHubUserLink } from "~/components/github";
import { useGitHubSyncStatus } from "~/hooks/github";
import { useGitHubProjectLinks } from "~/hooks/github";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Badge } from "~/components/ui/badge";
import { AndamioText } from "~/components/andamio";
import { isFeatureEnabled } from "~/config/features";

interface PageProps {
  params: Promise<{ projectid: string }>;
}

export default function GitHubSettingsPage({ params }: PageProps) {
  const { projectid } = use(params);
  const { setBreadcrumbs, setTitle } = useStudioHeader();

  const { data: syncStatus } = useGitHubSyncStatus(projectid);
  const { data: links } = useGitHubProjectLinks();

  const projectLink = links?.find((l) => l.andamio_project_id === projectid);

  useEffect(() => {
    setTitle("GitHub Integration");
    setBreadcrumbs([
      { label: "Studio", href: "/studio" },
      { label: "Project", href: `/studio/project/${projectid}` },
      { label: "GitHub" },
    ]);
  }, [projectid, setBreadcrumbs, setTitle]);

  // Feature gate
  if (!isFeatureEnabled("integrations", "github")) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="py-8 text-center">
            <AndamioText variant="muted">
              GitHub integration is not enabled for this deployment.
            </AndamioText>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="grid gap-6 p-6">
      {/* Connection Card */}
      <GitHubProjectLink
        andamioProjectId={projectid}
        contributorStateId="" // TODO: Get from project context
      />

      {/* Sync Status */}
      {syncStatus?.connected && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-base">Sync Status</CardTitle>
              <GitHubSyncStatus projectId={projectid} />
            </div>
            <CardDescription>
              {syncStatus.task_count} tasks synced
              {syncStatus.pending_approvals > 0 && (
                <> | {syncStatus.pending_approvals} pending approval(s)</>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href={`/studio/project/${projectid}/github/approvals`}>
                  View Approvals
                  {syncStatus.pending_approvals > 0 && (
                    <Badge variant="destructive" className="ml-1">
                      {syncStatus.pending_approvals}
                    </Badge>
                  )}
                </a>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* User Link Card */}
      <GitHubUserLink
        alias="" // TODO: Get from auth context
        walletAddress="" // TODO: Get from auth context
      />

      {/* Task Mapping Table */}
      {projectLink && syncStatus?.connected && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Task Mappings</CardTitle>
            <CardDescription>
              Issues tracked between GitHub and Andamio.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AndamioText variant="muted">
              Task mapping table will be populated when tasks are synced.
            </AndamioText>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
