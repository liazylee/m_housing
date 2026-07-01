"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// Client-side TanStack Query provider. Kept minimal: per-module queries own
// their own cache entries so tabs can load and refetch independently.
export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 }
        }
      })
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
