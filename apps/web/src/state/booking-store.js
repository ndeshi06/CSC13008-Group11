import { createContext, useContext } from "react";
import {
  buildHoldIntentSignature,
  reconcileSelectionWithSeatMap,
  resolveSeatToggle,
} from "../lib/seat-booking.js";

export const BOOKING_ACTIONS = {
  SET_SHOWTIME: "booking/SET_SHOWTIME",
  SET_SHOWTIME_META: "booking/SET_SHOWTIME_META",
  TOGGLE_SEAT: "booking/TOGGLE_SEAT",
  CLEAR_SELECTION: "booking/CLEAR_SELECTION",
  SYNC_SEAT_MAP: "booking/SYNC_SEAT_MAP",
  HOLD_STARTED: "booking/HOLD_STARTED",
  HOLD_SUCCEEDED: "booking/HOLD_SUCCEEDED",
  HOLD_FAILED: "booking/HOLD_FAILED",
  RESTORE_HOLD: "booking/RESTORE_HOLD",
  EXPIRE_ACTIVE_HOLD: "booking/EXPIRE_ACTIVE_HOLD",
  RESET_HOLD_FOR_RESELECTION: "booking/RESET_HOLD_FOR_RESELECTION",
  DISMISS_NOTICE: "booking/DISMISS_NOTICE",
  SET_COMBO_QUANTITY: "booking/SET_COMBO_QUANTITY",
  CLEAR_COMBOS: "booking/CLEAR_COMBOS",
  CACHE_COMBO_CATALOG: "booking/CACHE_COMBO_CATALOG",
  SET_CONTACT_DRAFT: "booking/SET_CONTACT_DRAFT",
  SYNC_BOOKING: "booking/SYNC_BOOKING",
  SET_PAYMENT_SESSION: "booking/SET_PAYMENT_SESSION",
  SET_LOOKUP_RESULT: "booking/SET_LOOKUP_RESULT",
  UPDATE_LOOKUP_BOOKING: "booking/UPDATE_LOOKUP_BOOKING",
  CLEAR_LOOKUP_RESULT: "booking/CLEAR_LOOKUP_RESULT",
  RESET: "booking/RESET",
  RESET_SESSION: "booking/RESET_SESSION",
};

const EMPTY_CONTACT = {
  fullName: "",
  email: "",
  phone: "",
};

const TERMINAL_BOOKING_STATUSES = new Set(["confirmed", "cancelled", "expired"]);
const ACTIVE_HOLD_STATUSES = new Set(["held", "pending_payment"]);

function isTerminalBookingStatus(status) {
  return TERMINAL_BOOKING_STATUSES.has(status);
}

function isActiveHoldBooking(booking) {
  return Boolean(booking?.id && ACTIVE_HOLD_STATUSES.has(booking.status));
}

export function createInitialBookingState(showtimeId = null) {
  return {
    showtimeId,
    showtimeMeta: null,
    selectedSeatIds: [],
    selectionNotice: null,
    pendingIntent: null,
    isSubmittingHold: false,
    holdError: null,
    activeHold: null,
    holdExpiredNotice: false,
    selectedCombos: {},
    comboCatalog: {},
    contactDraft: { ...EMPTY_CONTACT },
    paymentSession: null,
    // Lưu toàn bộ booking + guestToken/lookupToken trong bộ nhớ (React Context), tuyệt đối không đưa vào URL/storage.
    bookingRecords: {},
    lookupSession: null,
  };
}

