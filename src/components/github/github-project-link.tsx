/**
 * GitHub Project Link Component
 *
 * Setup wizard for linking a GitHub Project V2 to an Andamio project.
 * Steps: Connect → Select org/repo/project → Confirm.
 */

"use client";

import { useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { AndamioText } from "~/components/andamio";
import {
  useGitHubProjectLinks,
  useCreateGitHubProjectLink,
  useDeleteGitHubProjectLink,
} from "~/hooks/github";
import { GitHubIcon } from "~/components/icons";
import type { CreateProjectLinkRequest } from "~/lib/github/types";

interface GitHubProjectLinkProps {
  andamioProjectId: string;
  contributorStateId: string;
}

export function GitHubProjectLink({
  andamioProjectId,
  contributorStateId,
}: GitHubProjectLinkProps) {
  const { data: links, isLoading } = useGitHubProjectLinks();
  const createLink = useCreateGitHubProjectLink();
  const deleteLink = useDeleteGitHubProjectLink();

  // Form state
  const [installationId, setInstallationId] = useState("");
  const [orgLogin, setOrgLogin] = useState("");
  const [repoName, setRepoName] = useState("");
  const [projectNumber, setProjectNumber] = useState("");
  const [projectNodeId, setProjectNodeId] = useState("");

  // Find existing link for this project
  const existingLink = links?.find(
    (l) => l.andamio_project_id === andamioProjectId,
  );

  const handleConnect = () => {
    const request: CreateProjectLinkRequest = {
      andamio_project_id: andamioProjectId,
      contributor_state_id: contributorStateId,
      gh_installation_id: parseInt(installationId, 10),
      gh_org_login: orgLogin,
      gh_repo_name: repoName,
      gh_project_number: parseInt(projectNumber, 10),
      gh_project_node_id: projectNodeId,
    };

    createLink.mutate(request);
  };

  const handleDisconnect = () => {
    if (existingLink) {
      deleteLink.mutate(existingLink.id);
    }
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-8">
          <AndamioText variant="muted">
            Loading GitHub connection...
          </AndamioText>
        </CardContent>
      </Card>
    );
  }

  // Already connected
  if (existingLink) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <GitHubIcon className="h-5 w-5" />
            Connected to GitHub
          </CardTitle>
          <CardDescription>
            {existingLink.gh_org_login}/{existingLink.gh_repo_name} — Project #
            {existingLink.gh_project_number}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleDisconnect}
              disabled={deleteLink.isPending}
            >
              {deleteLink.isPending ? "Disconnecting..." : "Disconnect"}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  // Not connected — show setup form
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <GitHubIcon className="h-5 w-5" />
          Connect GitHub Project
        </CardTitle>
        <CardDescription>
          Link a GitHub Projects V2 board to sync tasks bidirectionally.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="installation-id">Installation ID</Label>
            <Input
              id="installation-id"
              placeholder="12345678"
              value={installationId}
              onChange={(e) => setInstallationId(e.target.value)}
            />
            <AndamioText variant="small">
              From the GitHub App installation URL after installing.
            </AndamioText>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="org-login">Organization</Label>
            <Input
              id="org-login"
              placeholder="my-org"
              value={orgLogin}
              onChange={(e) => setOrgLogin(e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="repo-name">Repository</Label>
            <Input
              id="repo-name"
              placeholder="my-repo"
              value={repoName}
              onChange={(e) => setRepoName(e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="project-number">Project Number</Label>
            <Input
              id="project-number"
              placeholder="3"
              value={projectNumber}
              onChange={(e) => setProjectNumber(e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="project-node-id">Project Node ID</Label>
            <Input
              id="project-node-id"
              placeholder="PVT_..."
              value={projectNodeId}
              onChange={(e) => setProjectNodeId(e.target.value)}
            />
            <AndamioText variant="small">
              GraphQL node ID. Find via GitHub&apos;s GraphQL API.
            </AndamioText>
          </div>

          <Button
            onClick={handleConnect}
            disabled={
              createLink.isPending ||
              !installationId ||
              !orgLogin ||
              !repoName ||
              !projectNumber ||
              !projectNodeId
            }
          >
            {createLink.isPending ? "Connecting..." : "Connect Project"}
          </Button>

          {createLink.isError && (
            <AndamioText variant="muted" className="text-destructive">
              {createLink.error.message}
            </AndamioText>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
