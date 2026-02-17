/**
 * GitHub GraphQL Client
 *
 * Handles all GitHub Projects V2 API operations via GraphQL:
 * - Reading project items and custom field values
 * - Creating/updating custom fields on project items
 * - Adding issues to projects
 * - Creating issues via REST API
 *
 * Uses installation tokens from github-app.ts for authentication.
 */

import { graphql } from "@octokit/graphql";
import { getInstallationToken, getInstallationOctokit } from "./github-app";
import type {
  GitHubProject,
  GitHubProjectField,
  GitHubProjectItem,
  GitHubFieldIds,
  AndamioStatusLabel,
} from "./types";
import { GITHUB_CUSTOM_FIELDS } from "~/config/github";

// =============================================================================
// GraphQL Client Factory
// =============================================================================

/**
 * Create an authenticated GraphQL client for a specific installation.
 */
async function getGraphQLClient(installationId: number) {
  const token = await getInstallationToken(installationId);
  return graphql.defaults({
    headers: {
      authorization: `token ${token}`,
    },
  });
}

// =============================================================================
// Project Queries
// =============================================================================

/**
 * Fetch a GitHub Project V2 by owner and number.
 */
export async function getProject(
  installationId: number,
  owner: string,
  projectNumber: number,
): Promise<GitHubProject | null> {
  const gql = await getGraphQLClient(installationId);

  const result = await gql<{
    organization: {
      projectV2: {
        id: string;
        title: string;
        number: number;
        url: string;
      } | null;
    };
  }>(
    `
    query($owner: String!, $number: Int!) {
      organization(login: $owner) {
        projectV2(number: $number) {
          id
          title
          number
          url
        }
      }
    }
    `,
    { owner, number: projectNumber },
  );

  return result.organization.projectV2;
}

/**
 * List all Projects V2 for an organization.
 */
export async function listProjects(
  installationId: number,
  owner: string,
): Promise<GitHubProject[]> {
  const gql = await getGraphQLClient(installationId);

  const result = await gql<{
    organization: {
      projectsV2: {
        nodes: Array<{
          id: string;
          title: string;
          number: number;
          url: string;
        }>;
      };
    };
  }>(
    `
    query($owner: String!) {
      organization(login: $owner) {
        projectsV2(first: 50) {
          nodes {
            id
            title
            number
            url
          }
        }
      }
    }
    `,
    { owner },
  );

  return result.organization.projectsV2.nodes;
}

/**
 * Fetch all fields on a GitHub Project V2.
 */
export async function getProjectFields(
  installationId: number,
  projectNodeId: string,
): Promise<GitHubProjectField[]> {
  const gql = await getGraphQLClient(installationId);

  const result = await gql<{
    node: {
      fields: {
        nodes: Array<{
          id: string;
          name: string;
          dataType: string;
        }>;
      };
    };
  }>(
    `
    query($projectId: ID!) {
      node(id: $projectId) {
        ... on ProjectV2 {
          fields(first: 50) {
            nodes {
              ... on ProjectV2Field {
                id
                name
                dataType
              }
              ... on ProjectV2SingleSelectField {
                id
                name
                dataType
              }
              ... on ProjectV2IterationField {
                id
                name
                dataType
              }
            }
          }
        }
      }
    }
    `,
    { projectId: projectNodeId },
  );

  return result.node.fields.nodes as GitHubProjectField[];
}

/**
 * Fetch a specific project item with its field values.
 */
export async function getProjectItem(
  installationId: number,
  itemNodeId: string,
): Promise<GitHubProjectItem | null> {
  const gql = await getGraphQLClient(installationId);

  const result = await gql<{
    node: {
      id: string;
      content: {
        __typename: string;
        id: string;
        number: number;
        title: string;
        body: string;
      };
      fieldValues: {
        nodes: Array<{
          __typename: string;
          field: { name: string };
          text?: string;
          number?: number;
          date?: string;
          name?: string;
        }>;
      };
    } | null;
  }>(
    `
    query($itemId: ID!) {
      node(id: $itemId) {
        ... on ProjectV2Item {
          id
          content {
            __typename
            ... on Issue {
              id
              number
              title
              body
            }
          }
          fieldValues(first: 20) {
            nodes {
              __typename
              ... on ProjectV2ItemFieldTextValue {
                field { name }
                text
              }
              ... on ProjectV2ItemFieldNumberValue {
                field { name }
                number
              }
              ... on ProjectV2ItemFieldDateValue {
                field { name }
                date
              }
              ... on ProjectV2ItemFieldSingleSelectValue {
                field { name }
                name
              }
            }
          }
        }
      }
    }
    `,
    { itemId: itemNodeId },
  );

  if (!result.node) return null;

  return result.node as unknown as GitHubProjectItem;
}

