import { useEffect, useRef, useState } from "react";
import { Feedback } from "./Feedback.jsx";

let turnstileScript;

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileScript) return turnstileScript;

  turnstileScript = new Promise((resolve, reject) => {
    let script = document.querySelector("script[data-rhizam-turnstile]");
    if (!script) {
      script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.dataset.rhizamTurnstile = "true";
      document.head.append(script);
    }

    script.addEventListener("load", () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error("Turnstile indisponível."));
    }, { once: true });
    script.addEventListener("error", () => reject(new Error("Turnstile indisponível.")), { once: true });
  });

  return turnstileScript;
}

export default function TurnstileCaptcha({ siteKey, onToken }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const onTokenRef = useRef(onToken);
  const [error, setError] = useState("");

  onTokenRef.current = onToken;

  useEffect(() => {
    let active = true;

    loadTurnstile()
      .then((turnstile) => {
        if (!active || !containerRef.current) return;
        widgetIdRef.current = turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token) => {
            setError("");
            onTokenRef.current(token);
          },
          "expired-callback": () => onTokenRef.current(""),
          "error-callback": () => {
            onTokenRef.current("");
            setError("Não foi possível validar a proteção antirobô. Recarregue o desafio.");
          },
        });
      })
      .catch(() => {
        if (active) setError("A proteção antirobô não carregou. Atualize a página e tente novamente.");
      });

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  return (
    <div className="turnstile-field">
      <div ref={containerRef} aria-label="Verificação antirobô" />
      <Feedback>{error}</Feedback>
    </div>
  );
}
