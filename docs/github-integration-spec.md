# GitHub Projects ↔ Andamio On-Chain Integration — Implementation Specification

> **Status**: DRAFT — Awaiting review
> **Date**: 2026-02-16
> **Repo**: `andamio-github` (fork of andamio-app-template)

---

## 1. Overview

This specification details how the GitHub integration will be implemented within the existing andamio-github codebase. It covers every new file, every modified file, all new dependencies, environment variables, and how the new code integrates with existing patterns (gateway client, React Query hooks, feature flags, config system, studio layout).

---

## 2. Architecture Diagrams

### 2.1 System Architecture — High Level

Shows the three external systems (GitHub, Andamio Gateway, Cardano) and how the Next.js app bridges them.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                              EXTERNAL SYSTEMS                                │
│                                                                              │
│  ┌─────────────────────┐                          ┌───────────────────────┐ │
│  │   GitHub Platform    │                          │  Andamio Gateway API  │ │
│  │                      │                          │  dev.api.andamio.io   │ │
│  │  ┌───────────────┐  │                          │                       │ │
│  │  │ Projects V2   │  │                          │  /api/v2/project/*    │ │
│  │  │ (Board/Table) │  │                          │  /api/v2/tx/*         │ │
│  │  │               │  │                          │  /api/v2/auth/*       │ │
│  │  │ Custom Fields │  │                          └───────────┬───────────┘ │
│  │  │ Issues        │  │                                      │             │
│  │  │ Pull Requests │  │                                      │             │
│  │  └───────────────┘  │                          ┌───────────▼───────────┐ │
│  └──────────┬───────────┘                          │  Cardano Blockchain   │ │
│             │                                      │  (preprod / mainnet)  │ │
│             │                                      │                       │ │
│             │                                      │  Andamio Smart        │ │
│             │                                      │  Contracts (UTxOs)    │ │
│             │                                      └───────────────────────┘ │
└─────────────┼──────────────────────────────────────────────────┼─────────────┘
              │                                                  │
              │  webhooks (push)                                 │
              │  GraphQL API (pull)                              │  REST API
              │                                                  │
┌─────────────▼──────────────────────────────────────────────────▼─────────────┐
│                                                                              │
│                        ANDAMIO GITHUB (Next.js App)                          │
│                                                                              │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                        API Layer (Next.js Routes)                    │   │
│  │                                                                      │   │
│  │  /api/github/webhook    ← GitHub pushes events here                 │   │
│  │  /api/github/install    ← GitHub App installation callback          │   │
│  │  /api/github/auth/*     ← OAuth for user linking                    │   │
│  │  /api/github/sync/*     ← Manual sync trigger                      │   │
│  │  /api/github/project-links/*  ← CRUD for project links             │   │
│  │  /api/github/approvals/*      ← Pending TX approval queue          │   │
│  │  /api/gateway/[...path] ← Existing proxy to Andamio Gateway        │   │
│  └──────────┬───────────────────────────────────────────┬──────────────┘   │
│             │                                           │                   │
│  ┌──────────▼──────────────────┐   ┌───────────────────▼────────────────┐  │
│  │     GitHub Bridge Layer     │   │    Existing Andamio App Layer      │  │
│  │     (src/lib/github/)       │   │    (src/lib/gateway.ts)            │  │
│  │                              │   │                                    │  │
│  │  webhook-handler.ts         │   │  gateway<T>(path)                  │  │
│  │  status-engine.ts           │   │  gatewayAuth<T>(path, jwt)         │  │
│  │  github-graphql.ts   ──────────→│  gatewayPost<T>(path, body)        │  │
│  │  field-sync.ts              │   │  gatewayAuthPost<T>(path, jwt, body│  │
│  │  reverse-sync.ts           │   │                                    │  │
│  │  server-wallet.ts          │   │  → Andamio Gateway → Cardano       │  │
│  │  github-app.ts (auth)      │   └────────────────────────────────────┘  │
│  │  db.ts (SQLite)             │                                           │
│  └──────────┬──────────────────┘                                           │
│             │                                                              │
│  ┌──────────▼──────────────────────────────────────────────────────────┐   │
│  │                  Local SQLite Database                               │   │
│  │                  (data/github-bridge.db)                             │   │
│  │                                                                      │   │
│  │  project_links  │  task_mappings  │  user_links  │  pending_approvals│   │
│  └──────────────────────────────────────────────────────────────────────┘   │
│                                                                              │
│  ┌──────────────────────────────────────────────────────────────────────┐   │
│  │                        Frontend (React)                              │   │
│  │                                                                      │   │
│  │  hooks/github/           components/github/       Studio Pages       │   │
│  │  use-github-project-     github-project-link.tsx   /github/page.tsx  │   │
│  │    link.ts               github-sync-status.tsx    /github/approvals │   │
│  │  use-github-approvals.ts github-approval-queue.tsx                   │   │
│  │  use-github-sync-        github-user-link.tsx                        │   │
│  │    status.ts             github-issue-badge.tsx                      │   │
│  └──────────────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Data Flow — Inbound (GitHub → Andamio)

Step-by-step flow when a manager moves a GitHub issue to a new status column.

```
   GITHUB                    NEXT.JS APP                       ANDAMIO
   ──────                    ───────────                       ───────

   Manager moves issue
   from "Todo" to "Ready"
          │
          │  POST /api/github/webhook
          │  x-hub-signature-256: sha256=...
          │  x-github-event: projects_v2_item
          ▼
   ┌─────────────────┐
   │ webhook/route.ts │
   │                  │
   │ 1. Verify HMAC   │
   │ 2. Parse event   │
   │ 3. Return 200    │──→ (GitHub gets fast 200 OK)
   │ 4. Process async  │
   └────────┬─────────┘
            │
            ▼
   ┌─────────────────────┐
   │  webhook-handler.ts  │
   │                      │
   │ Route by event type: │
   │ projects_v2_item     │
   │   .edited            │
   │   .changes.field_    │
   │    value.to="Ready"  │
   └────────┬─────────────┘
            │
            ▼
   ┌─────────────────────┐
   │  status-engine.ts    │
   │                      │
   │ "Ready" → transition:│
   │  action: publishTask │
   │  serverAutoSign: true│
   │  txType: TASKS_MANAGE│
   └────────┬─────────────┘
            │
            ├──→ SQLite: update task_mapping
            │    status = 'publishing'
            │
            ▼
   ┌─────────────────────┐        ┌────────────────────┐
   │ Gateway Client       │ POST   │ Andamio Gateway    │
   │ gatewayPost(         │──────→ │                    │
   │   "/api/v2/tx/       │        │ Build unsigned TX  │
   │    project-manager/  │ ◄───── │ Return CBOR        │
   │    tasks-manage",    │        └────────────────────┘
   │   { tasks: [...] })  │
   └────────┬─────────────┘
            │
            ▼
   ┌─────────────────────┐
   │  server-wallet.ts    │
   │                      │
   │  Sign unsigned CBOR  │
   │  with server mnemonic│
   └────────┬─────────────┘
            │
            ▼
   ┌─────────────────────┐        ┌────────────────────┐
   │ Gateway Client       │ POST   │ Andamio Gateway    │
   │ gatewayPost(         │──────→ │                    │
   │   "/api/v2/tx/submit"│        │ Submit to Cardano  │
   │   { signed_tx })     │ ◄───── │ Return txHash      │
   └────────┬─────────────┘        └────────────────────┘
            │
            │  On TX confirmation:
            │
            ├──→ SQLite: update task_mapping
            │    status = 'on_chain'
            │    andamio_task_hash = <hash>
            │
            ▼
   ┌─────────────────────┐        ┌────────────────────┐
   │  field-sync.ts       │GraphQL │ GitHub Projects V2 │
   │                      │──────→ │                    │
   │  Update custom fields│        │ Andamio Status =   │
   │  on project item     │        │   "On-Chain"       │
   │                      │        │ Task Hash = abc... │
   │                      │        │ TX Hash = def...   │
   └──────────────────────┘        └────────────────────┘
```

### 2.3 Data Flow — Outbound / Reverse Sync (Andamio → GitHub)

When a task is created or modified in the Andamio web app.

```
   BROWSER                   NEXT.JS APP                       GITHUB
   ───────                   ───────────                       ──────

   Manager creates task
   in Project Studio
          │
          │  POST /api/gateway/api/v2/project/manager/task/create
          ▼
   ┌─────────────────────┐        ┌────────────────────┐
   │ Gateway Proxy        │──────→ │ Andamio Gateway    │
   │ /api/gateway/[..path]│        │ Create draft task  │
   │                      │ ◄───── │ Return task index  │
   └────────┬─────────────┘        └────────────────────┘
            │
            │  React hook onSuccess callback:
            ▼
   ┌─────────────────────┐
   │ POST /api/github/    │
   │ sync/[projectId]     │
   │                      │
   │ { event: "task_      │
   │   created",          │
   │   taskIndex: 5,      │
   │   title: "Fix bug" } │
   └────────┬─────────────┘
            │
            ▼
   ┌─────────────────────┐
   │  reverse-sync.ts     │
   │                      │
   │ 1. Look up project   │
   │    link in SQLite     │
   │ 2. Get installation  │
   │    token              │
   └────────┬─────────────┘
            │
            ├──→ SQLite: create task_mapping
            │    status = 'draft'
            │
            ▼
   ┌─────────────────────┐        ┌────────────────────┐
   │  github-graphql.ts   │REST    │ GitHub REST API    │
   │                      │──────→ │                    │
   │  Create issue in repo│        │ POST /repos/:owner │
   │                      │ ◄───── │   /:repo/issues    │
   │                      │        │ Return issue #42   │
   └────────┬─────────────┘        └────────────────────┘
            │
            ▼
   ┌─────────────────────┐        ┌────────────────────┐
   │  github-graphql.ts   │GraphQL │ GitHub Projects V2 │
   │                      │──────→ │                    │
   │  Add issue to project│        │ addProjectV2Item   │
   │  Set custom fields   │        │ updateFieldValues  │
   │  - Andamio Status    │        │                    │
   │  - Reward amount     │        │ Issue #42 appears  │
   │  - Expiration date   │        │ on project board   │
   └──────────────────────┘        └────────────────────┘
```

### 2.4 Data Flow — High-Value TX (Assessment with Manual Signing)

This is the most complex flow: GitHub status change triggers an approval queue in the web app, requiring the manager's wallet signature.

```
   GITHUB              NEXT.JS SERVER           NEXT.JS BROWSER         CARDANO
   ──────              ──────────────           ───────────────         ───────

   Manager moves issue
   to "Done" column
        │
        │ webhook
        ▼
   webhook-handler.ts
        │
        ▼
   status-engine.ts
   "Done" → assessTask
   requiresWalletSign: true ←── KEY: Server wallet CANNOT sign this
        │
        ├──→ SQLite: Create pending_approval
        │    { txType: "TASKS_ASSESS", status: "pending", expiresAt: +24h }
        │
        ▼
   github-graphql.ts ──→ Post comment on GitHub issue:
                          "🔗 Assessment pending. Approve in Andamio: <link>"

        ═══════════════════════════════════════════════════════════

   Later, manager opens Andamio web app...

                                        Manager visits
                                        /studio/project/:id/github/approvals
                                              │
                                              ▼
                                        useGitHubApprovals() hook
                                        GET /api/github/approvals
                                              │
                                              ▼
                                        SQLite: query pending_approvals
                                        WHERE status = 'pending'
                                              │
                                              ▼
                                        Render approval queue:
                                        ┌─────────────────────┐
                                        │ Issue #42            │
                                        │ Reward: 50 ADA       │
                                        │ [Approve & Sign]     │
                                        └──────────┬──────────┘
                                                   │
                                        Manager clicks "Approve & Sign"
                                                   │
                                                   ▼
                                        useTransaction() hook
                                        (existing TX flow)
                                                   │
                                        1. BUILD: POST /api/gateway/
                                           api/v2/tx/project-manager/
                                           tasks-assess
                                                   │           ┌─────────────┐
                                        2. SIGN: ──────────→  │ Manager's   │
                                           wallet.signTx()     │ Browser     │
                                           (manager's wallet)  │ Wallet      │
                                                   │ ◄──────── │ (Nami, etc) │
                                                   │           └─────────────┘
                                        3. SUBMIT: POST /api/gateway/
                                           api/v2/tx/submit
                                                   │                    ┌─────────┐
                                                   │ ──────────────────→│ Cardano │
                                                   │                    │ Submit  │
                                                   │ ◄──────────────── │ TX      │
                                                   │  txHash            └─────────┘
                                                   │
                                        4. On confirmation:
                                                   │
                              ┌────────────────────┤
                              │                    │
                              ▼                    ▼
                     SQLite: update         POST /api/github/
                     pending_approval       sync/:projectId
                     status='approved'            │
                                                  ▼
                     SQLite: update         field-sync.ts
                     task_mapping           Update GH fields:
                     status='accepted'      - Status = "Accepted"
                                            - TX Hash = <hash>
                                            Post GH comment:
                                            "✅ Accepted on-chain"
```

### 2.5 Entity Relationship Diagram

Shows how the SQLite bridge tables relate to each other and to external IDs.

```
┌───────────────────────────────────────┐
│            project_links               │
├───────────────────────────────────────┤
│ id (PK)                               │
│ andamio_project_id ←──── Andamio      │
│ contributor_state_id ←── On-chain ID  │
│ gh_installation_id  ←─── GitHub App   │
│ gh_org_login                           │
│ gh_repo_name                           │
│ gh_project_number   ←─── GH Project # │
│ gh_project_node_id  ←─── GH GraphQL   │
│ gh_field_ids (JSON)                    │
│ server_wallet_address                  │
│ created_at, updated_at                 │
└───────────────┬───────────────────────┘
                │ 1
                │
                │ many
┌───────────────▼───────────────────────┐
│            task_mappings               │
├───────────────────────────────────────┤
│ id (PK)                               │
│ project_link_id (FK) ─── project_links│
│ gh_issue_node_id    ←─── GH GraphQL   │
│ gh_issue_number     ←─── GH Issue #   │
│ gh_project_item_id  ←─── GH Item ID   │
│ andamio_task_hash   ←─── On-chain hash│
│ andamio_task_index  ←─── Draft index  │
│ task_status (enum)                     │
│ reward_lovelace                        │
│ last_synced_at                         │
│ last_gh_event_id    ←─── Dedup key    │
└───────────────┬───────────────────────┘
                │ 1
                │
                │ many
┌───────────────▼───────────────────────┐
│          pending_approvals             │
├───────────────────────────────────────┤
│ id (PK)                               │
│ project_link_id (FK)                   │
│ task_mapping_id (FK) ─── task_mappings │
│ tx_type                                │
│ tx_params (JSON)                       │
│ status (pending/approved/rejected/     │
│         expired)                       │
│ gh_issue_number                        │
│ created_at, expires_at                 │
└───────────────────────────────────────┘

┌───────────────────────────────────────┐
│             user_links                 │
├───────────────────────────────────────┤
│ id (PK)                               │
│ gh_user_id          ←─── GitHub ID    │
│ gh_login            ←─── @username    │
│ andamio_alias       ←─── On-chain     │
│ andamio_wallet_address                 │
│ linked_at                              │
└───────────────────────────────────────┘
  (independent — not FK'd to projects,
   a user can contribute to any linked project)
```

### 2.6 Task Lifecycle State Machine

Shows valid state transitions for a task mapping in the bridge.

```
                    ┌──────────────────────────────────────────────────┐
                    │           GitHub Status Change Triggers           │
                    └──────────────────────────────────────────────────┘

                                  Issue added to project
                                  or status → "Todo"
                                        │
                                        ▼
                               ┌─────────────────┐
                               │                  │
                               │      DRAFT       │  (DB only, no TX)
                               │                  │
                               └────────┬─────────┘
                                        │
                                        │ Status → "Ready"
                                        │ (server wallet auto-signs)
                                        ▼
                               ┌─────────────────┐
                               │                  │
                               │   PUBLISHING     │  (TX submitted, awaiting confirm)
                               │                  │
                               └────────┬─────────┘
                                        │
                                        │ TX confirmed on Cardano
                                        ▼
                               ┌─────────────────┐
                               │                  │
                               │    ON_CHAIN      │  (Task exists on-chain)
                               │                  │
                               └────────┬─────────┘
                                        │
                                        │ Issue assigned + Status → "In Progress"
                                        │ (server wallet auto-signs)
                                        ▼
                               ┌─────────────────┐
                               │                  │
                               │    COMMITTED     │  (Contributor locked in)
                               │                  │
                               └────────┬─────────┘
                                        │
                                        │ PR opened or Status → "In Review"
                                        │ (server wallet auto-signs)
                                        ▼
                               ┌─────────────────┐
                               │                  │
                               │    SUBMITTED     │  (Evidence on-chain)
                               │                  │
                               └────────┬─────────┘
                                        │
                          ┌─────────────┴─────────────┐
                          │                           │
                          │ Status → "Done"           │ Status → "Rejected"
                          │ (manager signs in app)    │ (manager signs in app)
                          ▼                           ▼
                 ┌─────────────────┐         ┌─────────────────┐
                 │                  │         │                  │
                 │    ACCEPTED     │         │     REFUSED      │
                 │                  │         │                  │
                 │  (treasury       │         │  (no payout)     │
                 │   payout queued) │         │                  │
                 └──────────────────┘         └──────────────────┘


 Legend:
  ───── Automatic (server wallet signs, no human interaction)
  ═════ Manual (manager must sign in Andamio web app)

 Signing boundaries:
  DRAFT → ON_CHAIN:   Server wallet (metadata only, ~0.2 ADA fee)
  ON_CHAIN → COMMITTED: Server wallet (commitment only, ~0.2 ADA fee)
  COMMITTED → SUBMITTED: Server wallet (evidence hash, ~0.2 ADA fee)
  SUBMITTED → ACCEPTED:  Manager's wallet (treasury payout, up to N ADA)
  SUBMITTED → REFUSED:   Manager's wallet (no payout, but on-chain record)
```

### 2.7 Component Architecture — Frontend Layers

```
┌──────────────────────────────────────────────────────────────────┐
│                          Studio Pages                             │
│                                                                   │
│  /studio/project/[projectid]/github/page.tsx                     │
│  /studio/project/[projectid]/github/approvals/page.tsx           │
│                                                                   │
│  Uses: StudioHeaderContext (breadcrumbs, title, actions)          │
│  Auth: ConnectWalletGate (requires auth)                         │
└───────────────────────────┬──────────────────────────────────────┘
                            │ imports
                            ▼
┌──────────────────────────────────────────────────────────────────┐
│                      GitHub Components                            │
│                      (src/components/github/)                     │
│                                                                   │
│  ┌──────────────────┐  ┌──────────────────┐  ┌────────────────┐ │
│  │ GitHubProject    │  │ GitHubApproval   │  │ GitHubSync     │ │
│  │ Link             │  │ Queue            │  │ Status         │ │
│  │                  │  │                  │  │                │ │
│  │ - Setup wizard   │  │ - Approval cards │  │ - Badge w/     │ │
│  │ - Select org     │  │ - Sign button    │  │   last sync    │ │
│  │ - Select project │  │ - Reject button  │  │ - Error count  │ │
│  │ - Connect button │  │ - Expiry timer   │  │ - Refresh btn  │ │
│  └────────┬─────────┘  └────────┬─────────┘  └───────┬────────┘ │
│           │                     │                     │          │
│  ┌────────┴─────────┐  ┌───────┴──────────┐  ┌───────┴────────┐ │
│  │ GitHubUserLink   │  │ GitHubIssueBadge │  │                │ │
│  │                  │  │                  │  │  (shared UI:   │ │
│  │ - OAuth flow     │  │ - Badge on task  │  │   AndamioText  │ │
│  │ - Wallet connect │  │   cards          │  │   shadcn/ui    │ │
│  │ - Link accounts  │  │ - Links to GH    │  │   semantic     │ │
│  └──────────────────┘  └──────────────────┘  │   colors)      │ │
│                                               └────────────────┘ │
└───────────────────────────┬──────────────────────────────────────┘
                            │ uses
                            ▼
┌──────────────────────────────────────────────────────────────────┐
│                       React Query Hooks                           │
│                       (src/hooks/github/)                         │
│                                                                   │
│  useGitHubProjectLinks()    ← GET/POST /api/github/project-links │
│  useGitHubSyncStatus(id)    ← GET /api/github/sync/:id (poll)   │
│  useGitHubApprovals()       ← GET /api/github/approvals          │
│  useApproveTransaction()    ← POST /api/github/approvals/:id     │
│  useGitHubUserLink()        ← GET/POST /api/github/user-link     │
│                                                                   │
│  Pattern: same as use-project-owner.ts (authenticatedFetch)       │
└───────────────────────────┬──────────────────────────────────────┘
                            │ fetches
                            ▼
┌──────────────────────────────────────────────────────────────────┐
│                       GitHub API Routes                           │
│                       (src/app/api/github/*)                      │
│                                                                   │
│  These routes access:                                             │
│  - SQLite database (bridge state)                                │
│  - GitHub API (via Octokit)                                      │
│  - Andamio Gateway (via existing gateway client)                 │
└──────────────────────────────────────────────────────────────────┘
```

---

## 3. New Dependencies

```json
{
  "dependencies": {
    "@octokit/graphql": "^8.x",
    "@octokit/webhooks": "^13.x",
    "@octokit/auth-app": "^7.x",
    "@octokit/rest": "^21.x",
    "better-sqlite3": "^11.x"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.x"
  }
}
```

**Rationale**:
- `@octokit/*` — Official GitHub SDK. `auth-app` for GitHub App JWT auth, `graphql` for Projects V2 API, `webhooks` for payload verification/typing, `rest` for issue CRUD.
- `better-sqlite3` — Lightweight embedded database for bridge state (project links, task mappings, user links, pending approvals). This data is ephemeral sync state, not core Andamio data. SQLite is chosen over Prisma to avoid adding a migration framework for what amounts to 4 small tables.

---

## 4. Environment Variables

Added to `src/env.js`:

```typescript
server: {
  // ... existing vars ...

  // GitHub App credentials (required when GITHUB_INTEGRATION feature is enabled)
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),

  // Server wallet mnemonic for auto-signing low-value TXs
  SERVER_WALLET_MNEMONIC: z.string().optional(),
}
```

All are optional — the app works without them (feature flag gating). When `FEATURES.integrations.github` is `true`, the GitHub API routes validate that the required vars are present at request time and return 503 if missing.

---

## 5. Feature Flag

Added to `src/config/features.ts`:

```typescript
integrations: {
  /** Enable GitHub Projects ↔ Andamio bidirectional sync */
  github: false,  // Off by default, enabled per deployment
},
```

All GitHub-related navigation items, API routes, and UI components check `isFeatureEnabled("integrations", "github")` before rendering/executing.

---

## 6. New Files — Complete Manifest

### 6.1 Library Layer (`src/lib/github/`)

| File | Purpose | Size Est. |
|---|---|---|
| `types.ts` | All TypeScript types for the bridge (DB entities, webhook payloads, GraphQL types, status engine types, API response types) | ~200 lines |
| `github-app.ts` | GitHub App authentication: JWT signing, installation token caching, Octokit instance factory | ~80 lines |
| `webhook-verification.ts` | HMAC SHA-256 signature verification for incoming webhooks | ~30 lines |
| `webhook-handler.ts` | Event router: dispatches `projects_v2_item`, `issues`, `pull_request` events to handlers | ~150 lines |
| `status-engine.ts` | Core business logic: maps GitHub status transitions to Andamio actions (draft task, publish, commit, submit, assess). Orchestrates gateway calls and TX building. | ~250 lines |
| `github-graphql.ts` | GraphQL client for GitHub Projects V2 API: read/write project items, custom fields, create issues | ~200 lines |
| `field-sync.ts` | Bidirectional custom field synchronization (Andamio status → GH fields, GH reward field → Andamio) | ~100 lines |
| `reverse-sync.ts` | Andamio → GitHub sync: when tasks change in the web app, propagate to GitHub | ~120 lines |
| `server-wallet.ts` | Managed Cardano wallet for auto-signing low-value TXs (task metadata, commitments). Uses MeshSDK with mnemonic. | ~80 lines |
| `db.ts` | SQLite database: schema creation, CRUD operations for 4 tables (project_links, task_mappings, user_links, pending_approvals) | ~300 lines |

### 6.2 Configuration (`src/config/`)

| File | Purpose |
|---|---|
| `github.ts` | GitHub status map, custom field definitions, TX signing policy, Andamio status labels, webhook config constants |

### 6.3 API Routes (`src/app/api/github/`)

| File | HTTP | Purpose |
|---|---|---|
| `webhook/route.ts` | POST | Receives GitHub webhooks, verifies signature, dispatches to handler |
| `install/route.ts` | GET | GitHub App installation callback — stores installation ID |
| `auth/callback/route.ts` | GET | OAuth callback for GitHub user → Andamio wallet linking |
| `sync/[projectId]/route.ts` | POST | Manual sync trigger — re-syncs all items for a project |
| `project-links/route.ts` | GET, POST | CRUD for GitHub ↔ Andamio project links |
| `project-links/[linkId]/route.ts` | GET, DELETE | Single project link operations |
| `approvals/route.ts` | GET | List pending approvals for the authenticated user |
| `approvals/[approvalId]/route.ts` | POST | Approve/reject a pending high-value TX |
| `user-link/route.ts` | GET, POST | GitHub user ↔ Andamio wallet linking |

### 6.4 React Hooks (`src/hooks/github/`)

| File | Exports | Pattern |
|---|---|---|
| `use-github-project-link.ts` | `useGitHubProjectLinks()`, `useCreateGitHubProjectLink()`, `useDeleteGitHubProjectLink()` | React Query with `authenticatedFetch` (follows `use-project-owner.ts` pattern) |
| `use-github-sync-status.ts` | `useGitHubSyncStatus(projectId)` | React Query with 10s polling interval |
| `use-github-approvals.ts` | `useGitHubApprovals()`, `useApproveTransaction()`, `useRejectApproval()` | React Query + mutation hooks |
| `use-github-user-link.ts` | `useGitHubUserLink()`, `useLinkGitHubUser()` | OAuth flow + wallet signature |
| `index.ts` | Re-exports all hooks | Standard barrel file |

### 6.5 UI Components (`src/components/github/`)

| File | Purpose | Key Dependencies |
|---|---|---|
| `github-project-link.tsx` | Setup wizard: link a GitHub Project to an Andamio project. Steps: select org → select project → confirm → create custom fields | shadcn Dialog, Button, Select, Input |
| `github-sync-status.tsx` | Real-time sync status badge showing connection state, last sync time, error count | shadcn Badge, Tooltip |
| `github-approval-queue.tsx` | Table of pending TX approvals with approve/reject actions. Shows task title, reward amount, contributor, expiration. | shadcn Table, Button, Badge |
| `github-user-link.tsx` | Link GitHub account to Andamio wallet via OAuth flow + wallet signature | shadcn Card, Button |
| `github-issue-badge.tsx` | Small badge showing GitHub issue # on task cards, linking to GitHub | shadcn Badge with external link icon |
| `index.ts` | Re-exports all components | Standard barrel |

### 6.6 Studio Pages (`src/app/(studio)/studio/project/[projectid]/github/`)

| File | Purpose |
|---|---|
| `page.tsx` | GitHub integration settings page: link/unlink project, view sync status, see task mapping table |
| `approvals/page.tsx` | Approval queue page: pending high-value TXs that need manual wallet signing |

### 6.7 Total: 24 new files

---

## 7. Modified Files

### 7.1 `package.json`
- Add 6 new dependencies (5 runtime + 1 devDep)

### 7.2 `src/env.js`
- Add 6 new optional server-side env vars for GitHub App and server wallet
- Add to `runtimeEnv` mapping

### 7.3 `src/config/features.ts`
- Add `integrations` category with `github: false`

### 7.4 `src/config/navigation.ts`
- Add "GitHub" nav item under Studio section (gated by feature flag)
- Import `GitHubIcon` from icons (or use an existing icon as `IntegrationIcon`)

### 7.5 `src/components/icons/index.ts`
- Add `GitHubIcon` export (wrapping `lucide-react`'s `Github` icon following existing pattern)

---

## 8. Architecture: How It Fits With Existing Patterns

### 8.1 Data Flow

The GitHub integration adds a parallel data path alongside the existing Gateway pattern:

```
Existing:  Browser → Gateway Client (lib/gateway.ts) → API Proxy → Andamio Gateway → Cardano
                                                         ↑