function upsertBookingRecord(records, booking, extra = {}) {
  if (!booking?.id) return records;
  const existing = records[booking.id] ?? {};
  return {
    ...records,
    [booking.id]: {
      ...existing,
      ...extra,
      booking,
      guestToken:
        extra.guestToken !== undefined ? extra.guestToken : (existing.guestToken ?? null),
      lookupToken:
        extra.lookupToken !== undefined ? extra.lookupToken : (existing.lookupToken ?? null),
      seatLabels:
        extra.seatLabels !== undefined ? extra.seatLabels : (existing.seatLabels ?? []),
      showtimeMeta:
        extra.showtimeMeta !== undefined
          ? extra.showtimeMeta
          : (existing.showtimeMeta ?? null),
      paymentSession:
        extra.paymentSession !== undefined
          ? extra.paymentSession
          : (existing.paymentSession ?? null),
    },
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
        isActiveHoldBooking(state.activeHold?.booking) &&
        state.activeHold?.booking?.showtimeId?.toLowerCase() ===
          nextShowtimeId?.toLowerCase()
          ? state.activeHold
          : null;
      const keepShowtimeMeta =
        state.showtimeMeta?.id?.toLowerCase() === nextShowtimeId?.toLowerCase()
          ? state.showtimeMeta
          : null;
      return {
        ...createInitialBookingState(nextShowtimeId),
        showtimeMeta: keepShowtimeMeta,
        activeHold: keepActiveHold,
        selectedCombos: keepActiveHold ? state.selectedCombos : {},
        comboCatalog: state.comboCatalog,
        contactDraft: state.contactDraft,
        paymentSession: keepActiveHold ? state.paymentSession : null,
        bookingRecords: state.bookingRecords,
        lookupSession: state.lookupSession,
      };
    }

    case BOOKING_ACTIONS.SET_SHOWTIME_META: {
      if (!action.meta) return state;
      const mergedMeta = {
        ...(state.showtimeMeta ?? {}),
        ...action.meta,
      };
      const nextActiveHold =
        state.activeHold &&
        state.activeHold.booking?.showtimeId?.toLowerCase() ===
          (mergedMeta.id ?? state.showtimeId ?? "").toLowerCase()
          ? {
              ...state.activeHold,
              showtimeMeta: {
                ...(state.activeHold.showtimeMeta ?? {}),
                ...mergedMeta,
              },
            }
          : state.activeHold;
      return {
        ...state,
        showtimeMeta: mergedMeta,
        activeHold: nextActiveHold,
      };
    }

    case BOOKING_ACTIONS.TOGGLE_SEAT: {
      if (state.isSubmittingHold || isActiveHoldBooking(state.activeHold?.booking)) {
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
      const nextActiveHold = {
        booking: action.booking,
        // guestToken chỉ lưu trong bộ nhớ (Context state), tuyệt đối không lưu URL/localStorage.
        guestToken: action.guestToken ?? null,
        seatLabels: action.seatLabels ?? [],
        showtimeMeta: action.showtimeMeta ?? state.showtimeMeta ?? null,
      };
      return {
        ...state,
        isSubmittingHold: false,
        holdError: null,
        selectionNotice: null,
        holdExpiredNotice: false,
        pendingIntent: null,
        selectedSeatIds: [],
        selectedCombos: {},
        paymentSession: null,
        activeHold: nextActiveHold,
        bookingRecords: upsertBookingRecord(state.bookingRecords, action.booking, {
          guestToken: nextActiveHold.guestToken,
          seatLabels: nextActiveHold.seatLabels,
          showtimeMeta: nextActiveHold.showtimeMeta,
          paymentSession: null,
        }),
      };
    }

    case BOOKING_ACTIONS.RESTORE_HOLD: {
      const booking = action.booking;
      if (
        state.isSubmittingHold ||
        !isActiveHoldBooking(booking) ||
        (isActiveHoldBooking(state.activeHold?.booking) &&
          state.activeHold.booking.showtimeId?.toLowerCase() === booking.showtimeId?.toLowerCase())
      ) {
        return state;
      }
      const showtimeMeta = booking.showtime ?? state.showtimeMeta ?? null;
      const seatLabels = action.seatLabels ?? [];
      return {
        ...state,
        holdError: null,
        selectionNotice: null,
        holdExpiredNotice: false,
        pendingIntent: null,
        selectedSeatIds: [],
        selectedCombos: Object.fromEntries(
          (booking.combos ?? []).map((item) => [item.comboId, item.quantity]),
        ),
        showtimeMeta,
        activeHold: { booking, guestToken: null, seatLabels, showtimeMeta },
        bookingRecords: upsertBookingRecord(state.bookingRecords, booking, {
          seatLabels,
          showtimeMeta,
        }),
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
      const expiredBooking = state.activeHold.booking
        ? { ...state.activeHold.booking, status: "expired", canCancel: false }
        : null;
      return {
        ...state,
        activeHold: null,
        pendingIntent: null,
        selectedCombos: {},
        paymentSession: null,
        holdExpiredNotice: true,
        bookingRecords: expiredBooking
          ? upsertBookingRecord(state.bookingRecords, expiredBooking)
          : state.bookingRecords,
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
        selectedCombos: {},
        paymentSession: null,
      };
    }

    case BOOKING_ACTIONS.DISMISS_NOTICE: {
      return {
        ...state,
        selectionNotice: null,
        holdExpiredNotice: false,
      };
    }

    case BOOKING_ACTIONS.SET_COMBO_QUANTITY: {
      const { comboId, quantity, maxItems = 20, maxQuantity = 10 } = action;
      if (!comboId) return state;
      const clamped = Math.max(0, Math.min(maxQuantity, Number.parseInt(String(quantity), 10) || 0));
      const nextCombos = { ...state.selectedCombos };
      if (clamped === 0) {
        delete nextCombos[comboId];
      } else {
        const isNewItem = !(comboId in nextCombos);
        if (isNewItem && Object.keys(nextCombos).length >= maxItems) {
          return state;
        }
        nextCombos[comboId] = clamped;
      }
      return {
        ...state,
        selectedCombos: nextCombos,
      };
    }

    case BOOKING_ACTIONS.CLEAR_COMBOS: {
      return {
        ...state,
        selectedCombos: {},
      };
    }

    case BOOKING_ACTIONS.CACHE_COMBO_CATALOG: {
      if (!Array.isArray(action.combos) || action.combos.length === 0) return state;
      const nextCatalog = { ...state.comboCatalog };
      let changed = false;
      for (const combo of action.combos) {
        if (!combo?.id) continue;
        const prev = nextCatalog[combo.id];
        if (!prev || prev.name !== combo.name || prev.price !== combo.price) {
          nextCatalog[combo.id] = combo;
          changed = true;
        }
      }
      return changed ? { ...state, comboCatalog: nextCatalog } : state;
    }

    case BOOKING_ACTIONS.SET_CONTACT_DRAFT: {
      return {
        ...state,
        contactDraft: {
          ...state.contactDraft,
          ...(action.contact ?? {}),
        },
      };
    }

    case BOOKING_ACTIONS.SYNC_BOOKING: {
      const booking = action.booking;
      if (!booking?.id) return state;

      const isMatchingActiveHold = state.activeHold?.booking?.id === booking.id;
      const shouldClearActiveHold =
        isMatchingActiveHold && isTerminalBookingStatus(booking.status);
      const nextActiveHold = shouldClearActiveHold
        ? null
        : isMatchingActiveHold
          ? {
              ...state.activeHold,
              booking,
            }
          : state.activeHold;

      const nextLookupSession =
        state.lookupSession?.booking?.id === booking.id
          ? {
              ...state.lookupSession,
              booking,
            }
          : state.lookupSession;

      return {
        ...state,
        activeHold: nextActiveHold,
        pendingIntent: shouldClearActiveHold ? null : state.pendingIntent,
        selectedCombos: shouldClearActiveHold ? {} : state.selectedCombos,
        paymentSession: shouldClearActiveHold ? null : state.paymentSession,
        holdExpiredNotice: shouldClearActiveHold ? false : state.holdExpiredNotice,
        lookupSession: nextLookupSession,
        bookingRecords: upsertBookingRecord(state.bookingRecords, booking, {
          guestToken:
            action.guestToken !== undefined
              ? action.guestToken
              : isMatchingActiveHold
                ? state.activeHold.guestToken
                : undefined,
          lookupToken: action.lookupToken,
        }),
      };
    }

    case BOOKING_ACTIONS.SET_PAYMENT_SESSION: {
      const session = action.session ?? null;
      const bookingId = session?.bookingId ?? state.activeHold?.booking?.id;
      const existingRecord = bookingId ? state.bookingRecords[bookingId] : null;
      const nextRecords =
        bookingId && existingRecord?.booking
          ? upsertBookingRecord(state.bookingRecords, existingRecord.booking, {
              paymentSession: session,
            })
          : state.bookingRecords;

      return {
        ...state,
        paymentSession: session,
        bookingRecords: nextRecords,
      };
    }

    case BOOKING_ACTIONS.SET_LOOKUP_RESULT: {
      if (!action.booking?.id) return state;
      const lookupSession = {
        booking: action.booking,
        maskedEmail: action.maskedEmail ?? "",
        // lookupToken chỉ lưu trong bộ nhớ, không lưu vào URL hoặc storage.
        lookupToken: action.lookupToken ?? null,
      };
      return {
        ...state,
        lookupSession,
        bookingRecords: upsertBookingRecord(state.bookingRecords, action.booking, {
          lookupToken: lookupSession.lookupToken,
        }),
      };
    }

    case BOOKING_ACTIONS.UPDATE_LOOKUP_BOOKING: {
      if (!action.booking?.id) return state;
      const isMatchingActiveHold = state.activeHold?.booking?.id === action.booking.id;
      const shouldClearActiveHold =
        isMatchingActiveHold && isTerminalBookingStatus(action.booking.status);
      const nextLookup =
        state.lookupSession?.booking?.id === action.booking.id
          ? { ...state.lookupSession, booking: action.booking }
          : state.lookupSession;
      return {
        ...state,
        activeHold: shouldClearActiveHold ? null : state.activeHold,
        pendingIntent: shouldClearActiveHold ? null : state.pendingIntent,
        selectedCombos: shouldClearActiveHold ? {} : state.selectedCombos,
        paymentSession: shouldClearActiveHold ? null : state.paymentSession,
        holdExpiredNotice: shouldClearActiveHold ? false : state.holdExpiredNotice,
        lookupSession: nextLookup,
        bookingRecords: upsertBookingRecord(state.bookingRecords, action.booking),
      };
    }

    case BOOKING_ACTIONS.CLEAR_LOOKUP_RESULT: {
      return {
        ...state,
        lookupSession: null,
      };
    }

    case BOOKING_ACTIONS.RESET_SESSION: {
      return createInitialBookingState(state.showtimeId);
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
