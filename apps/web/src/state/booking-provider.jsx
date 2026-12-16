import { useMemo, useReducer } from "react";
import {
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

  const value = useMemo(() => ({ state, dispatch }), [state]);

  return (
    <BookingContext.Provider value={value}>{children}</BookingContext.Provider>
  );
}
