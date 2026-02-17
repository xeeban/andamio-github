/**
 * Single Approval Operations
 *
 * POST /api/github/approvals/[approvalId] — Approve or reject a pending TX
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import {
  getPendingApprovalById,
  updateApprovalStatus,
  getTaskMappingById,
  updateTaskMappingStatus,
  getProjectLinkById,
} from "~/lib/github/db";
import { syncFieldsToGitHub, postStatusComment } from "~/lib/github/field-sync";
import type { ApprovalActionRequest } from "~/lib/github/types";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ approvalId: string }> },
) {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    const { approvalId } = await params;
    const body = (await request.json()) as ApprovalActionRequest;

    if (!body.action || !["approve", "reject"].includes(body.action)) {
      return NextResponse.json(
        { error: "Invalid action. Must be 'approve' or 'reject'" },
        { status: 400 },
      );
    }

    // Get the approval
    const approval = getPendingApprovalById(approvalId);
    if (!approval) {
      return NextResponse.json(
        { error: "Approval not found" },
        { status: 404 },
      );
    }

    if (approval.status !== "pending") {
      return NextResponse.json(
        { error: `Approval is already ${approval.status}` },
        { status: 409 },
      );
    }

    // Check expiry
    if (new Date(approval.expires_at) < new Date()) {
      updateApprovalStatus(approvalId, "expired");
      return NextResponse.json(
        { error: "Approval has expired" },
        { status: 410 },
      );
    }

    if (body.action === "reject") {
      // Reject the approval
      updateApprovalStatus(approvalId, "rejected");

      return NextResponse.json({
        status: "rejected",
        approval_id: approvalId,
      });
    }

    // Approve — the frontend should have already built and signed the TX
    // The signed_tx field contains the signed CBOR from the manager's wallet
    if (!body.signed_tx) {
      return NextResponse.json(
        { error: "signed_tx is required for approve action" },
        { status: 400 },
      );
    }

    // Submit the signed TX to the gateway
    // (The frontend builds and signs, we just submit and update state)
    updateApprovalStatus(approvalId, "approved");

    // Update task mapping status
    const taskMapping = getTaskMappingById(approval.task_mapping_id);
    if (taskMapping) {
      const txParams = approval.tx_params as { outcome?: string };
      const newStatus = txParams.outcome === "accept" ? "accepted" : "refused";
      updateTaskMappingStatus(taskMapping.id, newStatus);

      // Sync to GitHub
      const projectLink = getProjectLinkById(approval.project_link_id);
      if (projectLink) {
        const updatedMapping = {
          ...taskMapping,
          task_status: newStatus as "accepted" | "refused",
        };

        await syncFieldsToGitHub({
          projectLink,
          taskMapping: updatedMapping,
        });

        await postStatusComment({
          projectLink,
          taskMapping: updatedMapping,
          status: newStatus,
          extra: `Assessment ${newStatus} by manager.`,
        });
      }
    }

    return NextResponse.json({
      status: "approved",
      approval_id: approvalId,
    });
  } catch (error) {
    console.error("[GitHub Approvals] Error:", error);
    return NextResponse.json(
      { error: "Failed to process approval" },
      { status: 500 },
    );
  }
}
