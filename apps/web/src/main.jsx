import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router/dom";
import { queryClient } from "./app/query-client";
import { router } from "./app/router";
import { AuthProvider } from "./state/auth-provider";
import { BookingProvider } from "./state/booking-provider";
import "./styles.css";
import "./netflix-theme.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BookingProvider>
          <RouterProvider router={router} />
        </BookingProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
