import { whatsAppUrl } from "../config/contact.js";

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.149-.198.297-.767.966-.94 1.164-.173.198-.347.223-.644.074-.297-.149-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.058-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.149-.173.198-.297.298-.495.099-.198.05-.372-.025-.521-.074-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.875 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.262.489 1.694.626.712.227 1.36.195 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.511-5.26c.002-5.45 4.438-9.886 9.893-9.886a9.83 9.83 0 0 1 7.01 2.904 9.82 9.82 0 0 1 2.892 7.013c-.003 5.45-4.439 9.886-9.894 9.886m8.413-18.297A11.82 11.82 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.89c0 2.096.547 4.143 1.588 5.946L0 24l6.335-1.662a11.89 11.89 0 0 0 5.71 1.454h.005c6.554 0 11.89-5.335 11.893-11.89a11.82 11.82 0 0 0-3.479-8.414Z" />
    </svg>
  );
}

export default function WhatsAppButton() {
  const label = whatsAppUrl
    ? "Conversar com a RHIZAM pelo WhatsApp"
    : "WhatsApp comercial indisponível: confirme o número da RHIZAM";

  if (!whatsAppUrl) {
    return (
      <button className="whatsapp-float" type="button" disabled title={label} aria-label={label}>
        <WhatsAppIcon />
      </button>
    );
  }

  return (
    <a className="whatsapp-float" href={whatsAppUrl} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}>
      <WhatsAppIcon />
    </a>
  );
}
