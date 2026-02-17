/**
 * User Link Operations
 *
 * GET /api/github/user-link   — Check if the current user has linked their GitHub
 * POST /api/github/user-link  — Link a GitHub user to an Andamio wallet
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import { Octokit } from "@octokit/rest";
import {
  getUserLinkByGitHubId,
  getUserLinkByAlias,
  createUserLink,
} from "~/lib/github/db";
import type {
  UserLinkResponse,
  CreateUserLinkRequest,
} from "~/lib/github/types";

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    // Get alias from query params
    const alias = request.nextUrl.searchParams.get("alias");

    if (!alias) {
      return NextResponse.json(
        { error: "Missing alias query parameter" },
        { status: 400 },
      );
    }

    const userLink = getUserLinkByAlias(alias);

    const response: UserLinkResponse = {
      linked: !!userLink,
      user_link: userLink,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error("[GitHub User Link] Error:", error);
    return NextResponse.json(
      { error: "Failed to get user link" },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    const body = (await request.json()) as CreateUserLinkRequest;

    if (!body.gh_access_token || !body.andamio_alias) {
      return NextResponse.json(
        { error: "Missing required fields: gh_access_token, andamio_alias" },
        { status: 400 },
      );
    }

    // Fetch GitHub user info using the provided token
    const octokit = new Octokit({ auth: body.gh_access_token });
    const { data: ghUser } = await octokit.users.getAuthenticated();

    // Check if already linked
    const existing = getUserLinkByGitHubId(ghUser.id);
    if (existing) {
      return NextResponse.json(
        {
          error: "GitHub account already linked",
          existing_link: existing,
        },
        { status: 409 },
      );
    }

    // Create link
    const userLink = createUserLink({
      gh_user_id: ghUser.id,
      gh_login: ghUser.login,
      andamio_alias: body.andamio_alias,
      andamio_wallet_address: body.andamio_wallet_address ?? null,
    });

    return NextResponse.json(userLink, { status: 201 });
  } catch (error) {
    console.error("[GitHub User Link] Error:", error);
    return NextResponse.json(
      { error: "Failed to create user link" },
      { status: 500 },
    );
  }
}
