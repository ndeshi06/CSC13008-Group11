import { useEffect, useMemo, useReducer, useRef } from "react";
import { useAuth } from "./auth-context.js";
import {
  BOOKING_ACTIONS,
  BookingContext,
  bookingReducer,
  createInitialBookingState,
} from "./booking-store.js";

export function BookingProvider({ children }) {
  const [state, dispatch] = useReducer(
    bookingReducer,
    undefined,
    createInitialBookingState,
  );
  const { user, status } = useAuth();
  const identityRef = useRef(null);
  const identity = status === "authenticated" && user
    ? `${user.id}:${user.role}:${user.cinemaId ?? "all"}`
    : status === "anonymous" ? "anonymous" : null;

  useEffect(() => {
    if (identity === null) return;
    if (identityRef.current !== identity) {
      dispatch({ type: BOOKING_ACTIONS.RESET_SESSION });
    }
    identityRef.current = identity;
  }, [dispatch, identity]);

  const value = useMemo(() => ({ state, dispatch }), [state]);

  return (
    <BookingContext.Provider value={value}>{children}</BookingContext.Provider>
  );
}
