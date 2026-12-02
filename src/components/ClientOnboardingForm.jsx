import { useCallback, useEffect, useRef, useState } from "react";
import { Feedback } from "./Feedback.jsx";
import TurnstileCaptcha from "./TurnstileCaptcha.jsx";
import { getSignUpErrorMessage } from "../lib/errors.js";
import { signUp, resendSignupConfirmation } from "../services/authService.js";
import { completeClientOnboarding } from "../services/clientOnboardingService.js";

const CAPTCHA_SITE_KEY = import.meta.env?.VITE_TURNSTILE_SITE_KEY?.trim() ?? "";
const PENDING_EMAIL_KEY = "rhizam.client-onboarding.pending-email";
const emptyProject = {
  name: "",
  company: "",
  title: "",
  description: "",
  objectives: "",
  additionalInfo: "",
};

function getDraftKey(userId) {
  return `rhizam.client-onboarding.${userId}`;
}

function readStoredDraft(userId) {
  if (!userId) return null;
  try {
    const saved = localStorage.getItem(getDraftKey(userId));
    if (!saved) return null;
    const draft = JSON.parse(saved);
    if (!draft || typeof draft !== "object" || Array.isArray(draft)) return null;
    return Object.fromEntries(
      Object.keys(emptyProject).map((field) => [
        field,
        typeof draft[field] === "string" ? draft[field] : "",
      ]),
    );
  } catch {
    return null;
  }
}

