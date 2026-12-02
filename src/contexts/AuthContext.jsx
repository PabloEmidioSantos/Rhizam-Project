
import { useCallback, useEffect, useRef, useState } from "react";
import { getAccessProfile } from "../services/authService.js";
import { supabase, supabaseConfigError } from "../lib/supabase.js";
import { AuthContext } from "./authContext.js";

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [sessionReady, setSessionReady] = useState(!supabase);
  const [error, setError] = useState(supabaseConfigError);
  const [profileVersion, setProfileVersion] = useState(0);

  const profileRequest = useRef(0);
  const authEventVersion = useRef(0);
  const refreshProfile = useCallback(() => {
    setProfileVersion((version) => version + 1);
  }, []);

  const applySession = useCallback((nextSession) => {
    const userId = nextSession?.user?.id ?? null;

    setSession(nextSession);

    setProfile((currentProfile) =>
      currentProfile?.userId === userId ? currentProfile : null
    );

    setSessionReady(true);
    setError(null);
    setLoading(Boolean(userId));
  }, []);

  // Restaura a sessão e acompanha alterações de autenticação.
  useEffect(() => {
    if (!supabase) return undefined;

    let active = true;

const { data: listener } = supabase.auth.onAuthStateChange(
  (event, nextSession) => {
    if (!active) return;

    authEventVersion.current += 1;

    if (event === "TOKEN_REFRESHED") {
      setSession(nextSession);
      return;
    }

    applySession(nextSession);
  }
);

    const versionBeforeGetSession = authEventVersion.current;

    supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (
          !active ||
          versionBeforeGetSession !== authEventVersion.current
        ) {
          return;
        }

        if (sessionError) {
          setSession(null);
          setProfile(null);
          setSessionReady(true);
          setError(
            "Não foi possível restaurar a sessão. Tente entrar novamente."
          );
          setLoading(false);
          return;
        }

        applySession(data.session);
      })
      .catch(() => {
        if (
          !active ||
          versionBeforeGetSession !== authEventVersion.current
        ) {
          return;
        }

        setSession(null);
        setProfile(null);
        setSessionReady(true);
        setError(
          "Não foi possível restaurar a sessão. Tente entrar novamente."
        );
        setLoading(false);
      });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [applySession]);

  // Consulta as permissões somente quando existe uma sessão válida.
  useEffect(() => {
    const userId = session?.user?.id;
    const accessToken = session?.access_token;
    const requestId = ++profileRequest.current;

    let active = true;

    if (!userId) {
      setProfile(null);
      setLoading(!sessionReady);

      return () => {
        active = false;
      };
    }

    // Não consulta o banco sem o token da sessão autenticada.
    if (!accessToken) {
      setProfile({ role: null, userId });
      setError(
        "A sessão não possui um token de acesso válido. Entre novamente."
      );
      setLoading(false);

      return () => {
        active = false;
      };
    }

    setLoading(true);
    setError(null);

    getAccessProfile(userId)
      .then((accessProfile) => {
        if (!active || requestId !== profileRequest.current) return;

        setProfile({
          ...accessProfile,
          userId,
        });
      })
      .catch(() => {
        if (!active || requestId !== profileRequest.current) return;

        setProfile({
          role: null,
          userId,
        });

        setError(
          "Não foi possível verificar as permissões da conta. Tente novamente."
        );
      })
      .finally(() => {
        if (active && requestId === profileRequest.current) {
          setLoading(false);
        }
      });

    return () => {
      active = false;

      if (requestId === profileRequest.current) {
        profileRequest.current += 1;
      }
    };
  }, [session?.user?.id, session?.access_token, sessionReady, profileVersion]);

  const value = {
    session,
    profile,
    loading,
    error,
    setError,
    refreshProfile,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
