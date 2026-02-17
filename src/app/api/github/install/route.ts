/**
 * GitHub App Installation Callback
 *
 * GET /api/github/install
 *
 * Called by GitHub after a user installs the GitHub App on their org/repo.
 * Stores the installation ID for later use.
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";

export async function GET(request: NextRequest) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const installationId = searchParams.get("installation_id");
  const setupAction = searchParams.get("setup_action");

  if (!installationId) {
    return NextResponse.json(
      { error: "Missing installation_id" },
      { status: 400 },
    );
  }

  console.log(
    `[GitHub Install] App installed: installation_id=${installationId}, action=${setupAction}`,
  );

  // Redirect back to the studio with the installation ID
  // The frontend will pick this up and complete the project linking
  const redirectUrl = new URL("/studio", request.url);
  redirectUrl.searchParams.set("gh_installation_id", installationId);

  if (setupAction) {
    redirectUrl.searchParams.set("gh_setup_action", setupAction);
  }

  return NextResponse.redirect(redirectUrl);
}
