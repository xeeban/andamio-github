/**
 * Sync Trigger Endpoint
 *
 * POST /api/github/sync/[projectId] — Trigger reverse sync (Andamio → GitHub)
 * GET /api/github/sync/[projectId]  — Get sync status for a project
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import { processReverseSync } from "~/lib/github/reverse-sync";
import {
  getProjectLinkByAndamioId,
  getProjectStats,
  expirePendingApprovals,
} from "~/lib/github/db";
import type {
  SyncTriggerRequest,
  SyncStatusResponse,
} from "~/lib/github/types";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    const { projectId } = await params;
    const body = (await request.json()) as SyncTriggerRequest;

    const result = await processReverseSync(projectId, body);

    return NextResponse.json(result);
  } catch (error) {
    console.error("[GitHub Sync] Error:", error);
    return NextResponse.json(
      {
        error: "Sync failed",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    const { projectId } = await params;

    // Expire old approvals
    expirePendingApprovals();

    const projectLink = getProjectLinkByAndamioId(projectId);

    if (!projectLink) {
      const response: SyncStatusResponse = {
        project_link_id: "",
        connected: false,
        last_sync: null,
        task_count: 0,
        pending_approvals: 0,
        errors: [],
      };
      return NextResponse.json(response);
    }

    const stats = getProjectStats(projectLink.id);

    const response: SyncStatusResponse = {
      project_link_id: projectLink.id,
      connected: true,
      last_sync: projectLink.updated_at,
      task_count: stats.taskCount,
      pending_approvals: stats.pendingApprovals,
      errors: [], // TODO: track sync errors
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error("[GitHub Sync] Error:", error);
    return NextResponse.json(
      { error: "Failed to get sync status" },
      { status: 500 },
    );
  }
}