function readPendingEmail() {
  try {
    return localStorage.getItem(PENDING_EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}

function savePendingRegistration(userId, email, project) {
  try {
    localStorage.setItem(getDraftKey(userId), JSON.stringify(project));
    localStorage.setItem(PENDING_EMAIL_KEY, email);
    return true;
  } catch {
    return false;
  }
}

function clearPendingRegistration(userId) {
  try {
    localStorage.removeItem(getDraftKey(userId));
    localStorage.removeItem(PENDING_EMAIL_KEY);
    return true;
  } catch {
    return false;
  }
}

function normalizeProject(project) {
  return Object.fromEntries(
    Object.keys(emptyProject).map((field) => [field, project[field].trim()]),
  );
}

function getCombinedDescription(project) {
  return [
    project.description,
    project.objectives && `Objetivos desejados:\n${project.objectives}`,
    project.additionalInfo && `Informações adicionais:\n${project.additionalInfo}`,
  ].filter(Boolean).join("\n\n");
}

export default function ClientOnboardingForm({
  onBackToLogin,
  authenticatedUser = null,
  refreshProfile,
}) {
  const [step, setStep] = useState(authenticatedUser ? 2 : 1);
  const [account, setAccount] = useState(() => ({
    name: authenticatedUser?.user_metadata?.full_name ?? "",
    email: authenticatedUser?.email ?? readPendingEmail(),
    password: "",
    passwordConfirmation: "",
  }));
  const [project, setProject] = useState(() =>
    authenticatedUser
      ? readStoredDraft(authenticatedUser.id) ?? {
          ...emptyProject,
          name: authenticatedUser.user_metadata?.full_name ?? "",
        }
      : emptyProject,
  );
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaVersion, setCaptchaVersion] = useState(0);
  const [error, setError] = useState("");
  const [confirmationMessage, setConfirmationMessage] = useState("");
  const [storageWarning, setStorageWarning] = useState("");
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [completed, setCompleted] = useState(false);
  const submittedRef = useRef(false);
  const autoCompleteUserRef = useRef(null);
  const normalizedEmail = account.email.trim().toLowerCase();
  const emailRedirectTo = `${window.location.origin}/cliente?complete=1`;
  const isAuthenticated = Boolean(authenticatedUser);
  const isEmailConfirmed = Boolean(authenticatedUser?.email_confirmed_at);

  function resetCaptcha() {
    setCaptchaToken("");
    setCaptchaVersion((version) => version + 1);
  }

  function updateAccount(field, value) {
    setAccount((current) => ({ ...current, [field]: value }));
    setError("");
    setConfirmationMessage("");
  }

  function updateProject(field, value) {
    setProject((current) => ({ ...current, [field]: value }));
    setError("");
  }

  const finalizeRegistration = useCallback(async (values) => {
    if (submittedRef.current || !authenticatedUser?.id) return;
    const submission = normalizeProject(values);
    if (getCombinedDescription(submission).length > 5000) {
      setError("A descrição, os objetivos e as informações adicionais devem somar no máximo 5.000 caracteres.");
      return;
    }

    submittedRef.current = true;
    setSaving(true);
    setError("");
    if (!savePendingRegistration(authenticatedUser.id, authenticatedUser.email ?? "", submission)) {
      setStorageWarning("Não foi possível salvar o rascunho neste navegador. Mantenha esta página aberta até o envio terminar.");
    }

    try {
      await completeClientOnboarding(submission);
      clearPendingRegistration(authenticatedUser.id);
      setCompleted(true);
      await refreshProfile();
    } catch (submitError) {
      setError(submitError.message || "Não foi possível enviar a proposta. Tente novamente.");
      submittedRef.current = false;
    } finally {
      setSaving(false);
    }
  }, [authenticatedUser, refreshProfile]);

  useEffect(() => {
    if (!isAuthenticated || !isEmailConfirmed || autoCompleteUserRef.current === authenticatedUser.id) return;
    const storedDraft = readStoredDraft(authenticatedUser.id);
    if (!storedDraft) return;

    autoCompleteUserRef.current = authenticatedUser.id;
    void finalizeRegistration(storedDraft);
  }, [authenticatedUser, finalizeRegistration, isAuthenticated, isEmailConfirmed]);

  async function handleAccountContinue(event) {
    event.preventDefault();
    if (account.password !== account.passwordConfirmation) {
      setError("A confirmação da senha não corresponde.");
      return;
    }
    setError("");
    setStep(2);
  }

  async function handleRegistrationSubmit(event) {
    event.preventDefault();
    if (isAuthenticated) {
      await finalizeRegistration(project);
      return;
    }

    if (!CAPTCHA_SITE_KEY) {
      setError("O cadastro está temporariamente indisponível. A equipe precisa configurar a proteção antirobô.");
      return;
    }
    if (!captchaToken) {
      setError("Conclua a verificação antirobô antes de continuar.");
      return;
    }

    const draft = normalizeProject({ ...project, name: account.name });
    if (getCombinedDescription(draft).length > 5000) {
      setError("A descrição, os objetivos e as informações adicionais devem somar no máximo 5.000 caracteres.");
      return;
    }

    setSaving(true);
    setError("");
    setConfirmationMessage("");
    try {
      const result = await signUp({
        email: normalizedEmail,
        password: account.password,
        name: account.name.trim(),
        captchaToken,
        emailRedirectTo,
      });

      if (!result?.user?.id) {
        setError("O Supabase não confirmou a criação da conta. Tente novamente.");
        resetCaptcha();
        return;
      }

      if (result.user?.identities?.length === 0) {
        setError("Este e-mail já possui uma conta. Entre ou use “Esqueci minha senha”.");
        resetCaptcha();
        return;
      }

      setStorageWarning(
        savePendingRegistration(result.user.id, normalizedEmail, draft)
          ? ""
          : "A conta foi criada, mas o rascunho não pôde ser salvo neste navegador. Após confirmar o e-mail, preencha os dados do projeto novamente.",
      );
      setAccount((current) => ({ ...current, email: normalizedEmail }));
      setConfirmationMessage(
        result.session && result.user.email_confirmed_at
          ? "Conta confirmada. Estamos concluindo o cadastro e enviaremos a proposta para análise."
          : "Conta criada. Confirme o e-mail pelo link enviado; o perfil e a proposta só serão gravados depois da confirmação.",
      );
      resetCaptcha();
    } catch (signupError) {
      setError(getSignUpErrorMessage(signupError));
      resetCaptcha();
    } finally {
      setSaving(false);
    }
  }

  async function handleResendConfirmation() {
    const email = isAuthenticated ? authenticatedUser.email : normalizedEmail;
    if (!email || !captchaToken) {
      setError("Informe o e-mail e conclua a verificação antirobô.");
      return;
    }

    setResending(true);
    setError("");
    setResendMessage("");
    try {
      await resendSignupConfirmation(email, captchaToken, emailRedirectTo);
      setResendMessage("Se houver um cadastro pendente para este e-mail, enviaremos um novo link de confirmação.");
      resetCaptcha();
    } catch (resendError) {
      setError(getSignUpErrorMessage(resendError));
      resetCaptcha();
    } finally {
      setResending(false);
    }
  }

  if (isAuthenticated && !isEmailConfirmed) {
    return (
      <section className="auth-card client-onboarding-card">
        <p className="eyebrow eyebrow-dark">Confirmação necessária</p>
        <h1>Confirme seu e-mail</h1>
        <p>O perfil e a proposta só serão criados depois que o e-mail for confirmado.</p>
        {CAPTCHA_SITE_KEY && <TurnstileCaptcha key={captchaVersion} siteKey={CAPTCHA_SITE_KEY} onToken={setCaptchaToken} />}
        <Feedback>{error}</Feedback>
        <Feedback kind="success">{resendMessage}</Feedback>
        <button className="primary-button" type="button" onClick={() => void handleResendConfirmation()} disabled={!CAPTCHA_SITE_KEY || !captchaToken || resending}>
          {resending ? "Reenviando…" : "Reenviar confirmação"}
        </button>
      </section>
    );
  }

  if (isAuthenticated && completed) {
    return (
      <section className="auth-card client-onboarding-card">
        <p className="eyebrow eyebrow-dark">Solicitação enviada</p>
        <h1>Obrigado por apresentar seu projeto</h1>
        <p>Seu cadastro está sendo atualizado. A proposta ficará visível na Área do Cliente após a confirmação.</p>
      </section>
    );
  }

  if (!isAuthenticated && confirmationMessage) {
    return (
      <section className="auth-card client-onboarding-card">
        <p className="eyebrow eyebrow-dark">Cadastro iniciado</p>
        <h1>Confirme seu e-mail</h1>
        <p>{confirmationMessage}</p>
        {storageWarning && <Feedback>{storageWarning}</Feedback>}
        <p>O rascunho da proposta fica salvo neste navegador até a confirmação. Se abrir o link em outro dispositivo, você poderá preencher os dados novamente.</p>
        {CAPTCHA_SITE_KEY && <TurnstileCaptcha key={captchaVersion} siteKey={CAPTCHA_SITE_KEY} onToken={setCaptchaToken} />}
        <Feedback>{error}</Feedback>
        <Feedback kind="success">{resendMessage}</Feedback>
        <button className="subtle-button" type="button" onClick={() => void handleResendConfirmation()} disabled={!CAPTCHA_SITE_KEY || !captchaToken || resending}>
          {resending ? "Reenviando…" : "Reenviar e-mail de confirmação"}
        </button>
        <button className="text-button onboarding-back-button" type="button" onClick={onBackToLogin}>Voltar ao login</button>
      </section>
    );
  }

  return (
    <section className="auth-card client-onboarding-card">
      <p className="eyebrow eyebrow-dark">{isAuthenticated ? "Apresentação do projeto" : `ETAPA ${step} DE 2`}</p>
      <h1>{isAuthenticated ? "Conclua seu cadastro" : step === 1 ? "Crie sua conta" : "Apresente seu projeto"}</h1>
      {!isAuthenticated && step === 1 && (
        <form className="auth-form" onSubmit={handleAccountContinue}>
          <label htmlFor="signup-name">Nome completo</label>
          <input id="signup-name" autoComplete="name" value={account.name} onChange={(event) => updateAccount("name", event.target.value)} required minLength={2} maxLength={160} />
          <label htmlFor="signup-email">E-mail</label>
          <input id="signup-email" type="email" autoComplete="email" value={account.email} onChange={(event) => updateAccount("email", event.target.value)} required maxLength={254} />
          <label htmlFor="signup-password">Senha</label>
          <input id="signup-password" type="password" autoComplete="new-password" value={account.password} onChange={(event) => updateAccount("password", event.target.value)} required minLength={8} />
          <label htmlFor="signup-password-confirmation">Confirme a senha</label>
          <input id="signup-password-confirmation" type="password" autoComplete="new-password" value={account.passwordConfirmation} onChange={(event) => updateAccount("passwordConfirmation", event.target.value)} required minLength={8} />
          <Feedback>{error}</Feedback>
          <button className="primary-button" type="submit">Continuar</button>
          <div className="pending-registration">
            <p>{readPendingEmail() ? `Já iniciou um cadastro? Reenvie a confirmação para ${readPendingEmail()}.` : "Já iniciou um cadastro em outro dispositivo? Informe o e-mail acima para receber um novo link."}</p>
            {CAPTCHA_SITE_KEY && <TurnstileCaptcha key={captchaVersion} siteKey={CAPTCHA_SITE_KEY} onToken={setCaptchaToken} />}
            <Feedback kind="success">{resendMessage}</Feedback>
            <button className="text-button" type="button" onClick={() => void handleResendConfirmation()} disabled={!CAPTCHA_SITE_KEY || !captchaToken || resending}>
              {resending ? "Reenviando…" : "Reenviar confirmação"}
            </button>
          </div>
          <button className="text-button onboarding-back-button" type="button" onClick={onBackToLogin}>Voltar ao login</button>
        </form>
      )}
      {(isAuthenticated || step === 2) && (
        <form className="auth-form" onSubmit={handleRegistrationSubmit}>
          {isAuthenticated && (
            <>
              <label htmlFor="resume-name">Nome completo</label>
              <input id="resume-name" autoComplete="name" value={project.name} onChange={(event) => updateProject("name", event.target.value)} required minLength={2} maxLength={160} />
            </>
          )}
          <label htmlFor="project-company">Nome da empresa</label>
          <input id="project-company" autoComplete="organization" value={project.company} onChange={(event) => updateProject("company", event.target.value)} required minLength={2} maxLength={160} />
          <label htmlFor="project-title">Nome do projeto</label>
          <input id="project-title" value={project.title} onChange={(event) => updateProject("title", event.target.value)} required minLength={2} maxLength={180} />
          <label htmlFor="project-description">Descrição detalhada do projeto e da necessidade</label>
          <textarea id="project-description" value={project.description} onChange={(event) => updateProject("description", event.target.value)} required minLength={20} maxLength={4500} />
          <label htmlFor="project-objectives">Objetivos que deseja alcançar (opcional)</label>
          <textarea id="project-objectives" value={project.objectives} onChange={(event) => updateProject("objectives", event.target.value)} maxLength={1000} />
          <label htmlFor="project-additional-info">Informações adicionais (opcional)</label>
          <textarea id="project-additional-info" value={project.additionalInfo} onChange={(event) => updateProject("additionalInfo", event.target.value)} maxLength={1000} />
          {!isAuthenticated && CAPTCHA_SITE_KEY && <TurnstileCaptcha key={captchaVersion} siteKey={CAPTCHA_SITE_KEY} onToken={setCaptchaToken} />}
          {!CAPTCHA_SITE_KEY && <Feedback>Configure VITE_TURNSTILE_SITE_KEY e o CAPTCHA do Supabase para habilitar o cadastro seguro.</Feedback>}
          {storageWarning && <Feedback>{storageWarning}</Feedback>}
          <Feedback>{error}</Feedback>
          <div className="onboarding-actions">
            {!isAuthenticated && <button className="subtle-button" type="button" onClick={() => { setError(""); setStep(1); }}>Voltar</button>}
            <button className="primary-button" type="submit" disabled={saving || (!isAuthenticated && (!CAPTCHA_SITE_KEY || !captchaToken))}>
              {saving ? "Enviando…" : isAuthenticated ? "Enviar proposta para análise" : "Criar conta e apresentar meu projeto"}
            </button>
          </div>
          {!isAuthenticated && <p className="onboarding-privacy-note">A proposta será registrada somente após a confirmação do e-mail. Os dados ficam salvos neste navegador para permitir a retomada do cadastro.</p>}
        </form>
      )}
      {isAuthenticated && storageWarning && <Feedback>{storageWarning}</Feedback>}
      {isAuthenticated && error && <Feedback>{error}</Feedback>}
    </section>
  );
}
