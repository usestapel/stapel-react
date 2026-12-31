import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { chatI18nBundleEn } from "./keys.js";
import { chatErrorBundleEs } from "./generated/errors.es.gen.js";

export { chatErrorBundleEs } from "./generated/errors.es.gen.js";

/**
 * Spanish bundle for chat-react — the pair's `es` locale, shipped as the
 * `@stapel/chat-react/i18n/es` subpath (i18n-shipping.md §2) so the locale is
 * opt-in.
 *
 * Same two sources as the `ru` bundle: the generated `chatErrorBundleEs`
 * carries the keys stapel-core owns; the 12 keys stapel-chat owns are authored
 * here because the module ships no `translations/` directory (see `ru.ts` for
 * the full note). Unlike notifications-react's es bundle, this one DOES carry
 * hand-written UI copy — a marketplace's buyer-to-seller chat is the surface
 * where a half-translated screen is most obvious.
 */
export const chatI18nBundleEs: I18nDictionary = {
  // Backend error codes — generated es texts for every key core owns.
  ...chatErrorBundleEs,

  // Backend error codes stapel-chat owns — authored here (see the note above).
  "error.400.chat_attachments_disabled":
    "Los archivos adjuntos no están habilitados en esta instalación",
  "error.400.chat_body_too_long": "El mensaje supera la longitud máxima permitida",
  "error.400.chat_empty_message":
    "Un mensaje debe llevar texto o al menos un archivo adjunto",
  "error.400.chat_invalid_direct":
    "Una conversación directa necesita exactamente un interlocutor",
  "error.400.chat_invalid_kind": "Tipo de conversación desconocido",
  "error.400.chat_incomplete_subject":
    "Un asunto necesita tanto un tipo como una clave",
  "error.400.chat_invalid_attachment":
    "Un archivo adjunto está dañado o su vista previa es demasiado grande",
  "error.400.chat_invalid_reply":
    "El mensaje al que respondes no pertenece a esta conversación",
  "error.400.chat_kind_disabled":
    "Este tipo de conversación no está habilitado en esta instalación",
  "error.400.chat_message_deleted": "Este mensaje ha sido eliminado",
  "error.400.chat_not_editable": "Este mensaje ya no se puede editar",
  "error.400.chat_not_support":
    "Esta acción solo se aplica a conversaciones de soporte",
  "error.400.chat_unknown_activity_state":
    "Este estado de actividad no está registrado en esta instalación",
  "error.400.chat_unknown_attachment_type":
    "Este tipo de archivo adjunto no está registrado en esta instalación",
  "error.400.chat_unknown_subject_type":
    "Este tipo de asunto no está registrado en esta instalación",
  "error.403.chat_not_author":
    "Solo el autor puede editar o eliminar este mensaje",
  "error.403.chat_not_operator":
    "Solo un operador de soporte puede realizar esta acción",
  "error.403.chat_not_participant": "No participas en esta conversación",
  // Deliberately says nothing about WHY. Upstream refuses a send and a new
  // direct thread with one and the same code precisely so a block cannot be
  // detected from the outside; a translation that named the block would leak
  // what the contract is built to withhold.
  "error.403.chat_send_refused": "No se ha podido enviar este mensaje",
  "error.404.chat_conversation_not_found": "Conversación no encontrada",
  "error.404.chat_message_not_found":
    "Mensaje no encontrado en esta conversación",
  "error.400.chat_invalid_membership": "Una sala es una conversación de grupo sin lista de participantes",
  "error.403.chat_attachment_not_owned": "El adjunto {index} de este mensaje no es tuyo para compartir",
  "error.403.chat_rooms_forbidden": "No puedes crear una sala en este espacio",
  "error.404.chat_attachment_not_found": "Este adjunto no existe o ya no se puede abrir",
  "error.503.chat_attachment_unavailable": "Este adjunto no está disponible temporalmente, inténtalo de nuevo",
  "error.409.chat_already_assigned": "Esta conversación de soporte ya está asignada",
  "error.400.chat_invalid_room_state": "Una sala solo puede estar abierta o cerrada",
  "error.400.chat_move_refused": "Este mensaje no se puede mover allí",
  "error.400.chat_not_a_room": "Solo una sala se puede renombrar, cerrar, ocultar o fijar",
  "error.403.chat_message_hidden": "Un moderador ocultó este mensaje y no se puede editar",
  "error.403.chat_not_moderator": "No moderas esta conversación",
  "error.403.chat_room_closed": "Esta sala está cerrada para mensajes nuevos",
  "error.403.chat_write_forbidden": "Puedes leer esta conversación, pero no escribir en ella",
  "error.403.chat_workspace_boundary": "Solo puedes escribir a personas con las que compartes un espacio de trabajo",
  "error.403.chat_kind_disabled": "Las conversaciones de este tipo son de solo lectura aquí",
  "error.503.chat_workspaces_unavailable": "La mensajería no está disponible temporalmente, inténtalo de nuevo",
  "error.400.chat_too_many_participants": "Al crear un grupo puedes añadir como máximo a {max} personas más",
  "error.503.chat_access_unavailable": "No se pudo verificar el acceso a esta conversación, inténtalo de nuevo",
  // A 503: the block check could not be reached, which is NOT a refusal. The
  // copy has to invite another try, or a transient outage reads as a ban.
  "error.503.chat_blocks_unavailable":
    "La mensajería no está disponible temporalmente, inténtalo de nuevo",

  // chat-react UI (hand-written es mirror of the en copy in keys.ts)
  "chat.error.unknown": "Algo ha salido mal. Inténtalo de nuevo.",

  "chat.list.title": "Mensajes",
  "chat.list.empty": "Todavía no hay conversaciones.",
  "chat.list.loading": "Cargando conversaciones…",
  "chat.list.load_more": "Cargar más",
  "chat.list.end": "Esto es todo.",
  "chat.list.retry": "Reintentar",
  "chat.list.unread": "{count} sin leer",
  "chat.list.open": "Abrir",
  "chat.list.voices.one": "{count} mensaje de voz",
  "chat.list.voices.other": "{count} mensajes de voz",
  "chat.list.gifs.one": "{count} GIF",
  "chat.list.gifs.other": "{count} GIF",
  "chat.list.locations.one": "{count} ubicación",
  "chat.list.locations.other": "{count} ubicaciones",

  "chat.list.search.label": "Buscar conversaciones",
  "chat.list.search.placeholder": "Nombre, anuncio o mensaje",
  // The inbox's third promise is dropped here, not translated: a left
  // thread's last line is the departure marker, an unlabelled marker draws
  // nothing, and nothing finds it. The field says what it can find.
  "chat.list.search.placeholder_left": "Nombre o anuncio",
  "chat.list.filter.unread": "Sin leer",
  "chat.list.no_matches": "No se ha encontrado nada.",

  // Two lists, not a list and a switch: a thread is on exactly one of them.
  "chat.list.tab.inbox": "Conversaciones",
  "chat.list.tab.left": "Abandonadas",
  "chat.left.empty": "No has abandonado ninguna conversación.",
  "chat.left.at": "abandonada el {date}",
  "chat.rejoin.action": "Volver a la conversación",
  "chat.rejoin.pending": "Volviendo…",

  "chat.kind.direct": "Mensaje directo",
  "chat.kind.group": "Grupo",
  "chat.kind.support": "Soporte",

  "chat.person.unnamed": "Nombre no disponible",
  "chat.person.loading": "Cargando…",
  "chat.person.someone": "La otra persona",
  "chat.list.preview_own": "Tú: {text}",
  "chat.list.preview_deleted": "Mensaje eliminado",
  "chat.list.preview_system": "Mensaje del sistema",
  "chat.list.preview_attachment": "Archivo adjunto",

  "chat.attach.add": "Adjuntar",
  "chat.attach.photo": "Foto o vídeo",
  "chat.attach.file": "Documento",
  "chat.attach.remove": "Quitar este adjunto",
  "chat.attach.retry": "Reintentar este adjunto",
  "chat.attach.uploading": "Subiendo…",
  "chat.attach.failed": "Este adjunto no se ha subido",
  "chat.attach.pending": "Esperando a los adjuntos",
  "chat.attach.blocked.full": "Puedes adjuntar como máximo {max} a un mensaje",
  "chat.attach.blocked.pending": "Espera a que terminen de subirse los adjuntos",
  "chat.attach.blocked.failed": "Quita o reintenta los adjuntos que han fallado",
  "chat.attach.blocked.disabled": "Los adjuntos están desactivados en este chat",
  "chat.attach.voice": "Mensaje de voz",

  "chat.attachment.image_alt": "Foto adjunta",
  "chat.attachment.gif_alt": "Animación adjunta",
  "chat.attachment.video_alt": "Vídeo adjunto",
  "chat.attachment.audio_alt": "Mensaje de voz",
  "chat.attachment.document": "Documento",
  "chat.attachment.open": "Abrir",
  "chat.attachment.download": "Descargar",
  "chat.attachment.no_link": "Este archivo no tiene enlace para abrirlo",
  "chat.attachment.play": "Reproducir",
  "chat.attachment.play_failed": "No se pudo reproducir este archivo",
  "chat.attachment.pause": "Pausa",
  "chat.attachment.duration_unmeasured": "No se ha medido la duración",
  "chat.attachment.progress": "Posición de reproducción",
  "chat.attachment.meta_partial": "No se han podido leer algunos datos de este archivo",
  "chat.attachment.meta_missing": "No se ha podido leer ningún dato de este archivo",
  "chat.attachment.not_authorized": "No se puede abrir el archivo: sin acceso",
  "chat.attachment.unavailable": "Este archivo no está disponible temporalmente",
  "chat.attachment.gone": "No se ha encontrado este archivo, puede que se haya eliminado",
  "chat.attachment.processing": "Este archivo todavía se está procesando",

  "chat.thread.today": "Hoy",
  "chat.thread.yesterday": "Ayer",
  "chat.message.menu": "Acciones del mensaje",
  "chat.message.reply": "Responder",
  "chat.message.copy": "Copiar texto",
  "chat.message.edit": "Editar",
  "chat.message.delete": "Eliminar",
  "chat.message.delete_confirm": "¿Eliminar este mensaje para todos?",
  "chat.message.edited": "editado",
  "chat.message.sending": "Enviando",
  "chat.message.sent": "Enviado",
  "chat.message.delivered": "Entregado",
  "chat.message.read": "Leído",
  "chat.message.failed": "No enviado",
  "chat.message.retry": "Enviar de nuevo",
  "chat.message.discard": "Descartar",
  "chat.message.cancel": "Cancelar",
  "chat.message.file_refused": "No se ha podido confirmar que este archivo sea tuyo. El mensaje no se ha enviado.",
  "chat.message.quote_missing": "Mensaje anterior",
  "chat.quote.photo": "Foto",
  "chat.quote.gif": "GIF",
  "chat.quote.video": "Vídeo",
  "chat.quote.voice": "Mensaje de voz",
  "chat.quote.file": "Archivo",
  "chat.quote.location": "Ubicación",
  "chat.quote.photos.one": "{count} foto",
  "chat.quote.photos.other": "{count} fotos",
  "chat.quote.videos.one": "{count} vídeo",
  "chat.quote.videos.other": "{count} vídeos",
  "chat.quote.files.one": "{count} archivo",
  "chat.quote.files.other": "{count} archivos",
  "chat.quote.attachments.one": "{count} adjunto",
  "chat.quote.attachments.other": "{count} adjuntos",
  "chat.quote.gone": "Mensaje no disponible",
  "chat.thread.jump_seeking": "Buscando el mensaje…",
  "chat.thread.jump_gone": "Este mensaje ya no está en la conversación",
  "chat.thread.jump_failed": "No se pudo llegar a ese mensaje",
  "chat.message.you": "Tú",
  "chat.composer.attach": "Adjuntar",
  "chat.composer.record": "Grabar un mensaje de voz",
  "chat.composer.voice_hint": "Mantén pulsado para grabar y suelta para enviar",
  "chat.composer.voice_send": "Enviar mensaje de voz",
  "chat.composer.voice_cancel": "Cancelar",
  "chat.composer.slide_cancel": "Desliza para cancelar",
  "chat.composer.voice_locked": "Grabación fijada",
  "chat.composer.voice_timer": "Tiempo de grabación",
  "chat.composer.voice_draft": "Borrador de mensaje de voz",
  "chat.composer.voice_delete": "Eliminar grabación",
  "chat.composer.reply_to": "Respuesta a {name}",
  "chat.composer.editing": "Editando el mensaje",
  "chat.composer.cancel_reply": "Cancelar respuesta",
  "chat.composer.cancel_edit": "Cancelar edición",
  "chat.composer.save": "Guardar",
  "chat.attach.camera_photo": "Foto",
  "chat.attach.camera_video": "Vídeo",
  "chat.attach.gallery": "Galería",
  "chat.attach.document": "Archivo",
  "chat.attach.location": "Ubicación",
  "chat.attach.location_failed": "No se pudo obtener tu ubicación",
  "chat.attach.location_denied": "El acceso a la ubicación está desactivado para este sitio",
  "chat.preview.title": "Enviar adjunto",
  "chat.preview.location_title": "Enviar ubicación",
  "chat.preview.caption": "Añade un comentario",
  "chat.preview.send": "Enviar",
  "chat.preview.cancel": "Cancelar",
  "chat.preview.more": "{count} más",
  "chat.attachment.play_video": "Reproducir vídeo",
  "chat.attachment.location": "Ubicación",
  "chat.attachment.open_map": "Abrir en mapas",
  "chat.attachment.map": "Mapa",
  "chat.attachment.download_name": "Descargar {name}",
  "chat.attachment.map_attribution": "© colaboradores de OpenStreetMap",
  "chat.preview.edit": "Editar",
  "stapel.permissions.chat.share_location.ask.title": "¿Compartir tu ubicación?",
  "stapel.permissions.chat.share_location.ask.rationale": "Tu ubicación actual se envía a esta conversación una sola vez y solo después de pulsar Enviar.",

  "chat.subject.label": "De qué trata esta conversación",
  "chat.subject.open": "Abrir",
  "chat.subject.gone": "Esto se ha eliminado.",
  "chat.subject.unavailable": "Esto no está disponible ahora.",
  "chat.subject.unresolved": "No pudimos cargar de qué trata esta conversación.",

  "chat.thread.loading": "Cargando mensajes…",
  "chat.thread.empty": "Todavía no hay mensajes. Saluda.",
  "chat.thread.retry": "Reintentar",
  "chat.thread.load_older": "Ver mensajes anteriores",
  "chat.thread.beginning": "Este es el principio de la conversación.",
  "chat.thread.system": "Sistema",
  "chat.thread.empty_subject":
    "Aún no hay mensajes sobre esto. Saluda: la conversación se queda con ello.",
  "chat.thread.menu": "Opciones de la conversación",

  // None of these words is "delete": the wire verb is DELETE and nothing is
  // deleted. The confirmation states both halves in one sentence — what
  // happens to your list, and what the other person keeps.
  "chat.leave.action": "Salir de la conversación",
  "chat.leave.body":
    "La conversación desaparecerá de tu lista. La otra persona conserva los mensajes.",
  "chat.leave.confirm": "Salir",
  "chat.leave.pending": "Saliendo…",
  "chat.system.participant_left": "{name} salió de la conversación",
  "chat.system.room_closed": "{name} cerró la sala",
  "chat.system.room_reopened": "{name} volvió a abrir la sala",
  "chat.message.deleted": "Mensaje eliminado",
  "chat.message.hidden": "Ocultado por un moderador",
  "chat.message.moved": "Mensaje movido a otra sala",
  "chat.list.preview_hidden": "Mensaje oculto",
  "chat.composer.room_closed": "Esta sala está cerrada para mensajes nuevos.",
  "chat.composer.read_only": "Puedes leer esta conversación, pero no escribir en ella.",
  "chat.transport.degraded.access_revoked": "Esta conversación ya no está disponible para ti.",
  "chat.transport.degraded.workspace_boundary":
    "Ya no recibes los mensajes nuevos de aquí: ya no tienes un espacio de trabajo en común.",

  "chat.split.empty": "Elige una conversación",

  "chat.composer.placeholder": "Escribe un mensaje…",
  "chat.composer.send": "Enviar",
  "chat.composer.sending": "Enviando…",
  "chat.composer.blocked.empty": "Escribe algo primero.",
  "chat.composer.blocked.too_long":
    "Eso supera los {max} caracteres — acórtalo un poco.",
  "chat.composer.blocked.sign_in": "Inicia sesión para enviar un mensaje.",
  "chat.composer.sign_in":
    "Escribes como invitado: la conversación solo queda en este navegador. " +
    "Inicia sesión para conservarla.",

  "chat.start.button": "Escribir al vendedor",
  "chat.start.starting": "Abriendo…",
  "chat.start.blocked.self": "Este anuncio es tuyo.",

  // ── The call control ──────────────────────────────────────────────────────
  "chat.call.button": "Llamar",
  "chat.call.blocked.sign_in": "Inicia sesión para llamar.",
  "chat.call.blocked.mandate_unknown": "Un momento…",
  "chat.call.blocked.unknown_peer": "Aquí no hay nadie a quien llamar.",
  "chat.call.blocked.self": "Este anuncio es tuyo.",
  "chat.call.blocked.no_thread": "Abre la conversación y luego llama.",
  "chat.call.blocked.busy": "Ya estás en una llamada.",
  "chat.call.blocked.pending": "Llamando…",
  "chat.start.blocked.unknown_seller": "Este anuncio no tiene vendedor a quien escribir.",
  "chat.start.blocked.sign_in": "Inicia sesión para escribir al vendedor.",
  "chat.start.blocked.mandate_unknown": "Comprobando tu sesión…",
  "chat.start.sign_in": "Iniciar sesión",

  "chat.notify.title": "¿Avisarte de las respuestas?",
  "chat.notify.body":
    "Mostraremos una notificación cuando llegue un mensaje y esta pestaña no esté delante. Nada más.",
  "chat.notify.denied":
    "Las notificaciones están desactivadas para este sitio. Vuelve a activarlas en los ajustes del sitio en tu navegador.",
  "chat.notify.from": "Mensaje nuevo",
  "chat.notify.allow": "Permitir",
  "chat.notify.not_now": "Ahora no",
  "chat.notify.never": "No volver a mostrar",

  "chat.presence.online": "en línea",
  "chat.presence.last_seen": "última vez {when}",
  "chat.presence.unknown": "sin conexión",
  "chat.presence.left": "Salió de la conversación",

  "chat.transport.live": "En directo",
  "chat.transport.connecting": "Conectando…",
  "chat.transport.catching_up": "Poniéndonos al día…",
  "chat.transport.idle": "En pausa",

  "chat.transport.degraded.reconnecting": "Reconectando…",
  // A question, not a result: the refresh has not landed, and one of its
  // three outcomes is being signed out.
  "chat.transport.degraded.renewing_credential":
    "Comprobando tu sesión: los mensajes en directo esperan la respuesta.",
  "chat.transport.degraded.reconnecting_long":
    "Seguimos reconectando: mostrando los mensajes de tu última actualización.",
  "chat.transport.degraded.never_connected":
    "Los mensajes en directo no llegan a esta aplicación: actualizando cada pocos segundos.",
  "chat.transport.degraded.sign_in_required":
    "Los mensajes en directo se han detenido: inicia sesión de nuevo para recuperarlos.",
  "chat.transport.degraded.forbidden":
    "Los mensajes en directo no están disponibles en esta conversación.",
  "chat.transport.degraded.revoked":
    "Ya no tienes acceso a esta conversación.",
  "chat.transport.degraded.origin_not_allowed":
    "Los mensajes en directo están bloqueados para este sitio: un administrador debe permitirlo.",
  "chat.transport.degraded.unsupported":
    "Los mensajes en directo no están disponibles: la aplicación necesita actualizarse.",
  "chat.transport.degraded.no_socket":
    "Los mensajes en directo están desactivados aquí: actualizando cada pocos segundos.",

  "chat.nav.conversations": "Mensajes",
};

/**
 * Register the pair's `es` locale into a core i18n engine (call once at
 * startup, after {@link registerChatI18n}). The en floor is registered UNDER
 * the es texts inside the `es` locale, so any key the es bundle does not carry
 * degrades to its English text rather than to a raw key.
 */
export function registerChatI18nEs(engine: I18nEngine): void {
  engine.registerBundle("es", chatI18nBundleEn);
  engine.registerBundle("es", chatI18nBundleEs);
}
