export function getErrorMessage(error, fallback = "Ocorreu um erro. Tente novamente.") {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error?.message === "string" && error.message) return error.message;
  return fallback;
}

export function getSignInErrorMessage(error) {
  if (error?.code === "invalid_credentials" || error?.status === 400) {
    return "E-mail ou senha inválidos.";
  }
  return "Não foi possível iniciar a sessão. Verifique a conexão e tente novamente.";
}

export function getSignUpErrorMessage(error) {
  if (error?.code === "email_exists" || error?.code === "user_already_exists") {
    return "Este e-mail já possui uma conta. Entre ou use “Esqueci minha senha”.";
  }
  if (error?.code === "weak_password") {
    return "A senha não atende aos requisitos configurados no Supabase. Escolha uma senha mais forte e tente novamente.";
  }
  if (error?.code === "email_address_invalid" || error?.code === "validation_failed") {
    return "Confira o formato do e-mail e os campos informados.";
  }
  if (error?.code === "captcha_failed") {
    return "A verificação antirobô expirou ou não foi validada. Tente novamente.";
  }
  if (error?.status === 429 || error?.code === "over_email_send_rate_limit") {
    return "Muitas tentativas de cadastro. Aguarde alguns minutos e tente novamente.";
  }
  return "Não foi possível criar a conta. Verifique os dados e tente novamente.";
}

export function throwIfError({ data, error }) {
  if (error) throw error;
  return data;
}
