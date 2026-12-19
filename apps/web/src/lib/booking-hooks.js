import { useEffect, useState } from "react";
import { formatRemainingCountdown } from "./seat-booking";

export const BOOKING_STEPS = [
  ["seats", "1. Chọn ghế"],
  ["combos", "2. Bắp nước"],
  ["checkout", "3. Thông tin"],
  ["payment", "4. Thanh toán"],
];

export function useHoldCountdown(expiresAt, onExpired) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!expiresAt) return undefined;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1_000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const countdown = expiresAt ? formatRemainingCountdown(expiresAt, nowMs) : null;

  useEffect(() => {
    if (countdown?.expired && typeof onExpired === "function") {
      onExpired();
    }
  }, [countdown?.expired, onExpired]);

  return countdown;
}

export function useDocumentVisibility() {
  const [isVisible, setIsVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );

  useEffect(() => {
    function handleVisibilityChange() {
      setIsVisible(document.visibilityState !== "hidden");
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  return isVisible;
}
