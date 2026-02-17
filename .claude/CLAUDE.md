# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Cardano dApp template: Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS v4, Mesh SDK, shadcn/ui. Created with create-t3-app; tRPC v11 scaffolding is present but **unused** — all API calls go through the Gateway client.

**Gateway**: `https://dev.api.andamio.io` | **Docs**: `https://dev.api.andamio.io/api/v1/docs/index.html`

**Path alias**: `~/*` maps to `./src/*`

## Development

```bash
npm run dev              # Start dev server (Turbopack)
npm run build            # Production build
npm run check            # Lint + typecheck combined
npm run typecheck        # TypeScript only (tsc --noEmit)
npm run lint             # ESLint only
npm run lint:fix         # ESLint autofix
npm run format:check     # Prettier check
npm run format:write     # Prettier fix
npm run generate:types   # Regenerate API types from gateway OpenAPI spec
npm run compile          # generate:types + build (full pipeline)
```

### E2E Testing (Playwright)

Config: `e2e/playwright.config.ts`. Dev server auto-starts.

```bash
npm run test:e2e              # All tests (mock wallet, chromium)
npm run test:e2e:ui           # Interactive UI mode
npm run test:e2e:chromium     # Desktop Chrome only
npm run test:e2e:mobile       # Mobile viewport (Pixel 5)
npm run test:e2e:a11y         # Accessibility tests (axe-core)
npm run test:e2e:report       # Open HTML report
```

Projects: `chromium` (default mock wallet), `mobile`, `accessibility`, `real-wallet` (actual on-chain, run with `--project=real-wallet`).

Fixtures in `e2e/fixtures/`: `authenticatedPage` (JWT injected), `connectedPage` (wallet only), multi-role fixtures for student/teacher/owner/manager.

### Environment

Validated by `src/env.js` using `@t3-oss/env-nextjs` + Zod. Empty strings fail validation. Skip with `SKIP_ENV_VALIDATION=1` for Docker builds.

Required:
```bash
NEXT_PUBLIC_ANDAMIO_GATEWAY_URL="https://dev.api.andamio.io"
ANDAMIO_API_KEY="your-api-key"
NEXT_PUBLIC_CARDANO_NETWORK="preprod"
NEXT_PUBLIC_ACCESS_TOKEN_POLICY_ID="56-char-hex-policy-id"
```

Version tracked in `VERSION` file (read by `next.config.js` at build time).

## Critical Rules

### Types
- **Always** import from `~/types/generated` — never define API types locally
- Regenerate: `npm run generate:types` (fetches OpenAPI spec, runs `swagger-typescript-api`)
- Output: `src/types/generated/gateway.ts` (raw) + `index.ts` (re-exports and aliases)

### Variable Naming
- **Never** use `module` as a variable name → use `courseModule`
- Be explicit: `courseData`, `lessonData`, `assignmentData`

### Icons
- **Always** import from `~/components/icons` with semantic names
- **Never** import directly from `lucide-react`
- Examples: `CredentialIcon`, `SLTIcon`, `CourseIcon`, `SuccessIcon`

### Styling
- **Only** use shadcn/ui components from `~/components/ui/`
- **Only** use semantic colors: `primary`, `secondary`, `muted`, `destructive`
- **Never** use hardcoded colors like `text-green-600` or `bg-blue-500`
- Use `AndamioText` for paragraphs, not raw `<p>` tags
- Headings (h1-h6) have base defaults in `@layer base` — override freely with Tailwind utilities
- For content-heavy sections (paragraphs, lists, blockquotes), wrap in `className="prose-content"`

### CSS Architecture (Tailwind v4 Cascade Layers)
- Layer order: `@layer base` < `@layer components` < `@layer utilities` < unlayered
- **Base**: heading defaults (h1-h6), body/html reset — NO `!important`, freely overridable
- **Components**: `.prose-content`, card augmentation, table augmentation
- **Utilities**: `.focus-ring`, `.hover-lift`, etc.
- **Unlayered**: brand overrides (tabs, checkbox) — highest priority without needing `!important`
- `.prose-content` scopes paragraph spacing, list markers, blockquote, code styles to descendants only
- No global form/input/button styles — shadcn components own their own styling
- shadcn Card uses `py-6` on card + `px-6` on children — don't add `p-6` to card (double horizontal padding)

