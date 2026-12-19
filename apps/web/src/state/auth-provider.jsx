import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  login as loginRequest,
  logout as logoutRequest,
  refreshAuthSession,
  setAccessToken,
} from "../lib/api";
import { AuthContext } from "./auth-context";

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState("checking");
  const sessionRef = useRef(null);
  const transitionRef = useRef(Promise.resolve());
  const queryClient = useQueryClient();

  const applySession = useCallback((nextSession) => {
    const identity = (value) => value?.user
      ? `${value.user.id}:${value.user.role}:${value.user.cinemaId ?? "all"}`
      : null;
    const previousIdentity = identity(sessionRef.current);
    const nextIdentity = identity(nextSession);
    const switchingAuthenticatedPrincipal =
      previousIdentity !== null && previousIdentity !== nextIdentity;
    sessionRef.current = nextSession;

    if (switchingAuthenticatedPrincipal) {
      setAccessToken(null);
      const transition = queryClient.cancelQueries().then(() => {
        queryClient.removeQueries({
          predicate: (query) => {
            const key = String(query.queryKey?.[0] ?? "");
            return [
              "account",
              "my-bookings",
              "account-booking-tickets",
              "booking-result",
              "booking-tickets",
              "lookup-tickets",
              "payment-session",
              "booking-confirm-status",
            ].includes(key);
          },
        });
        if (sessionRef.current !== nextSession) return;
        setAccessToken(nextSession?.accessToken ?? null);
        setSession(nextSession);
        setStatus(nextSession ? "authenticated" : "anonymous");
      });
      transitionRef.current = transition;
      return transition;
    }

    const transition = transitionRef.current.then(() => {
      if (sessionRef.current !== nextSession) return;
      setAccessToken(nextSession?.accessToken ?? null);
      setSession(nextSession);
      setStatus(nextSession ? "authenticated" : "anonymous");
    });
    transitionRef.current = transition;
    return transition;
  }, [queryClient]);

  useEffect(() => {
    let mounted = true;
    const onSession = (event) => {
      if (!mounted) return;
      void applySession(event.detail);
    };
    window.addEventListener("cinema:auth-session", onSession);
    refreshAuthSession()
      .then(async () => {
        if (mounted) await transitionRef.current;
      })
      .catch((error) => {
        // A login/logout superseded this startup refresh. Its stale result must
        // not clear the session that replaced it; a current 401 already emitted
        // the null-session event from refreshAuthSession itself.
        if (mounted && error?.code !== "AUTH_SESSION_CHANGED" && error?.status !== 401) {
          void applySession(null);
        }
      });
    return () => {
      mounted = false;
      window.removeEventListener("cinema:auth-session", onSession);
    };
  }, [applySession]);

  const signIn = useCallback(async (credentials) => {
    try {
      const nextSession = await loginRequest(credentials);
      // loginRequest broadcasts the session synchronously; wait for its cache reset.
      await transitionRef.current;
      return nextSession;
    } catch (error) {
      if (sessionRef.current === null) await applySession(null);
      throw error;
    }
  }, [applySession]);

  const signOut = useCallback(async () => {
    try {
      await logoutRequest();
    } finally {
      // logoutRequest broadcasts null even if its HTTP request fails.
      await transitionRef.current;
    }
  }, []);

  const value = useMemo(() => ({
    user: session?.user ?? null,
    accessToken: session?.accessToken ?? null,
    status,
    signIn,
    signOut,
  }), [session, status, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

