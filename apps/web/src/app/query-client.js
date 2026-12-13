import { QueryClient } from "@tanstack/react-query";

function shouldRetryQuery(failureCount, error) {
  if (failureCount >= 2) return false;
  const status = error?.status ?? 0;
  // Chỉ thử lại khi lỗi mạng (status 0) hoặc lỗi máy chủ 5xx; không retry 4xx.
  return status === 0 || status >= 500;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: shouldRetryQuery,
      refetchOnWindowFocus: false,
    },
  },
});
