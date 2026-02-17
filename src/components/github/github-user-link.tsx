/**
 * GitHub User Link Component
 *
 * Allows users to link their GitHub account to their Andamio wallet.
 * Uses OAuth flow for GitHub authentication.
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
import { AndamioText } from "~/components/andamio";
import { useGitHubUserLink } from "~/hooks/github";
import { GitHubIcon, SuccessIcon } from "~/components/icons";

interface GitHubUserLinkProps {
  alias: string;
  walletAddress: string;
}

export function GitHubUserLink({ alias, walletAddress }: GitHubUserLinkProps) {
  const { data: linkStatus, isLoading } = useGitHubUserLink(alias);

  const handleLinkGitHub = () => {
    // Build state parameter with Andamio identity
    const state = btoa(
      JSON.stringify({
        andamio_alias: alias,
        andamio_wallet_address: walletAddress,
      }),
    );

    // Redirect to GitHub OAuth
    window.location.href = `/api/github/auth/callback?state=${state}`;
    // Note: In production, this should use getOAuthAuthorizeUrl() from the server.
    // For now, the OAuth flow starts from the GitHub App's authorization URL.
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="py-6">
          <AndamioText variant="muted">Checking GitHub link...</AndamioText>
        </CardContent>
      </Card>
    );
  }

  if (linkStatus?.linked && linkStatus.user_link) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <SuccessIcon className="text-primary h-4 w-4" />
            GitHub Account Linked
          </CardTitle>
          <CardDescription>
            @{linkStatus.user_link.gh_login} → {alias}
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <GitHubIcon className="h-4 w-4" />
          Link GitHub Account
        </CardTitle>
        <CardDescription>
          Connect your GitHub account to participate in GitHub-synced projects.
          Your contributions will be tracked on-chain.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button onClick={handleLinkGitHub} variant="outline">
          <GitHubIcon className="mr-2 h-4 w-4" />
          Connect GitHub
        </Button>
      </CardContent>
    </Card>
  );
}