New:       GitHub → Webhook Route → webhook-handler.ts → status-engine.ts ─┐
                                                                            ├→ Gateway Client → Andamio Gateway
           Browser → React Query Hooks → GitHub API Routes → db.ts ────────┘
                                                            → github-graphql.ts → GitHub API
```

### 8.2 API Route Pattern

GitHub API routes follow the same pattern as existing routes (`src/app/api/gateway/`, `src/app/api/health/`):

```typescript
// src/app/api/github/webhook/route.ts
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  // 1. Verify webhook signature (HMAC SHA-256)
  // 2. Parse event type from headers
  // 3. Dispatch to webhook-handler.ts
  // 4. Return 200 immediately (async processing)
}
```

The webhook endpoint returns 200 immediately and processes asynchronously. GitHub expects a response within 10 seconds.

### 8.3 Hook Pattern

Hooks follow the existing React Query pattern from `src/hooks/api/project/`:

```typescript
// Query keys
export const githubKeys = {
  all: ["github"] as const,
  projectLinks: () => [...githubKeys.all, "project-links"] as const,
  approvals: () => [...githubKeys.all, "approvals"] as const,
  syncStatus: (projectId: string) => [...githubKeys.all, "sync-status", projectId] as const,
};

// Hook using authenticatedFetch (same as use-project-owner.ts)
export function useGitHubProjectLinks() {
  const { isAuthenticated, authenticatedFetch } = useAndamioAuth();
  return useQuery({
    queryKey: githubKeys.projectLinks(),
    queryFn: async () => { /* fetch from /api/github/project-links */ },
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
}
```

**Key difference**: These hooks call `/api/github/*` routes (our own API) rather than the gateway proxy, because they access the local SQLite database and GitHub API, not the Andamio Gateway.

### 8.4 Component Pattern

Components use shadcn/ui, semantic colors, and AndamioText — following existing patterns:

```typescript
// Uses AndamioPageHeader, AndamioButton, etc.
// Uses semantic colors only (primary, secondary, muted, destructive)
// Uses icons from ~/components/icons
// Uses "use client" directive for interactive components
```

### 8.5 Studio Page Pattern

The GitHub settings page integrates with the existing studio layout using `StudioHeaderContext`:

```typescript
// src/app/(studio)/studio/project/[projectid]/github/page.tsx
"use client";

import { useStudioHeader } from "~/contexts/studio-header-context";

export default function GitHubSettingsPage() {
  const { setHeader } = useStudioHeader();

  useEffect(() => {
    setHeader({
      title: "GitHub Integration",
      breadcrumbs: [
        { label: "Project Studio", href: "/studio/project" },
        { label: projectName, href: `/studio/project/${projectId}` },
        { label: "GitHub" },
      ],
    });
  }, []);

  // ... page content
}
```

---

## 9. Database Schema

SQLite database stored at `data/github-bridge.db` (gitignored). Schema:

```sql
CREATE TABLE IF NOT EXISTS project_links (
  id TEXT PRIMARY KEY,
  andamio_project_id TEXT NOT NULL,
  contributor_state_id TEXT NOT NULL,
  gh_installation_id INTEGER NOT NULL,
  gh_org_login TEXT NOT NULL,
  gh_repo_name TEXT NOT NULL,
  gh_project_number INTEGER NOT NULL,
  gh_project_node_id TEXT NOT NULL,
  gh_field_ids TEXT NOT NULL DEFAULT '{}',     -- JSON blob
  server_wallet_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(andamio_project_id),
  UNIQUE(gh_project_node_id)
);

CREATE TABLE IF NOT EXISTS task_mappings (
  id TEXT PRIMARY KEY,
  project_link_id TEXT NOT NULL REFERENCES project_links(id) ON DELETE CASCADE,
  gh_issue_node_id TEXT NOT NULL,
  gh_issue_number INTEGER NOT NULL,
  gh_project_item_id TEXT NOT NULL,
  andamio_task_hash TEXT,
  andamio_task_index INTEGER,
  task_status TEXT NOT NULL DEFAULT 'draft',
  reward_lovelace INTEGER,
  last_synced_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_gh_event_id TEXT,
  UNIQUE(gh_issue_node_id, project_link_id)
);

CREATE TABLE IF NOT EXISTS user_links (
  id TEXT PRIMARY KEY,
  gh_user_id INTEGER NOT NULL UNIQUE,
  gh_login TEXT NOT NULL,
  andamio_alias TEXT NOT NULL,
  andamio_wallet_address TEXT,
  linked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pending_approvals (
  id TEXT PRIMARY KEY,
  project_link_id TEXT NOT NULL REFERENCES project_links(id) ON DELETE CASCADE,
  task_mapping_id TEXT NOT NULL REFERENCES task_mappings(id) ON DELETE CASCADE,
  tx_type TEXT NOT NULL,
  tx_params TEXT NOT NULL DEFAULT '{}',        -- JSON blob
  status TEXT NOT NULL DEFAULT 'pending',
  gh_issue_number INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_task_mappings_project ON task_mappings(project_link_id);
CREATE INDEX IF NOT EXISTS idx_task_mappings_hash ON task_mappings(andamio_task_hash);
CREATE INDEX IF NOT EXISTS idx_pending_approvals_status ON pending_approvals(status);
CREATE INDEX IF NOT EXISTS idx_pending_approvals_project ON pending_approvals(project_link_id);
```

**Why SQLite?**
- Bridge state is ephemeral — can be rebuilt from GitHub + Andamio sources
- No need for a migration framework (4 tables, created on first access)
- No external database dependency (works locally, in Docker, in CI)
- Read-heavy workload (webhook writes are infrequent, UI reads are frequent)
- `better-sqlite3` is synchronous, fast, and well-typed

---

## 10. Status Engine — Detailed Flow

The status engine (`src/lib/github/status-engine.ts`) is the heart of the integration. Here's exactly how each transition works:

### 10.1 Todo → Create Draft Task

```
1. Webhook: projects_v2_item.created (or .edited to "Todo")
2. Query GH GraphQL for issue details + "Andamio Reward" field value
3. If reward > 0:
   a. Call Andamio Gateway: POST /api/v2/project/manager/task/create
      Body: { contributor_state_id, title, content, lovelace_amount, expiration_time }
   b. Store task_mapping in SQLite: status='draft', andamio_task_index=response.index
   c. Update GH fields: Andamio Status = "Draft"
4. If no reward, skip (task incomplete)
```

### 10.2 Ready → Publish On-Chain

```
1. Webhook: projects_v2_item.edited with status → "Ready"
2. Look up task_mapping in SQLite
3. If status != 'draft', skip (already published or invalid state)
4. Build TX via Andamio Gateway: POST /api/v2/tx/project-manager/tasks-manage
   Body: { contributor_state_id, tasks: [{ index, action: 'publish' }] }
5. Server wallet signs the unsigned CBOR
6. Submit signed TX via Gateway: POST /api/v2/tx/submit
7. Update task_mapping: status='publishing'
8. Poll TX status (or use SSE) until confirmed
9. On confirmation:
   a. Update task_mapping: status='on_chain', andamio_task_hash=<hash>
   b. Update GH fields: Andamio Status = "On-Chain", Task Hash = <hash>, TX Hash = <tx>
```

### 10.3 In Progress → Contributor Commit

```
1. Webhook: issues.assigned OR projects_v2_item.edited to "In Progress"
2. Look up task_mapping in SQLite
3. Look up user_link for the assignee's GitHub ID
4. If no user_link, post GH comment: "Assignee must link their Andamio wallet"
5. Build TX via Gateway: POST /api/v2/tx/project-contributor/task-commit
   Body: { contributor_state_id, task_hash, alias: user_link.andamio_alias }
6. Server wallet signs and submits
7. Update task_mapping: status='committed'
8. Update GH fields: Andamio Status = "Committed", TX Hash = <tx>
```

### 10.4 In Review → Submit Evidence

```
1. Webhook: pull_request.opened (linked to issue) OR projects_v2_item.edited to "In Review"
2. Look up task_mapping from linked issue
3. Build TX via Gateway: POST /api/v2/tx/project-contributor/task-action
   Body: { contributor_state_id, task_hash, action: 'submit', evidence: pr_url }
4. Server wallet signs and submits
5. Update task_mapping: status='submitted'
6. Update GH fields: Andamio Status = "Submitted", TX Hash = <tx>
```

### 10.5 Done/Rejected → Assessment (HIGH-VALUE)

```
1. Webhook: projects_v2_item.edited to "Done" or "Rejected"
2. Look up task_mapping in SQLite
3. Create pending_approval in SQLite:
   { tx_type: 'PROJECT_MANAGER_TASKS_ASSESS', tx_params: { task_hash, outcome }, status: 'pending' }
4. Post GH comment: "Assessment pending manager approval. Approve in Andamio: <link>"
5. Manager opens Andamio web app → approval queue
6. Manager reviews, clicks "Approve"
7. Manager's wallet builds, signs, and submits PROJECT_MANAGER_TASKS_ASSESS TX
8. On confirmation:
   a. Update task_mapping: status='accepted' or 'refused'
   b. Update pending_approval: status='approved'
   c. Update GH fields: Andamio Status = "Accepted"/"Refused", TX Hash = <tx>
   d. Post GH comment: "Accepted on-chain. TX: <explorer_link>"
```

### 10.6 Reverse Sync (Andamio → GitHub)

When changes happen in the Andamio web app (e.g., task created in studio):

```
1. After Andamio API mutation succeeds in the web app
2. App calls POST /api/github/sync/[projectId] with event type
3. Sync endpoint looks up project_link
4. Based on event type:
   - task_created: Create GH issue via REST API, add to project, set fields
   - task_published: Update GH fields (status, task hash, TX hash)
   - assessment_complete: Update GH fields, post comment
   - status_changed: Update GH Andamio Status field
5. Use GraphQL mutations to update custom fields on project items
```

---

## 11. Server Wallet Design

The server wallet handles automatic signing for low-value operations:

```typescript
// Uses @meshsdk/core for wallet management
// Loaded from SERVER_WALLET_MNEMONIC env var
// Only signs TX types in TX_SIGNING_POLICY.serverSigned

class ServerWallet {
  // Initialize from mnemonic using MeshWallet
  static async create(mnemonic: string): Promise<ServerWallet>;

  // Sign a CBOR-encoded unsigned transaction
  async signTx(unsignedCbor: string): Promise<string>;

  // Get the wallet's payment address
  getAddress(): string;

  // Check balance (for monitoring)
  async getBalance(): Promise<bigint>;
}
```

**Security boundaries**:
- The server wallet is funded with minimal ADA (enough for TX fees + min-UTxO)
- It NEVER holds treasury funds
- It ONLY signs TX types in the `serverSigned` list
- The mnemonic is stored as an env var (not in the database)
- High-value operations (assessment = treasury payout) ALWAYS require the manager's own wallet

---

## 12. GitHub App Configuration

### Permissions Required

| Permission | Access | Reason |
|---|---|---|
| Organization projects | Read & Write | CRUD project items, read/write custom fields |
| Issues | Read & Write | Create issues, update labels, read assignees |
| Pull requests | Read | Detect linked PRs as evidence |
| Members | Read | Map GitHub users to Andamio aliases |

### Webhook Events

- `projects_v2_item` — Item created, edited, deleted, archived
- `issues` — Assigned, unassigned
- `pull_request` — Opened, closed (merged)

### OAuth Scopes (for user linking)

- `read:user` — Read GitHub user profile (for linking flow)

---

## 13. UI Wireframes (Text)

### 13.1 GitHub Settings Page (`/studio/project/{id}/github`)

```
┌─────────────────────────────────────────────────────────┐
│ Breadcrumb: Project Studio > My Project > GitHub        │
│ Title: GitHub Integration                               │
├─────────────────────────────────────────────────────────┤
│                                                         │
│ [Not Connected]                                         │
│                                                         │
│ ┌─────────────────────────────────────────────────┐    │
│ │ Connect GitHub Project                           │    │
│ │                                                  │    │
│ │ Organization: [____________ ▼]                   │    │
│ │ Repository:   [____________ ▼]                   │    │
│ │ Project:      [____________ ▼]                   │    │
│ │                                                  │    │
│ │ [Cancel]                    [Connect Project]    │    │
│ └─────────────────────────────────────────────────┘    │
│                                                         │
│ --- OR if already connected ---                         │
│                                                         │
│ Connected to: myorg/myrepo — Project #3                │
│ Status: ● Active | Last sync: 2 min ago                │
│ Tasks synced: 12 | Pending approvals: 2                │
│                                                         │
│ [Sync Now]  [View Approvals]  [Disconnect]             │
│                                                         │
│ ┌─ Task Mapping Table ────────────────────────────┐    │
│ │ #  | GitHub Issue      | Andamio Status | Hash  │    │
│ │ 42 | Fix login bug     | On-Chain       | abc.. │    │
│ │ 43 | Add dark mode     | Draft          | -     │    │
│ │ 45 | Update API docs   | Committed      | def.. │    │
│ └─────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────┘
```

### 13.2 Approval Queue Page (`/studio/project/{id}/github/approvals`)

```
┌─────────────────────────────────────────────────────────┐
│ Breadcrumb: Project Studio > My Project > GitHub >      │
│             Approvals                                    │
│ Title: Pending Approvals                                │
├─────────────────────────────────────────────────────────┤
│                                                         │
│ These assessments require your wallet signature.        │
│ Treasury rewards will be distributed on approval.       │
│                                                         │
│ ┌─────────────────────────────────────────────────┐    │
│ │ Issue #42: Fix login bug                         │    │
│ │ Contributor: @alice (alias: alice123)            │    │
│ │ Reward: 50 ADA                                   │    │
│ │ Outcome: Accept                                  │    │
│ │ Expires: in 22 hours                             │    │
│ │                                                  │    │
│ │ [View on GitHub ↗]    [Reject]  [Approve & Sign] │    │
│ └─────────────────────────────────────────────────┘    │
│                                                         │
│ ┌─────────────────────────────────────────────────┐    │
│ │ Issue #45: Update API docs                       │    │
│ │ Contributor: @bob (alias: bob456)               │    │
│ │ Reward: 25 ADA                                   │    │
│ │ Outcome: Accept                                  │    │
│ │ Expires: in 23 hours                             │    │
│ │                                                  │    │
│ │ [View on GitHub ↗]    [Reject]  [Approve & Sign] │    │
│ └─────────────────────────────────────────────────┘    │
│                                                         │
└─────────────────────────────────────────────────────────┘
```

---

## 14. Navigation Changes

The studio sidebar gets a new item under each project's settings, accessible via the project dashboard. We add a nav link in the studio project sidebar:

```typescript
// In src/config/navigation.ts — no change needed for global sidebar.
// The GitHub link appears as a tab/link within the studio project pages,
// similar to how "Draft Tasks", "Commitments", "Treasury" already work.
```

The existing studio project layout at `src/app/(studio)/studio/project/[projectid]/` already has sub-pages (draft-tasks, commitments, manage-treasury, manage-contributors). The GitHub page is added as a sibling route `/github`.

The project dashboard page will need a small addition: a card or link to the GitHub settings page, gated by the feature flag.

---

## 15. Error Handling Strategy

### Webhook Errors
- Return 200 to GitHub immediately (to avoid retries for logic errors)
- Log errors to console with structured context
- Store failed events in a `sync_errors` table for debugging
- Show errors in the sync status UI

### Transaction Errors
- If TX building fails: update task_mapping status, post GH comment with error
- If TX signing fails: retry once, then create a failed state
- If TX confirmation times out: keep polling (gateway handles this)

### GitHub API Errors
- Rate limit (403): exponential backoff with retry
- Network errors: retry up to 3 times
- Auth errors (401): re-fetch installation token and retry

### Database Errors
- SQLite is local — errors are fatal for that request
- Schema is auto-created on first access (no migration step)

---

## 16. Security Considerations

1. **Webhook verification**: Every webhook request verified via HMAC SHA-256 using `GITHUB_WEBHOOK_SECRET`
2. **Server wallet isolation**: Separate wallet, minimally funded, only signs `serverSigned` TX types
3. **TX signing policy**: Assessment TXs (treasury payout) ALWAYS require manager's browser wallet
4. **Rate limiting**: GitHub App rate limit is 5000 req/hr; we batch where possible
5. **Idempotency**: Webhook `X-GitHub-Delivery` header stored in `last_gh_event_id` for dedup
6. **User linking**: OAuth proves GitHub identity + wallet signature proves Cardano identity
7. **Feature gating**: Entire integration disabled by default via feature flag
8. **No secrets in DB**: Server wallet mnemonic is in env vars only, never persisted to SQLite

---

## 17. Implementation Phases

### Phase 1: Foundation (can build and typecheck, no runtime)
1. Install dependencies
2. Create `src/lib/github/types.ts`
3. Create `src/config/github.ts`
4. Update `src/env.js` with GitHub env vars
5. Add feature flag to `src/config/features.ts`
6. Create `src/lib/github/db.ts` (SQLite schema + CRUD)
7. Create `src/lib/github/github-app.ts` (auth)
8. Create `src/lib/github/webhook-verification.ts`

### Phase 2: Inbound Webhook Processing
9. Create `src/lib/github/status-engine.ts`
10. Create `src/lib/github/webhook-handler.ts`
11. Create `src/app/api/github/webhook/route.ts`

### Phase 3: GraphQL Sync Layer
12. Create `src/lib/github/github-graphql.ts`
13. Create `src/lib/github/field-sync.ts`
14. Create `src/lib/github/reverse-sync.ts`

### Phase 4: Server Wallet & Remaining API Routes
15. Create `src/lib/github/server-wallet.ts`
16. Create `src/app/api/github/install/route.ts`
17. Create `src/app/api/github/auth/callback/route.ts`
18. Create `src/app/api/github/sync/[projectId]/route.ts`
19. Create `src/app/api/github/project-links/route.ts`
20. Create `src/app/api/github/project-links/[linkId]/route.ts`
21. Create `src/app/api/github/approvals/route.ts`
22. Create `src/app/api/github/approvals/[approvalId]/route.ts`
23. Create `src/app/api/github/user-link/route.ts`

### Phase 5: Web App Integration
24. Create React hooks (`src/hooks/github/`)
25. Create UI components (`src/components/github/`)
26. Create studio pages
27. Add `GitHubIcon` to icons
28. Update navigation/project dashboard

### Phase 6: Verification
29. Run typecheck (`npm run typecheck`)
30. Run lint (`npm run lint`)
31. Manual testing with test GitHub org

---

## 18. Open Questions / Decisions Needed

1. **SQLite file location**: `data/github-bridge.db` at project root, or `~/.andamio/github-bridge.db` in user home?

2. **Reverse sync trigger**: Should the web app call the sync endpoint after every mutation, or should we use a polling approach from the bridge service?

3. **GitHub App deployment**: Is this a single shared GitHub App (hosted by Andamio) or does each deployment register its own app? This affects the App ID/private key story.

4. **Issue creation on reverse sync**: When a task is created in the Andamio web app, should we create a GitHub issue? Or only sync tasks that originated from GitHub?

5. **PR detection**: Should we parse `Fixes #42` / `Closes #42` from PR body to auto-link, or require explicit GitHub Project item linking?

6. **Server wallet funding**: Who funds the server wallet? Manual process, or should there be a UI for it?

7. **Multi-repo support**: Can a single Andamio project link to multiple GitHub Projects across different repos? The current schema assumes 1:1.

---

## 19. File Tree Summary

```
src/
├── app/api/github/
│   ├── webhook/route.ts
│   ├── install/route.ts
│   ├── auth/callback/route.ts
│   ├── sync/[projectId]/route.ts
│   ├── project-links/
│   │   ├── route.ts
│   │   └── [linkId]/route.ts
│   ├── approvals/
│   │   ├── route.ts
│   │   └── [approvalId]/route.ts
│   └── user-link/route.ts
├── app/(studio)/studio/project/[projectid]/github/
│   ├── page.tsx
│   └── approvals/page.tsx
├── lib/github/
│   ├── types.ts
│   ├── github-app.ts
│   ├── webhook-verification.ts
│   ├── webhook-handler.ts
│   ├── status-engine.ts
│   ├── github-graphql.ts
│   ├── field-sync.ts
│   ├── reverse-sync.ts
│   ├── server-wallet.ts
│   └── db.ts
├── config/
│   └── github.ts                    (new)
├── hooks/github/
│   ├── use-github-project-link.ts
│   ├── use-github-sync-status.ts
│   ├── use-github-approvals.ts
│   ├── use-github-user-link.ts
│   └── index.ts
├── components/github/
│   ├── github-project-link.tsx
│   ├── github-sync-status.tsx
│   ├── github-approval-queue.tsx
│   ├── github-user-link.tsx
│   ├── github-issue-badge.tsx
│   └── index.ts
└── (modified files)
    ├── env.js                       (add GitHub env vars)
    ├── config/features.ts           (add integrations.github flag)
    └── components/icons/index.ts    (add GitHubIcon)

data/
└── github-bridge.db                 (gitignored, created at runtime)
```

Total: **30 new files**, **4 modified files**
