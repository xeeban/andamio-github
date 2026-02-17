"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertIcon, RefreshIcon, DashboardIcon } from "~/components/icons";
import { AndamioText } from "~/components/andamio/andamio-text";
import { AndamioHeading } from "~/components/andamio/andamio-heading";
import { AndamioButton } from "~/components/andamio/andamio-button";

/**
 * Dashboard route error boundary
 *
 * Catches unhandled errors within the /dashboard route.
 * Renders inside the app layout (sidebar preserved).
 */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Dashboard route error:", error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-md space-y-6 text-center">
        <div className="flex justify-center">
          <div className="bg-destructive/10 flex h-16 w-16 items-center justify-center rounded-full">
            <AlertIcon className="text-destructive h-8 w-8" />
          </div>
        </div>

        <div className="space-y-2">
          <AndamioHeading level={1} size="xl">
            Something went wrong
          </AndamioHeading>
          <AndamioText variant="muted">
            {error.message ||
              "An unexpected error occurred while loading your dashboard."}
          </AndamioText>
        </div>

        {error.digest && (
          <AndamioText variant="small" className="text-muted-foreground">
            Error ID: {error.digest}
          </AndamioText>
        )}

        <div className="flex justify-center gap-3">
          <AndamioButton onClick={reset} variant="outline">
            <RefreshIcon className="mr-2 h-4 w-4" />
            Try again
          </AndamioButton>
          <Link href="/">
            <AndamioButton>
              <DashboardIcon className="mr-2 h-4 w-4" />
              Home
            </AndamioButton>
          </Link>
        </div>
      </div>
    </div>
  );
}
