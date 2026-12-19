import { useEffect, useMemo, useReducer, useRef } from "react";
import { useAuth } from "./auth-context.js";
import {
  BOOKING_ACTIONS,
  BookingContext,
  bookingReducer,
  createInitialBookingState,
} from "./booking-store.js";

export function BookingProvider({ children }) {
  const { user } = useAuth();
  const [state, dispatch] = useReducer(
    bookingReducer,
    undefined,
    createInitialBookingState,
  );
  const previousUserIdRef = useRef(user?.id ?? null);

  // Cô lập hoàn toàn phiên đặt vé khi đổi tài khoản hoặc đăng xuất để không lẫn guest/customer state.
  useEffect(() => {
    const currentUserId = user?.id ?? null;
    if (previousUserIdRef.current !== currentUserId) {
      previousUserIdRef.current = currentUserId;
      dispatch({ type: BOOKING_ACTIONS.RESET_SESSION });
    }
  }, [user?.id]);

  const value = useMemo(() => ({ state, dispatch }), [state]);

  return (
    <BookingContext.Provider value={value}>{children}</BookingContext.Provider>
  );
}
