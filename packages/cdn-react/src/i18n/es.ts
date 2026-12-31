import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { cdnErrorBundleEs } from "./generated/errors.es.gen.js";

export { cdnErrorBundleEs } from "./generated/errors.es.gen.js";

/**
 * Spanish bundle for cdn-react — the `@stapel/cdn-react/i18n/es` subpath.
 * Same two sources as `./ru`: the generated bundle carries the cross-cutting
 * keys stapel-core localizes, and the 14 keys stapel-cdn owns are authored
 * here until upstream ships `translations/errors.es.json`.
 *
 * The UI copy is translated too, not only the errors. An upload control is
 * where a seller spends the most attention while listing something, and a
 * picker that speaks Spanish while its progress line speaks English is the
 * half-translated surface a person notices first.
 */
export const cdnI18nBundleEs: I18nDictionary = {
  ...cdnErrorBundleEs,

  // Backend error codes stapel-cdn owns — authored here.
  "error.400.file_hash_required": "Falta el parámetro file_hash",
  "error.400.file_type_not_allowed": "No se permite este tipo de archivo",
  "error.400.invalid_format": "Formato de archivo no admitido",
  "error.400.invalid_hash": "Hash de archivo no válido",
  "error.400.invalid_image_type": "Tipo de imagen desconocido",
  "error.400.image_type_required": "Falta el tipo de imagen",
  "error.400.image_not_sanitizable":
    "No se ha podido procesar esta imagen de forma segura; prueba a exportarla de nuevo",
  "error.400.image_too_many_pixels":
    "La imagen tiene demasiados píxeles ({width}x{height}; el máximo es {max})",
  "error.400.too_many_refs":
    "Demasiadas referencias en una sola petición ({count}; el máximo es {max})",
  "error.400.missing_fields": "Faltan campos obligatorios",
  "error.400.no_file": "No se ha elegido ningún archivo",
  "error.403.storage_quota_exceeded": "Se ha superado la cuota de almacenamiento",
  "error.404.media_not_found": "Archivo no encontrado o enlace caducado",
  "error.404.no_images": "No se han encontrado imágenes procesadas",
  "error.413.file_too_large": "El archivo es demasiado grande",
  "error.503.image_decoder_unavailable":
    "Este servidor no puede procesar imágenes {extension} ahora mismo",
  "error.503.image_sanitizer_busy":
    "El procesamiento de imágenes está ocupado; inténtalo de nuevo en breve",
  "error.503.video_not_processed":
    "Este vídeo no se ha podido procesar ahora; inténtalo de nuevo en breve",
  "error.503.video_tool_unavailable":
    "Este servidor no puede procesar vídeos en este momento",

  // UI copy.
  "cdn.error.unknown": "Algo ha fallado en esta subida",

  "cdn.pick.image": "Elegir una imagen",
  "cdn.pick.images": "Añadir fotos",
  "cdn.pick.replace": "Reemplazar",
  "cdn.pick.hint": "{formats} · hasta {maxMb} MB",
  "cdn.pick.drop_hint": "Arrastra archivos aquí o haz clic para elegirlos",
  "cdn.pick.drop_active": "Suelta para añadirlos",
  "cdn.pick.video": "Elige un vídeo",
  "cdn.pick.file": "Elige un documento",

  "cdn.phase.hashing": "Leyendo el archivo…",
  "cdn.phase.checking": "Comprobando si ya lo tenemos…",
  "cdn.phase.uploading": "Subiendo…",
  "cdn.phase.processing": "Preparando las vistas previas…",
  "cdn.phase.done": "Listo",
  "cdn.phase.canceled": "Cancelado",
  "cdn.phase.failed": "Ha fallado",
  "cdn.phase.queued": "Esperando su turno",

  "cdn.outcome.deduped": "Ya estaba subido: no se ha enviado nada de nuevo",
  "cdn.outcome.variants_pending":
    "Las vistas previas se están generando; la foto ya está guardada",
  "cdn.outcome.dedup_skipped.no_crypto":
    "Esta página no puede calcular el hash, así que se ha omitido la comprobación de duplicados",
  "cdn.outcome.dedup_skipped.unauthorized":
    "La comprobación de duplicados necesita una sesión iniciada; la subida ha continuado",
  "cdn.outcome.dedup_skipped.check_failed":
    "La comprobación de duplicados no ha respondido; la subida ha continuado",

  "cdn.item.cancel": "Cancelar",
  "cdn.item.retry": "Reintentar",
  "cdn.item.remove": "Quitar",
  "cdn.item.move_earlier": "Mover antes",
  "cdn.item.move_later": "Mover después",
  "cdn.item.cover": "Foto principal",
  "cdn.item.alt": "Foto subida",

  // FAMILIA DE PLURAL: el sustantivo concuerda con `{max}`.
  "cdn.gallery.count.one": "{used} de {max} foto",
  "cdn.gallery.count.other": "{used} de {max} fotos",
  "cdn.gallery.empty": "Todavía no hay fotos",
  "cdn.gallery.empty_hint": "La primera que añadas será la principal.",

  "cdn.attachment.image_alt": "Foto adjunta",
  "cdn.attachment.video_alt": "Vídeo adjunto",
  "cdn.attachment.audio_alt": "Audio adjunto",
  "cdn.attachment.file_label": "Documento",
  "cdn.attachment.missing": "Este adjunto ya no está disponible",
  "cdn.attachment.open": "Abrir",
  "cdn.attachment.download": "Descargar",
  "cdn.attachment.duration_unmeasured": "No se ha medido la duración",
  "cdn.attachment.meta_partial": "No se han podido leer algunos datos de este archivo",
  "cdn.attachment.meta_missing": "No se ha podido leer ningún dato de este archivo",
  "cdn.attachment.variants_pending":
    "Las vistas previas de este adjunto se están generando",

  "cdn.voice.record": "Grabar un mensaje de voz",
  "cdn.voice.stop": "Parar y adjuntar",
  "cdn.voice.cancel": "Descartar la grabación",
  "cdn.voice.hint": "Mantén pulsado para grabar y suelta para adjuntar",
  "cdn.voice.requesting": "Esperando al micrófono…",
  "cdn.voice.recording": "Grabando",
  "cdn.voice.elapsed": "Grabado hasta ahora: {clock}",
  "cdn.voice.level": "Nivel del micrófono",
  "cdn.voice.limit_reached": "La grabación se ha parado en el límite de {clock}",
  "cdn.voice.empty": "Ha sido demasiado corto para grabar nada",
  "cdn.voice.failed.insecure_context":
    "El micrófono solo funciona en una página segura (https)",
  "cdn.voice.failed.unsupported": "Este navegador no puede grabar audio",
  "cdn.voice.failed.no_codec":
    "Este navegador no graba ningún formato de audio que podamos almacenar",
  "cdn.voice.failed.denied":
    "Se ha denegado el acceso al micrófono: permítelo en los ajustes del sitio",
  "cdn.voice.failed.no_device": "No se ha encontrado ningún micrófono en este dispositivo",
  "cdn.voice.failed.failed": "No se ha podido iniciar el micrófono",

  "cdn.bytes.b": "{value} B",
  "cdn.bytes.kb": "{value} kB",
  "cdn.bytes.mb": "{value} MB",
  "cdn.bytes.gb": "{value} GB",

  "cdn.upload.blocked.full": "Esta galería está llena: el máximo es {max}",
  "cdn.upload.blocked.pending": "Espera a que terminen las subidas",
  "cdn.upload.blocked.failed": "Quita o reintenta las fotos que han fallado",
};

/** Register the Spanish bundle into a core i18n engine. */
export function registerCdnI18nEs(engine: I18nEngine, locale = "es"): void {
  engine.registerBundle(locale, cdnI18nBundleEs);
}