// =============================================================================
// Project Mutations
// =============================================================================

/**
 * Add an existing issue to a GitHub Project V2.
 * Returns the project item ID.
 */
export async function addItemToProject(
  installationId: number,
  projectNodeId: string,
  issueNodeId: string,
): Promise<string> {
  const gql = await getGraphQLClient(installationId);

  const result = await gql<{
    addProjectV2ItemById: {
      item: {
        id: string;
      };
    };
  }>(
    `
    mutation($projectId: ID!, $contentId: ID!) {
      addProjectV2ItemById(input: {
        projectId: $projectId
        contentId: $contentId
      }) {
        item {
          id
        }
      }
    }
    `,
    { projectId: projectNodeId, contentId: issueNodeId },
  );

  return result.addProjectV2ItemById.item.id;
}

/**
 * Update a text field value on a project item.
 */
export async function updateTextFieldValue(
  installationId: number,
  projectNodeId: string,
  itemId: string,
  fieldId: string,
  value: string,
): Promise<void> {
  const gql = await getGraphQLClient(installationId);

  await gql(
    `
    mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $value: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $projectId
        itemId: $itemId
        fieldId: $fieldId
        value: { text: $value }
      }) {
        projectV2Item { id }
      }
    }
    `,
    { projectId: projectNodeId, itemId, fieldId, value },
  );
}

/**
 * Update a number field value on a project item.
 */
export async function updateNumberFieldValue(
  installationId: number,
  projectNodeId: string,
  itemId: string,
  fieldId: string,
  value: number,
): Promise<void> {
  const gql = await getGraphQLClient(installationId);

  await gql(
    `
    mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $value: Float!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $projectId
        itemId: $itemId
        fieldId: $fieldId
        value: { number: $value }
      }) {
        projectV2Item { id }
      }
    }
    `,
    { projectId: projectNodeId, itemId, fieldId, value },
  );
}

/**
 * Update a single-select field value on a project item.
 */
export async function updateSingleSelectFieldValue(
  installationId: number,
  projectNodeId: string,
  itemId: string,
  fieldId: string,
  optionId: string,
): Promise<void> {
  const gql = await getGraphQLClient(installationId);

  await gql(
    `
    mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $projectId
        itemId: $itemId
        fieldId: $fieldId
        value: { singleSelectOptionId: $optionId }
      }) {
        projectV2Item { id }
      }
    }
    `,
    { projectId: projectNodeId, itemId, fieldId, optionId },
  );
}

// =============================================================================
// Issue Operations (REST API)
// =============================================================================

/**
 * Create a GitHub issue in a repository.
 * Used for reverse sync (Andamio → GitHub).
 */
export async function createIssue(
  installationId: number,
  owner: string,
  repo: string,
  title: string,
  body: string,
): Promise<{ nodeId: string; number: number }> {
  const octokit = await getInstallationOctokit(installationId);

  const response = await octokit.issues.create({
    owner,
    repo,
    title,
    body,
  });

  return {
    nodeId: response.data.node_id,
    number: response.data.number,
  };
}

/**
 * Post a comment on a GitHub issue.
 * Used for status updates (e.g., "Assessment pending approval").
 */
export async function postIssueComment(
  installationId: number,
  owner: string,
  repo: string,
  issueNumber: number,
  body: string,
): Promise<void> {
  const octokit = await getInstallationOctokit(installationId);

  await octokit.issues.createComment({
    owner,
    repo,
    issue_number: issueNumber,
    body,
  });
}

// =============================================================================
// Custom Field Setup
// =============================================================================

/**
 * Find or detect existing Andamio custom fields on a project.
 * Returns the field IDs for fields that already exist.
 */
export async function detectCustomFields(
  installationId: number,
  projectNodeId: string,
): Promise<Partial<GitHubFieldIds>> {
  const fields = await getProjectFields(installationId, projectNodeId);
  const fieldIds: Partial<GitHubFieldIds> = {};

  for (const field of fields) {
    if (field.name === GITHUB_CUSTOM_FIELDS.andamioStatus.name) {
      fieldIds.andamio_status = field.id;
    } else if (field.name === GITHUB_CUSTOM_FIELDS.taskHash.name) {
      fieldIds.task_hash = field.id;
    } else if (field.name === GITHUB_CUSTOM_FIELDS.txHash.name) {
      fieldIds.tx_hash = field.id;
    } else if (field.name === GITHUB_CUSTOM_FIELDS.reward.name) {
      fieldIds.reward = field.id;
    } else if (field.name === GITHUB_CUSTOM_FIELDS.expiration.name) {
      fieldIds.expiration = field.id;
    }
  }

  return fieldIds;
}
