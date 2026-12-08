import type { I18nDictionary } from "@stapel/core";

/**
 * Spanish bundle for `@stapel/permissions-react` — the
 * `@stapel/permissions-react/i18n/es` subpath, opt-in.
 */
export const permissionsI18nBundleEs: I18nDictionary = {
  "stapel.permissions.dismiss": "Cerrar",

  "stapel.permissions.generic.ask.title": "¿Permitir el acceso?",
  "stapel.permissions.generic.ask.rationale": "Esta función necesita un permiso para funcionar.",
  "stapel.permissions.generic.ask.primary": "Continuar",
  "stapel.permissions.generic.ask.secondary": "Ahora no",
  "stapel.permissions.generic.denied_soft.title": "El acceso está bloqueado",
  "stapel.permissions.generic.denied_soft.rationale":
    "Tu navegador lo bloquea para este sitio. Abre la configuración del sitio desde el icono junto a la dirección, permítelo y vuelve a comprobar.",
  "stapel.permissions.generic.denied_soft.primary": "Comprobar de nuevo",
  "stapel.permissions.generic.denied_soft.secondary": "Ahora no",
  "stapel.permissions.generic.denied_destructive.title": "El acceso está bloqueado",
  "stapel.permissions.generic.denied_destructive.rationale":
    "Tu navegador lo bloquea para este sitio. Abre la configuración del sitio desde el icono junto a la dirección, permítelo y vuelve a comprobar.",
  "stapel.permissions.generic.denied_destructive.primary": "Comprobar de nuevo",
  "stapel.permissions.generic.denied_destructive.secondary": "No volver a mostrar",

  "stapel.permissions.notifications.ask.title": "¿Activar las notificaciones?",
  "stapel.permissions.notifications.ask.rationale":
    "Te avisaremos cuando algo necesite tu atención, aunque la pestaña esté en segundo plano.",
  "stapel.permissions.notifications.denied_soft.title": "Las notificaciones están bloqueadas",
  "stapel.permissions.notifications.denied_soft.rationale":
    "Tu navegador bloquea las notificaciones de este sitio. Abre la configuración del sitio desde el icono junto a la dirección, permítelas y vuelve a comprobar.",

  "stapel.permissions.camera.ask.title": "¿Permitir la cámara?",
  "stapel.permissions.camera.ask.rationale": "La cámara es necesaria para hacer fotos y vídeos.",
  "stapel.permissions.camera.denied_soft.title": "La cámara está bloqueada",
  "stapel.permissions.camera.denied_soft.rationale":
    "Tu navegador bloquea la cámara para este sitio. Abre la configuración del sitio desde el icono junto a la dirección, permite la cámara y vuelve a comprobar.",

  "stapel.permissions.microphone.ask.title": "¿Permitir el micrófono?",
  "stapel.permissions.microphone.ask.rationale": "El micrófono es necesario para grabar mensajes de voz y hablar en llamadas.",
  "stapel.permissions.microphone.denied_soft.title": "El micrófono está bloqueado",
  "stapel.permissions.microphone.denied_soft.rationale":
    "Tu navegador bloquea el micrófono para este sitio. Abre la configuración del sitio desde el icono junto a la dirección, permite el micrófono y vuelve a comprobar.",

  "stapel.permissions.location.when_in_use.ask.title": "¿Permitir tu ubicación?",
  "stapel.permissions.location.when_in_use.ask.rationale": "Tu ubicación se usa para mostrar lo que tienes cerca.",
  "stapel.permissions.location.when_in_use.denied_soft.title": "La ubicación está bloqueada",
  "stapel.permissions.location.when_in_use.denied_soft.rationale":
    "Tu navegador bloquea la ubicación para este sitio. Abre la configuración del sitio desde el icono junto a la dirección, permite la ubicación y vuelve a comprobar.",

  "stapel.permissions.clipboard-read.ask.title": "¿Permitir pegar?",
  "stapel.permissions.clipboard-read.ask.rationale": "Leer el portapapeles te permite pegar lo copiado con un toque.",
  "stapel.permissions.clipboard-read.denied_soft.title": "El portapapeles está bloqueado",
  "stapel.permissions.clipboard-read.denied_soft.rationale":
    "Tu navegador bloquea el portapapeles para este sitio. Abre la configuración del sitio desde el icono junto a la dirección, permítelo y vuelve a comprobar.",

  "stapel.permissions.persistent-storage.ask.title": "¿Guardar tus datos en este dispositivo?",
  "stapel.permissions.persistent-storage.ask.rationale":
    "Así el navegador no borra lo guardado para usar sin conexión cuando falta espacio.",
  "stapel.permissions.persistent-storage.denied_soft.title": "El almacenamiento sigue siendo temporal",
  "stapel.permissions.persistent-storage.denied_soft.rationale":
    "Tu navegador guarda los datos de este sitio como temporales. Puedes cambiarlo en la configuración del sitio desde el icono junto a la dirección.",
};