### Wallet UI
- **Never** import `@meshsdk/react/styles.css` — it bundles a full TW3 preflight that destroys our design system at any layer priority
- **Never** import `CardanoWallet` from `@meshsdk/react` — use `ConnectWalletButton` from `~/components/auth/connect-wallet-button`
- `ConnectWalletButton` uses Mesh hooks (`useWallet`, `useWalletList`) with our shadcn Dialog/Button/DropdownMenu/Tooltip
- No `isDark`/`mounted`/`useTheme`/`WEB3_SERVICES_CONFIG` boilerplate needed — component handles its own theming via semantic colors

### Text Components
```typescript
import { AndamioText } from "~/components/andamio";
<AndamioText variant="muted">Helper text</AndamioText>
<AndamioText variant="small">Small text</AndamioText>
```

## Architecture

### Data Flow: Gateway Proxy → Client → React Query Hooks

This is the central data architecture. All API calls flow through three layers:

1. **Gateway Proxy** (`src/app/api/gateway/[...path]/route.ts`) — Next.js API route that forwards requests to the Andamio Gateway. Injects `X-API-Key` server-side. 30s in-memory cache for GETs (skips `tx/status/`). Invalidates related cache on POST mutations.

2. **Gateway Client** (`src/lib/gateway.ts`) — Four typed fetch wrappers that call the proxy:
   - `gateway<T>(path)` — public GET
   - `gatewayAuth<T>(path, jwt)` — authenticated GET
   - `gatewayPost<T>(path, body)` — public POST
   - `gatewayAuthPost<T>(path, jwt, body)` — authenticated POST
   - All throw `GatewayError` with status code; utilities: `isNotFound()`, `isUnauthorized()`, `isForbidden()`

3. **React Query Hooks** (`src/hooks/api/`) — Wrap gateway calls with caching, deduplication, transforms:
   ```typescript
   import { useCourse, type Course } from "~/hooks/api/course/use-course";
   const { data: course, isLoading } = useCourse(courseId);
   ```

**Colocated Types Pattern**: Hooks define app-level types (camelCase) and transform functions from API types (snake_case). Components import types from hooks, not from `~/types/generated` directly. The generated types are for the gateway layer only.

**tRPC**: Scaffolding exists at `src/server/api/` but is not used for business logic. All real data flows through the Gateway pattern above.

### Route Groups

Two route groups with different layouts, same auth system:

```
/                              → Landing page (no layout)
/migrate                       → V1→V2 token migration (no layout, no auth)

/(app)/                        → General-purpose sidebar layout
  dashboard                    → User dashboard
  course/                      → Course browsing/learning
  course/[coursenft]/          → Course detail → modules → lessons
  credentials                  → User credentials
  project/                     → Project browsing
  project/[projectid]/         → Project detail → tasks, contributors
  editor                       → Rich text editor

/(studio)/studio/              → Content creation layout (sidebar + contextual header)
  course/                      → Manage courses
  course/[coursenft]/          → Edit course modules, teacher view
  project/[projectid]/         → Manage project: tasks, treasury, contributors
  project/[projectid]/draft-tasks/  → Task creation and editing
```

**(app)** layout: AuthStatusBar + AppSidebar + scrollable content area.
**(studio)** layout: Same shell + `StudioHeaderContext` — child pages set breadcrumbs, title, status badge, and action buttons via context.

### Config System (`src/config/`)

Centralized configuration — check here before hardcoding values:
- `branding.ts` — App name, logo, links, page titles
- `features.ts` — Feature flags (`isFeatureEnabled()`, `getEnabledFeatures()`)
- `navigation.ts` — Sidebar navigation structure
- `routes.ts` — Route definitions, auth requirements, metadata
- `transaction-schemas.ts` — Zod schemas for TX parameter validation
- `transaction-ui.ts` — UI strings for all 23 transaction types
- `ui-constants.ts` — Timeouts, polling intervals, pagination, animations, z-index

### Transaction Hooks (`src/hooks/tx/`)

- `useTransaction()` — Build, sign, submit transactions. Validates params via `transaction-schemas.ts`.
- `useTxStream()` — Watch TX status via SSE or polling (global Zustand store).
- `useSponsoredTransaction()` — Gasless transactions via UTXOS SDK sponsorship.
- `useTxWatcher()` — Legacy polling-only status watcher (deprecated, use `useTxStream`).

## Authentication

