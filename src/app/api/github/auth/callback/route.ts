/**
 * GitHub OAuth Callback
 *
 * GET /api/github/auth/callback
 *
 * Called by GitHub after a user authorizes the OAuth flow.
 * Exchanges the code for a token and links the GitHub user
 * to their Andamio wallet.
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import { exchangeOAuthCode } from "~/lib/github/github-app";
import { Octokit } from "@octokit/rest";
import { createUserLink, getUserLinkByGitHubId } from "~/lib/github/db";

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  if (!code) {
    return NextResponse.json(
      { error: "Missing authorization code" },
      { status: 400 },
    );
  }

  try {
    // Parse state — contains andamio_alias and wallet_address
    let stateData: {
      andamio_alias?: string;
      andamio_wallet_address?: string;
    } = {};

    if (state) {
      try {
        stateData = JSON.parse(atob(state)) as typeof stateData;
      } catch {
        return NextResponse.json(
          { error: "Invalid state parameter" },
          { status: 400 },
        );
      }
    }

    if (!stateData.andamio_alias) {
      return NextResponse.json(
        { error: "Missing andamio_alias in state" },
        { status: 400 },
      );
    }

    // Exchange code for token
    const accessToken = await exchangeOAuthCode(code);

    // Fetch GitHub user info
    const octokit = new Octokit({ auth: accessToken });
    const { data: ghUser } = await octokit.users.getAuthenticated();

    // Check if already linked
    const existing = getUserLinkByGitHubId(ghUser.id);
    if (existing) {
      // Redirect with success (already linked)
      const redirectUrl = new URL("/studio", request.url);
      redirectUrl.searchParams.set("gh_linked", "true");
      redirectUrl.searchParams.set("gh_login", existing.gh_login);
      return NextResponse.redirect(redirectUrl);
    }

    // Create user link
    createUserLink({
      gh_user_id: ghUser.id,
      gh_login: ghUser.login,
      andamio_alias: stateData.andamio_alias,
      andamio_wallet_address: stateData.andamio_wallet_address ?? null,
    });

    // Redirect back to studio with success
    const redirectUrl = new URL("/studio", request.url);
    redirectUrl.searchParams.set("gh_linked", "true");
    redirectUrl.searchParams.set("gh_login", ghUser.login);

    return NextResponse.redirect(redirectUrl);
  } catch (error) {
    console.error("[GitHub Auth] OAuth callback error:", error);
    const redirectUrl = new URL("/studio", request.url);
    redirectUrl.searchParams.set("gh_error", "oauth_failed");
    return NextResponse.redirect(redirectUrl);
  }
}
