import { createContext, useContext } from "react";
import {
  buildHoldIntentSignature,
  reconcileSelectionWithSeatMap,
  resolveSeatToggle,
} from "../lib/seat-booking.js";

export const BOOKING_ACTIONS = {
  SET_SHOWTIME: "booking/SET_SHOWTIME",
  TOGGLE_SEAT: "booking/TOGGLE_SEAT",
  CLEAR_SELECTION: "booking/CLEAR_SELECTION",
  SYNC_SEAT_MAP: "booking/SYNC_SEAT_MAP",
  HOLD_STARTED: "booking/HOLD_STARTED",
  HOLD_SUCCEEDED: "booking/HOLD_SUCCEEDED",
  HOLD_FAILED: "booking/HOLD_FAILED",
  EXPIRE_ACTIVE_HOLD: "booking/EXPIRE_ACTIVE_HOLD",
  RESET_HOLD_FOR_RESELECTION: "booking/RESET_HOLD_FOR_RESELECTION",
  DISMISS_NOTICE: "booking/DISMISS_NOTICE",
  RESET: "booking/RESET",
};

export function createInitialBookingState(showtimeId = null) {
  return {
    showtimeId,
    selectedSeatIds: [],
    selectionNotice: null,
    pendingIntent: null,
    isSubmittingHold: false,
    holdError: null,
    activeHold: null,
    holdExpiredNotice: false,
  };
}

export function bookingReducer(state, action) {
  switch (action.type) {
    case BOOKING_ACTIONS.RESET:
      return createInitialBookingState();

    case BOOKING_ACTIONS.SET_SHOWTIME: {
      const nextShowtimeId = action.showtimeId ?? null;
      if (state.showtimeId === nextShowtimeId) {
        return state;
      }
      const keepActiveHold =
        state.activeHold?.booking?.showtimeId === nextShowtimeId
          ? state.activeHold
          : null;
      return {
        ...createInitialBookingState(nextShowtimeId),
        activeHold: keepActiveHold,
      };
    }

    case BOOKING_ACTIONS.TOGGLE_SEAT: {
      if (state.isSubmittingHold || state.activeHold) {
        return state;
      }
      const result = resolveSeatToggle({
        seats: action.seats,
        selectedSeatIds: state.selectedSeatIds,
        targetSeatId: action.seatId,
      });

      if (!result.changed) {
        return {
          ...state,
          selectionNotice: result.message
            ? { tone: "warning", text: result.message }
            : state.selectionNotice,
        };
      }

      const nextSignature = buildHoldIntentSignature(
        state.showtimeId,
        result.selectedSeatIds,
      );
      const keepIntent =
        state.pendingIntent && state.pendingIntent.signature === nextSignature
          ? state.pendingIntent
          : null;

      return {
        ...state,
        selectedSeatIds: result.selectedSeatIds,
        selectionNotice: null,
        holdError: null,
        holdExpiredNotice: false,
        pendingIntent: keepIntent,
      };
    }

    case BOOKING_ACTIONS.CLEAR_SELECTION: {
      if (state.isSubmittingHold) return state;
      return {
        ...state,
        selectedSeatIds: [],
        selectionNotice: null,
        holdError: null,
        pendingIntent: null,
      };
    }

    case BOOKING_ACTIONS.SYNC_SEAT_MAP: {
      // Không để polling ghi đè khi đang gửi request giữ ghế hoặc không có ghế đang chọn.
      if (state.isSubmittingHold || state.selectedSeatIds.length === 0) {
        return state;
      }
      const { validSeatIds, removedSeats } = reconcileSelectionWithSeatMap({
        seats: action.seats,
        selectedSeatIds: state.selectedSeatIds,
      });
      if (removedSeats.length === 0) {
        return state;
      }
      const codes = [...new Set(removedSeats.map((item) => item.code))].join(", ");
      return {
        ...state,
        selectedSeatIds: validSeatIds,
        pendingIntent: null,
        selectionNotice: {
          tone: "warning",
          text: `Ghế ${codes} vừa chuyển sang trạng thái không còn trống nên đã được bỏ khỏi lựa chọn của bạn.`,
        },
      };
    }

    case BOOKING_ACTIONS.HOLD_STARTED: {
      return {
        ...state,
        isSubmittingHold: true,
        holdError: null,
        selectionNotice: null,
        holdExpiredNotice: false,
        pendingIntent: {
          signature: action.signature,
          idempotencyKey: action.idempotencyKey,
        },
      };
    }

    case BOOKING_ACTIONS.HOLD_SUCCEEDED: {
      return {
        ...state,
        isSubmittingHold: false,
        holdError: null,
        selectionNotice: null,
        holdExpiredNotice: false,
        pendingIntent: null,
        selectedSeatIds: [],
        activeHold: {
          booking: action.booking,
          // guestToken chỉ lưu trong bộ nhớ (Context state), tuyệt đối không lưu URL/localStorage.
          guestToken: action.guestToken ?? null,
          seatLabels: action.seatLabels ?? [],
        },
      };
    }

    case BOOKING_ACTIONS.HOLD_FAILED: {
      let nextSelectedIds = state.selectedSeatIds;
      let removedCodes = [];

      if (Array.isArray(action.seats) && state.selectedSeatIds.length > 0) {
        const reconciled = reconcileSelectionWithSeatMap({
          seats: action.seats,
          selectedSeatIds: state.selectedSeatIds,
        });
        nextSelectedIds = reconciled.validSeatIds;
        removedCodes = [...new Set(reconciled.removedSeats.map((item) => item.code))];
      }

      const errorInfo = action.errorInfo
        ? {
            ...action.errorInfo,
            removedSeatCodes: removedCodes,
          }
        : null;

      return {
        ...state,
        isSubmittingHold: false,
        selectedSeatIds: nextSelectedIds,
        pendingIntent: action.clearIntent ? null : state.pendingIntent,
        holdError: errorInfo,
      };
    }

    case BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD: {
      if (!state.activeHold) return state;
      return {
        ...state,
        activeHold: null,
        pendingIntent: null,
        holdExpiredNotice: true,
      };
    }

    case BOOKING_ACTIONS.RESET_HOLD_FOR_RESELECTION: {
      return {
        ...state,
        activeHold: null,
        pendingIntent: null,
        holdError: null,
        holdExpiredNotice: false,
        selectionNotice: null,
      };
    }

    case BOOKING_ACTIONS.DISMISS_NOTICE: {
      return {
        ...state,
        selectionNotice: null,
        holdExpiredNotice: false,
      };
    }

    default:
      return state;
  }
}

export const BookingContext = createContext(null);

export function useBooking() {
  const context = useContext(BookingContext);
  if (!context) {
    throw new Error("useBooking must be used within a BookingProvider.");
  }
  return context;
}