**Flow**: Wallet connect → POST `/api/v2/auth/login/session` → sign nonce → POST `/api/v2/auth/login/validate` → JWT

Auth service: `src/lib/andamio-auth.ts`. Auth context: `src/contexts/andamio-auth-context.tsx`.

Storage keys: `andamio_jwt` (JWT), `andamio-user` (user data) in localStorage.

Wallet addresses: Convert hex to bech32 using `core.Address.fromString().toBech32()`

### Security Features

**Wallet Switch Detection**: The auth context monitors the connected wallet address during active sessions. If a user switches to a different wallet while authenticated, they are automatically logged out to prevent session hijacking or data leakage. This check runs every 2 seconds via polling (in addition to reactive checks on wallet state changes) to catch switches that don't trigger React re-renders. See `contexts/andamio-auth-context.tsx:507` for implementation.

## Key Files

| Category | Files |
|----------|-------|
| Auth | `contexts/andamio-auth-context.tsx`, `lib/andamio-auth.ts`, `hooks/auth/use-andamio-auth.ts` |
| Wallet | `components/auth/connect-wallet-button.tsx` |
| API Proxy | `app/api/gateway/[...path]/route.ts` |
| API Client | `lib/gateway.ts` |
| API Hooks | `hooks/api/course/`, `hooks/api/project/` |
| Types | `types/generated/gateway.ts` (auto-gen), `types/generated/index.ts` (re-exports) |
| TX | `hooks/tx/use-transaction.ts`, `hooks/tx/use-tx-stream.ts` |
| Config | `config/features.ts`, `config/transaction-schemas.ts`, `config/transaction-ui.ts` |
| Layout | `components/layout/app-layout.tsx`, `components/layout/studio-layout.tsx`, `app-sidebar.tsx` |
| Env | `env.js` (Zod validation) |

All paths relative to `src/`.

## Notion Integration (Soft Launch)

If the user doesn't have Notion MCP installed, fail gracefully on this step. Just ignore Notion for that user, and we'll get them up speed in the coming days.

Claude Code now has access to the Andamio Notion workspace via MCP. This enables:
- Reading/writing to the Dev Sprint Board and Epics
- Syncing technical context with Product and Ecosystem circles
- Automatic backfill of completed work to sprint tracking

**Key Notion locations:**
- [Dev Sprint Board](https://www.notion.so/andamio/06d10f28dd394f2bbcd5a4a5be19c07d) — task tracking
- [Projects](https://www.notion.so/andamio/65e009324ad34d13ad345a483d9edcb5) — parent page with Epics, Sprints, OKRs
- [Epics](https://www.notion.so/andamio/420faf60372f4b989e36cfa6d330ce5a) — project portfolio

**To soft-start:**
1. After completing a significant feature or fix, consider adding a task to the Sprint Board
2. Link tasks to relevant Epics and Circles (Product, Ecosystem, etc.)
3. Use OKR field to connect work to quarterly objectives

**Coming soon (post-launch):** Technical reference page in Notion mirroring this CLAUDE.md for non-dev team members.

## Cross-Repo: Onboarding Guide Pipeline

This repo's `/ux-readiness` skill coordinates with the docs repo's `/guide-pipeline` skill to ensure documentation only proceeds when app flows are ready.

**Shared tracker:** `~/projects/01-projects/andamio-docs/.claude/skills/guide-pipeline/guide-tracker.json`

**Workflow:**
1. `/ux-readiness assess <guide-id>` — evaluate app routes, create issues for problems
2. Issues tagged `documentation,ux-readiness` track blockers and friction
3. Docs repo's `/guide-pipeline write` gates on UX score — blocked guides can't be written
4. After fixing issues, `/ux-readiness sync` recalculates scores

See [Notion: Onboarding Documentation Pipeline](https://www.notion.so/30244d820e1d81468748ee7e6e0511e1) for team-facing overview.

## Skills Reference

For detailed documentation, invoke the relevant skill:

| Topic | Skill |
|-------|-------|
| Styling, colors, components | `/design-system` |
| API coverage, endpoints | `/audit-api-coverage` |
| Project status, roadmap | `/project-manager` |
| TypeScript types | `/typescript-types-expert` |
| Transaction flows | `/tx-loop-guide` |
| Guide UX readiness | `/ux-readiness` |

Full skill list: `.claude/skills/*/SKILL.md`
