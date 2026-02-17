/**
 * GitHub Approvals Page
 *
 * Displays pending high-value TX approvals that need manager wallet signing.
 */

"use client";

import { useEffect, use } from "react";
import { useStudioHeader } from "~/components/layout/studio-header";
import { GitHubApprovalQueue } from "~/components/github";
import { useGitHubProjectLinks } from "~/hooks/github";
import { isFeatureEnabled } from "~/config/features";
import { Card, CardContent } from "~/components/ui/card";
import { AndamioText } from "~/components/andamio";

interface PageProps {
  params: Promise<{ projectid: string }>;
}

export default function GitHubApprovalsPage({ params }: PageProps) {
  const { projectid } = use(params);
  const { setBreadcrumbs, setTitle } = useStudioHeader();

  const { data: links } = useGitHubProjectLinks();
  const projectLink = links?.find((l) => l.andamio_project_id === projectid);

  useEffect(() => {
    setTitle("Pending Approvals");
    setBreadcrumbs([
      { label: "Studio", href: "/studio" },
      { label: "Project", href: `/studio/project/${projectid}` },
      { label: "GitHub", href: `/studio/project/${projectid}/github` },
      { label: "Approvals" },
    ]);
  }, [projectid, setBreadcrumbs, setTitle]);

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
    <div className="p-6">
      <GitHubApprovalQueue
        projectLinkId={projectLink?.id}
        ghOrgLogin={projectLink?.gh_org_login}
        ghRepoName={projectLink?.gh_repo_name}
      />
    </div>
  );
}
