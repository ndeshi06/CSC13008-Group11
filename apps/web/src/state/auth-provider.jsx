import { useCallback, useEffect, useMemo, useState } from "react";
import {
  login as loginRequest,
  logout as logoutRequest,
  refreshAuthSession,
} from "../lib/api";
import { AuthContext } from "./auth-context";

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState("checking");

  useEffect(() => {
    let mounted = true;
    const onSession = (event) => {
      if (!mounted) return;
      setSession(event.detail);
      setStatus(event.detail ? "authenticated" : "anonymous");
    };
    window.addEventListener("cinema:auth-session", onSession);
    refreshAuthSession()
      .then((nextSession) => {
        if (mounted) {
          setSession(nextSession);
          setStatus("authenticated");
        }
      })
      .catch(() => {
        if (mounted) {
          setSession(null);
          setStatus("anonymous");
        }
      });
    return () => {
      mounted = false;
      window.removeEventListener("cinema:auth-session", onSession);
    };
  }, []);

  const signIn = useCallback(async (credentials) => {
    const nextSession = await loginRequest(credentials);
    setSession(nextSession);
    setStatus("authenticated");
    return nextSession;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logoutRequest();
    } finally {
      setSession(null);
      setStatus("anonymous");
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

