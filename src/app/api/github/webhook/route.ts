/**
 * GitHub Webhook Endpoint
 *
 * POST /api/github/webhook
 *
 * Receives webhook events from GitHub, verifies the HMAC signature,
 * and dispatches to the webhook handler for async processing.
 *
 * Returns 200 immediately (GitHub expects a response within 10 seconds).
 * Processing happens asynchronously after the response is sent.
 */

import { type NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "~/config/features";
import { verifyWebhookSignature } from "~/lib/github/webhook-verification";
import { handleWebhookEvent } from "~/lib/github/webhook-handler";
import type { WebhookEvent } from "~/lib/github/types";

export async function POST(request: NextRequest) {
  // Feature gate
  if (!isFeatureEnabled("integrations", "github")) {
    return NextResponse.json(
      { error: "GitHub integration is not enabled" },
      { status: 503 },
    );
  }

  try {
    // 1. Read headers
    const signature = request.headers.get("x-hub-signature-256") ?? "";
    const eventType = request.headers.get("x-github-event") ?? "";
    const deliveryId = request.headers.get("x-github-delivery") ?? "";

    if (!signature || !eventType || !deliveryId) {
      return NextResponse.json(
        { error: "Missing required webhook headers" },
        { status: 400 },
      );
    }

    // 2. Read raw body for signature verification
    const rawBody = await request.text();

    // 3. Verify HMAC signature
    const isValid = await verifyWebhookSignature(rawBody, signature);
    if (!isValid) {
      console.error(
        `[GitHub Webhook] Invalid signature for delivery ${deliveryId}`,
      );
      return NextResponse.json(
        { error: "Invalid webhook signature" },
        { status: 401 },
      );
    }

    // 4. Parse payload
    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400 },
      );
    }

    // 5. Extract installation ID
    const installationId =
      (payload as { installation?: { id?: number } })?.installation?.id ?? 0;

    // 6. Build event object
    const event: WebhookEvent = {
      deliveryId,
      eventType,
      payload,
      installationId,
    };

    // 7. Return 200 immediately, process async
    // Use waitUntil if available (Vercel Edge), otherwise fire-and-forget
    const processingPromise = handleWebhookEvent(event)
      .then((result) => {
        if (result) {
          console.log(
            `[GitHub Webhook] Processed ${eventType}: ${result.action} — ${result.success ? "success" : "failed"}`,
            result.error ? `Error: ${result.error}` : "",
          );
        }
      })
      .catch((error) => {
        console.error(
          `[GitHub Webhook] Error processing ${eventType} (delivery: ${deliveryId}):`,
          error,
        );
      });

    // Try to use waitUntil for proper async processing in serverless environments
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = (globalThis as any).__nextRequestContext;
    if (ctx?.waitUntil) {
      ctx.waitUntil(processingPromise);
    }

    return NextResponse.json({
      received: true,
      delivery_id: deliveryId,
      event_type: eventType,
    });
  } catch (error) {
    console.error("[GitHub Webhook] Unhandled error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
