/**
 * Single Project Link Operations
 *
 * GET /api/github/project-links/[linkId]    — Get a project link
 * DELETE /api/github/project-links/[linkId] — Delete a project link
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import { getProjectLinkById, deleteProjectLink } from "~/lib/github/db";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ linkId: string }> },
) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    const { linkId } = await params;
    const link = getProjectLinkById(linkId);

    if (!link) {
      return NextResponse.json(
        { error: "Project link not found" },
        { status: 404 },
      );
    }

    return NextResponse.json(link);
  } catch (error) {
    console.error("[GitHub Project Links] Error:", error);
    return NextResponse.json(
      { error: "Failed to get project link" },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ linkId: string }> },
) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    const { linkId } = await params;
    const link = getProjectLinkById(linkId);

    if (!link) {
      return NextResponse.json(
        { error: "Project link not found" },
        { status: 404 },
      );
    }

    deleteProjectLink(linkId);

    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[GitHub Project Links] Error:", error);
    return NextResponse.json(
      { error: "Failed to delete project link" },
      { status: 500 },
    );
  }
}
