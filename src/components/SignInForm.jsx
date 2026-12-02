import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { requestPasswordReset, signIn, signOut } from "../services/authService.js";
import { getSignInErrorMessage } from "../lib/errors.js";
import { useAuth } from "../hooks/useAuth.js";
import { Feedback } from "./Feedback.jsx";

export default function SignInForm({ role }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [resetMessage, setResetMessage] = useState("");
  const [requestingReset, setRequestingReset] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const emailInputRef = useRef(null);
  const { profile, session, loading: authLoading, error: authError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const destination = role === "client" ? "/cliente" : "/admin";

  async function handleWrongAccountSignOut() {
    try {
      await signOut();
    } catch {
      setError("Não foi possível encerrar a sessão. Tente novamente.");
    }
  }

  async function handlePasswordReset() {
    if (!emailInputRef.current?.reportValidity()) return;

    setError("");
    setResetMessage("");
    setRequestingReset(true);
    try {
      await requestPasswordReset(
        email.trim(),
        `${window.location.origin}/cliente?recovery=1`,
      );
      setResetMessage("Se o e-mail estiver cadastrado, enviaremos um link para redefinir a senha.");
    } catch {
      setError("Não foi possível solicitar a redefinição agora. Tente novamente.");
    } finally {
      setRequestingReset(false);
    }
  }

  if (profile?.role === role) {
    return <p className="feedback feedback-info">Sua sessão já está ativa. <a href={destination}>Abrir área segura</a></p>;
  }
  if (session && authLoading) {
    return <p className="feedback feedback-info" role="status">Verificando permissões da conta…</p>;
  }
  if (session && authError && !profile?.role) {
    return (
      <div>
        <Feedback>{authError}</Feedback>
        <button className="subtle-button" type="button" onClick={handleWrongAccountSignOut}>Encerrar sessão</button>
      </div>
    );
  }
  if (session && profile?.role !== role) {
    return (
      <div>
        <p className="feedback feedback-error">Esta conta não possui acesso a esta área. Encerre a sessão antes de tentar outra conta.</p>
        <button className="subtle-button" type="button" onClick={handleWrongAccountSignOut}>Encerrar sessão</button>
        <Feedback>{error}</Feedback>
      </div>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    setResetMessage("");
    try {
      await signIn(email.trim(), password);
      const requestedPath = location.state?.from?.pathname;
      const allowedPath = role === "admin"
        ? requestedPath?.startsWith("/admin")
        : requestedPath === "/cliente";
      navigate(allowedPath ? requestedPath : destination, { replace: true });
    } catch (signInError) {
      setError(getSignInErrorMessage(signInError));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <form className="auth-form" onSubmit={handleSubmit}>
      <label htmlFor="login-email">E-mail</label>
      <input ref={emailInputRef} id="login-email" type="email" autoComplete="email" value={email} onChange={(event) => { setEmail(event.target.value); setResetMessage(""); }} required maxLength={254} />
      <label htmlFor="login-password">Senha</label>
      <input id="login-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
      <Feedback>{error}</Feedback>
      <Feedback kind="success">{resetMessage}</Feedback>
      <button className="primary-button" type="submit" disabled={submitting || requestingReset}>{submitting ? "Entrando…" : "Entrar"}</button>
      {role === "client" && <button className="text-button" type="button" onClick={() => void handlePasswordReset()} disabled={submitting || requestingReset}>{requestingReset ? "Solicitando…" : "Esqueci minha senha"}</button>}
    </form>
  );
}
