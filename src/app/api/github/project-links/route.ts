/**
 * Project Links CRUD
 *
 * GET /api/github/project-links  — List all project links
 * POST /api/github/project-links — Create a new project link
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import { getAllProjectLinks, createProjectLink } from "~/lib/github/db";
import { detectCustomFields } from "~/lib/github/github-graphql";
import type {
  CreateProjectLinkRequest,
  ProjectLinksResponse,
} from "~/lib/github/types";

export async function GET() {
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    const links = getAllProjectLinks();
    const response: ProjectLinksResponse = { links };
    return NextResponse.json(response);
  } catch (error) {
    console.error("[GitHub Project Links] Error:", error);
    return NextResponse.json(
      { error: "Failed to list project links" },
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
    const body = (await request.json()) as CreateProjectLinkRequest;

    // Validate required fields
    if (
      !body.andamio_project_id ||
      !body.contributor_state_id ||
      !body.gh_installation_id ||
      !body.gh_org_login ||
      !body.gh_repo_name ||
      !body.gh_project_number ||
      !body.gh_project_node_id
    ) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 },
      );
    }

    // Detect existing custom fields on the project
    const detectedFields = await detectCustomFields(
      body.gh_installation_id,
      body.gh_project_node_id,
    );

    // Create the project link
    const link = createProjectLink({
      andamio_project_id: body.andamio_project_id,
      contributor_state_id: body.contributor_state_id,
      gh_installation_id: body.gh_installation_id,
      gh_org_login: body.gh_org_login,
      gh_repo_name: body.gh_repo_name,
      gh_project_number: body.gh_project_number,
      gh_project_node_id: body.gh_project_node_id,
      gh_field_ids: {
        andamio_status: detectedFields.andamio_status ?? null,
        task_hash: detectedFields.task_hash ?? null,
        tx_hash: detectedFields.tx_hash ?? null,
        reward: detectedFields.reward ?? null,
        expiration: detectedFields.expiration ?? null,
      },
    });

    return NextResponse.json(link, { status: 201 });
  } catch (error) {
    console.error("[GitHub Project Links] Error:", error);

    // Handle unique constraint violations
    if (
      error instanceof Error &&
      error.message.includes("UNIQUE constraint failed")
    ) {
      return NextResponse.json(
        {
          error:
            "A project link already exists for this Andamio project or GitHub project",
        },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { error: "Failed to create project link" },
      { status: 500 },
    );
  }
}
