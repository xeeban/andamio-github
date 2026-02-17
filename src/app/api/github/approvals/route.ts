/**
 * Pending Approvals List
 *
 * GET /api/github/approvals — List all pending approvals
 */

import { NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import {
  getAllPendingApprovals,
  expirePendingApprovals,
} from "~/lib/github/db";
import type { ApprovalsResponse } from "~/lib/github/types";

export async function GET() {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    // Expire old approvals first
    expirePendingApprovals();

    const approvals = getAllPendingApprovals();
    const response: ApprovalsResponse = { approvals };

    return NextResponse.json(response);
  } catch (error) {
    console.error("[GitHub Approvals] Error:", error);
    return NextResponse.json(
      { error: "Failed to list approvals" },
      { status: 500 },
    );
  }
}
