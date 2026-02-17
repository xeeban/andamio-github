/**
 * GitHub App Authentication
 *
 * Handles GitHub App JWT signing, installation token caching,
 * and Octokit instance creation for authenticated API calls.
 */

import { createAppAuth } from "@octokit/auth-app";
import { Octokit } from "@octokit/rest";
import { env } from "~/env";
import { GITHUB_CONFIG } from "~/config/github";
import type { InstallationTokenCache } from "./types";

// =============================================================================
// Installation Token Cache
// =============================================================================

/**
 * In-memory cache for installation tokens.
 * Tokens are short-lived (~1 hour), so we cache them for 55 minutes.
 */
const tokenCache = new Map<number, InstallationTokenCache>();

// =============================================================================
// GitHub App Auth
// =============================================================================

/**
 * Validate that required GitHub App env vars are present.
 * Throws if any are missing (called at request time, not startup).
 */
function validateGitHubEnv(): {
  appId: string;
  privateKey: string;
  clientId: string;
  clientSecret: string;
} {
  const appId = env.GITHUB_APP_ID;
  const privateKey = env.GITHUB_APP_PRIVATE_KEY;
  const clientId = env.GITHUB_CLIENT_ID;
  const clientSecret = env.GITHUB_CLIENT_SECRET;

  if (!appId || !privateKey) {
    throw new Error(
      "GitHub App credentials not configured. Set GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY.",
    );
  }

  if (!clientId || !clientSecret) {
    throw new Error(
      "GitHub OAuth credentials not configured. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET.",
    );
  }

  return { appId, privateKey, clientId, clientSecret };
}

/**
 * Create an Octokit instance authenticated as the GitHub App itself (not an installation).
 * Used for listing installations and other app-level operations.
 */
export function getAppOctokit(): Octokit {
  const { appId, privateKey, clientId, clientSecret } = validateGitHubEnv();

  return new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId,
      privateKey,
      clientId,
      clientSecret,
    },
  });
}

/**
 * Get an installation access token, using the cache if available.
 * Installation tokens are scoped to a specific org/user installation
 * and last ~1 hour.
 */
export async function getInstallationToken(
  installationId: number,
): Promise<string> {
  // Check cache
  const cached = tokenCache.get(installationId);
  if (cached && cached.expiresAt > new Date()) {
    return cached.token;
  }

  // Fetch new token
  const { appId, privateKey, clientId, clientSecret } = validateGitHubEnv();

  const auth = createAppAuth({
    appId,
    privateKey,
    clientId,
    clientSecret,
  });

  const result = await auth({
    type: "installation",
    installationId,
  });

  // Cache the token
  const expiresAt = new Date(Date.now() + GITHUB_CONFIG.installationTokenTtlMs);
  tokenCache.set(installationId, {
    token: result.token,
    expiresAt,
    installationId,
  });

  return result.token;
}

/**
 * Create an Octokit instance authenticated as a specific installation.
 * Used for repo-level operations (issues, PRs, projects).
 */
export async function getInstallationOctokit(
  installationId: number,
): Promise<Octokit> {
  const token = await getInstallationToken(installationId);
  return new Octokit({ auth: token });
}

/**
 * Clear the cached token for an installation.
 * Call this if you get a 401 response to force a token refresh.
 */
export function clearInstallationTokenCache(installationId: number): void {
  tokenCache.delete(installationId);
}

/**
 * Get the GitHub OAuth authorization URL for user linking.
 * The user will be redirected to GitHub to authorize, then back to our callback URL.
 */
export function getOAuthAuthorizeUrl(state: string): string {
  const { clientId } = validateGitHubEnv();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${process.env.NEXTAUTH_URL ?? ""}/api/github/auth/callback`,
    scope: "read:user",
    state,
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

/**
 * Exchange an OAuth code for a GitHub access token.
 * Used in the user linking flow.
 */
export async function exchangeOAuthCode(code: string): Promise<string> {
  const { clientId, clientSecret } = validateGitHubEnv();

  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
    }),
  });

  if (!response.ok) {
    throw new Error(`GitHub OAuth token exchange failed: ${response.status}`);
  }

  const data = (await response.json()) as {
    access_token?: string;
    error?: string;
  };

  if (data.error || !data.access_token) {
    throw new Error(
      `GitHub OAuth error: ${data.error ?? "no access_token returned"}`,
    );
  }

  return data.access_token;
}
