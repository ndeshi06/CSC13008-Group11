import { useEffect, useState } from "react";
import { fetchMyBookings, fetchSeatMap } from "./api";
import { compareSeats, formatSeatCode } from "./seat-booking";
import { useAuth } from "../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

function isHoldFor(booking, showtimeId) {
  return (
    booking?.showtimeId?.toLowerCase() === showtimeId &&
    (booking.status === "held" || booking.status === "pending_payment")
  );
}

// Đơn đang giữ chỉ nằm trong bộ nhớ nên tải lại trang sẽ mất. Với khách đã đăng nhập, hỏi lại
// server một lần khi vào trang. Khách vãng lai không có cách nào lấy lại guest token
// (hợp đồng API cấm lưu token vào URL/storage), nên trình duyệt sẽ hỏi trước khi tải lại.
export function useHoldRecovery(showtimeId, { warnGuestOnLeave = true } = {}) {
  const { accessToken, user, status } = useAuth();
  const { state, dispatch } = useBooking();
  const [checkedKey, setCheckedKey] = useState(null);

  const activeHold =
    isHoldFor(state.activeHold?.booking, showtimeId) ? state.activeHold : null;
  const hasHold = Boolean(activeHold);
  const canRecover = Boolean(showtimeId && accessToken && user?.role === "customer");
  const recoveryKey = canRecover ? `${user.id}:${showtimeId}` : null;
  const shouldCheck = Boolean(recoveryKey && checkedKey !== recoveryKey);

  useEffect(() => {
    if (!shouldCheck) return undefined;
    const controller = new AbortController();
    const { signal } = controller;

    async function recover() {
      if (!hasHold) {
        const page = await fetchMyBookings(
          { page: 1, pageSize: 50, category: "active", accessToken },
          { signal },
        );
        const booking = page?.data?.find(
          (item) => isHoldFor(item, showtimeId) && Date.parse(item.expiresAt) > Date.now(),
        );
        if (booking) {
          const seatMap = await fetchSeatMap(showtimeId, { signal }).catch(() => null);
          if (signal.aborted) return;
          const heldIds = new Set(booking.seatIds);
          dispatch({
            type: BOOKING_ACTIONS.RESTORE_HOLD,
            booking,
            seatLabels: (seatMap?.seats ?? [])
              .filter((seat) => heldIds.has(seat.id))
              .sort(compareSeats)
              .map(formatSeatCode),
          });
        }
      }
    }

    recover()
      .catch(() => {
        // Không khôi phục được thì khách vẫn chọn ghế như bình thường.
      })
      .finally(() => {
        if (!signal.aborted) setCheckedKey(recoveryKey);
      });
    return () => controller.abort();
  }, [accessToken, dispatch, hasHold, recoveryKey, shouldCheck, showtimeId]);

  const warnBeforeUnload = Boolean(
    warnGuestOnLeave && activeHold?.guestToken,
  );
  useEffect(() => {
    if (!warnBeforeUnload) return undefined;
    function handleBeforeUnload(event) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [warnBeforeUnload]);

  return { isRecovering: !hasHold && (status === "checking" || shouldCheck) };
}
