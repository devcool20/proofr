import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "@fontsource/geist/400.css";
import "@fontsource/geist/500.css";
import "@fontsource/geist/600.css";
import { AppProvider } from "./context";
import { App } from "./App";
import { Button, Empty, Logo } from "./ui";
import "./styles.css";

const client = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 },
  },
});
const router = createBrowserRouter([
  {
    path: "*",
    errorElement: (
      <main className="onboarding-main">
        <Logo />
        <Empty
          title="This view could not be opened"
          action={
            <Button variant="primary" onClick={() => window.location.reload()}>
              Try again
            </Button>
          }
        >
          Your saved background and drafts are still available. Reload to open
          the workspace again.
        </Empty>
      </main>
    ),
    element: (
      <AppProvider>
        <App />
      </AppProvider>
    ),
  },
]);
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
