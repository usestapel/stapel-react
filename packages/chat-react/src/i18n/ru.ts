import type { I18nDictionary, I18nEngine } from "@stapel/core";
import { chatI18nBundleEn } from "./keys.js";
import { chatErrorBundleRu } from "./generated/errors.ru.gen.js";

export { chatErrorBundleRu } from "./generated/errors.ru.gen.js";

/**
 * Russian bundle for chat-react — the pair's `ru` locale, shipped as the
 * `@stapel/chat-react/i18n/ru` subpath (i18n-shipping.md §2) so the locale is
 * opt-in: hosts that don't register it never carry these strings (the main
 * entry does not import this module — gated by size-limit + the bundle-purity
 * test).
 *
 * TWO SOURCES, ON PURPOSE. The generated `chatErrorBundleRu` covers the 42
 * cross-cutting keys stapel-core owns and localizes. The 12 keys stapel-chat
 * owns are NOT in it, and cannot be: the module ships no `translations/`
 * directory at all, so the generator emits a `Partial` bundle and says so in
 * its own header (`ERRORS_LOCALE_EXEMPT_OWNERS`, the stapel-forms precedent).
 * They are authored below, beside the UI copy. When upstream ships
 * `translations/errors.ru.json`, these twelve lines are deleted and the
 * generated bundle covers them — the keys and the texts do not move.
 */
export const chatI18nBundleRu: I18nDictionary = {
  // Backend error codes — generated ru texts for every key core owns.
  ...chatErrorBundleRu,

  // Backend error codes stapel-chat owns — authored here (see the note above).
  "error.400.chat_attachments_disabled": "Вложения отключены в этой установке",
  "error.400.chat_body_too_long": "Сообщение длиннее допустимого предела",
  "error.400.chat_empty_message":
    "В сообщении должен быть текст или хотя бы одно вложение",
  "error.400.chat_invalid_direct":
    "В личной переписке должен быть ровно один собеседник",
  "error.400.chat_invalid_kind": "Неизвестный тип диалога",
  "error.400.chat_incomplete_subject": "У темы должны быть и тип, и ключ",
  "error.400.chat_invalid_attachment":
    "Вложение повреждено или его превью слишком большое",
  "error.400.chat_invalid_reply":
    "Сообщение, на которое вы отвечаете, не из этого диалога",
  "error.400.chat_kind_disabled": "Этот тип диалога отключён в этой установке",
  "error.400.chat_message_deleted": "Это сообщение удалено",
  "error.400.chat_not_editable": "Это сообщение больше нельзя изменить",
  "error.400.chat_not_support":
    "Это действие применимо только к обращениям в поддержку",
  "error.400.chat_unknown_activity_state":
    "Этот вид активности не зарегистрирован в этой установке",
  "error.400.chat_unknown_attachment_type":
    "Этот тип вложений не зарегистрирован в этой установке",
  "error.400.chat_unknown_subject_type":
    "Этот тип темы не зарегистрирован в этой установке",
  "error.403.chat_not_author":
    "Изменить или удалить сообщение может только его автор",
  "error.403.chat_not_operator":
    "Это действие доступно только оператору поддержки",
  "error.403.chat_not_participant": "Вы не участник этого диалога",
  // Deliberately says nothing about WHY. Upstream refuses a send and a new
  // direct thread with one and the same code precisely so a block cannot be
  // detected from the outside; a translation that named the block would leak
  // what the contract is built to withhold.
  "error.403.chat_send_refused": "Это сообщение не удалось отправить",
  "error.404.chat_conversation_not_found": "Диалог не найден",
  "error.404.chat_message_not_found": "Сообщение в этом диалоге не найдено",
  "error.400.chat_invalid_membership": "Комната — это групповой разговор, список участников для неё не задаётся",
  "error.403.chat_attachment_not_owned": "Вложение {index} в этом сообщении принадлежит не вам",
  "error.403.chat_rooms_forbidden": "Вы не можете создать комнату в этом пространстве",
  "error.404.chat_attachment_not_found": "Это вложение не существует или больше недоступно",
  "error.503.chat_attachment_unavailable": "Вложение временно недоступно, попробуйте ещё раз",
  "error.409.chat_already_assigned": "Это обращение уже взято в работу",
  "error.400.chat_invalid_room_state": "Комната может быть только открытой или закрытой",
  "error.400.chat_move_refused": "Это сообщение нельзя перенести туда",
  "error.400.chat_not_a_room": "Переименовать, закрыть, скрыть или закрепить можно только комнату",
  "error.403.chat_message_hidden": "Это сообщение скрыто модератором, его нельзя изменить",
  "error.403.chat_not_moderator": "Вы не модерируете этот диалог",
  "error.403.chat_room_closed": "Комната закрыта для новых сообщений",
  "error.403.chat_write_forbidden": "Вы можете читать этот диалог, но не писать в него",
  "error.403.chat_workspace_boundary": "Писать можно только тем, с кем у вас есть общее рабочее пространство",
  "error.403.chat_kind_disabled": "Диалоги этого типа здесь доступны только для чтения",
  "error.503.chat_workspaces_unavailable": "Обмен сообщениями временно недоступен, попробуйте ещё раз",
  "error.400.chat_too_many_participants": "При создании группы можно добавить не более {max} других участников",
  "error.503.chat_access_unavailable": "Не удалось проверить доступ к диалогу, попробуйте ещё раз",
  // A 503: the block check could not be reached, which is NOT a refusal. The
  // copy has to invite another try, or a transient outage reads as a ban.
  "error.503.chat_blocks_unavailable":
    "Отправка сообщений временно недоступна, попробуйте ещё раз",

  // chat-react UI (hand-written ru mirror of the en copy in keys.ts)
  "chat.error.unknown": "Что-то пошло не так. Попробуйте ещё раз.",

  "chat.list.title": "Сообщения",
  "chat.list.empty": "Диалогов пока нет.",
  "chat.list.loading": "Загрузка диалогов…",
  "chat.list.load_more": "Показать ещё",
  "chat.list.end": "Это все диалоги.",
  "chat.list.retry": "Повторить",
  "chat.list.unread": "Непрочитанных: {count}",
  "chat.list.open": "Открыть",
  "chat.list.voices.one": "{count} голосовое сообщение",
  "chat.list.voices.few": "{count} голосовых сообщения",
  "chat.list.voices.many": "{count} голосовых сообщений",
  "chat.list.voices.other": "{count} голосового сообщения",
  "chat.list.gifs.one": "{count} GIF",
  "chat.list.gifs.few": "{count} GIF",
  "chat.list.gifs.many": "{count} GIF",
  "chat.list.gifs.other": "{count} GIF",
  "chat.list.locations.one": "{count} геопозиция",
  "chat.list.locations.few": "{count} геопозиции",
  "chat.list.locations.many": "{count} геопозиций",
  "chat.list.locations.other": "{count} геопозиции",

  "chat.list.search.label": "Поиск по диалогам",
  "chat.list.search.placeholder": "Имя, объявление или сообщение",
  // The inbox's third promise is dropped here, not translated: a left
  // thread's last line is the departure marker, an unlabelled marker draws
  // nothing, and nothing finds it. The field says what it can find.
  "chat.list.search.placeholder_left": "Имя или объявление",
  "chat.list.filter.unread": "Непрочитанные",
  "chat.list.no_matches": "Ничего не найдено.",

  // Two lists, not a list and a switch: a thread is on exactly one of them.
  "chat.list.tab.inbox": "Диалоги",
  "chat.list.tab.left": "Оставленные",
  "chat.left.empty": "Вы не покидали ни одного диалога.",
  "chat.left.at": "покинут {date}",
  "chat.rejoin.action": "Вернуться в диалог",
  "chat.rejoin.pending": "Возвращаемся…",

  "chat.kind.direct": "Личная переписка",
  "chat.kind.group": "Групповой диалог",
  "chat.kind.support": "Поддержка",

  "chat.person.unnamed": "Имя недоступно",
  "chat.person.loading": "Загружаем…",
  "chat.person.someone": "Собеседник",
  "chat.list.preview_own": "Вы: {text}",
  "chat.list.preview_deleted": "Сообщение удалено",
  "chat.list.preview_system": "Системное сообщение",
  "chat.list.preview_attachment": "Вложение",

  "chat.attach.add": "Прикрепить",
  "chat.attach.photo": "Фото или видео",
  "chat.attach.file": "Документ",
  "chat.attach.remove": "Убрать это вложение",
  "chat.attach.retry": "Повторить это вложение",
  "chat.attach.uploading": "Загружается…",
  "chat.attach.failed": "Это вложение не загрузилось",
  "chat.attach.pending": "Ждём вложения",
  "chat.attach.blocked.full": "К одному сообщению можно прикрепить не больше {max}",
  "chat.attach.blocked.pending": "Дождитесь окончания загрузки вложений",
  "chat.attach.blocked.failed": "Уберите или повторите вложения, которые не загрузились",
  "chat.attach.blocked.disabled": "В этом чате вложения отключены",
  "chat.attach.voice": "Голосовое сообщение",

  "chat.attachment.image_alt": "Прикреплённое фото",
  "chat.attachment.gif_alt": "Прикреплённая анимация",
  "chat.attachment.video_alt": "Прикреплённое видео",
  "chat.attachment.audio_alt": "Голосовое сообщение",
  "chat.attachment.document": "Документ",
  "chat.attachment.open": "Открыть",
  "chat.attachment.download": "Скачать",
  "chat.attachment.no_link": "У этого файла нет ссылки для открытия",
  "chat.attachment.play": "Воспроизвести",
  "chat.attachment.play_failed": "Не удалось воспроизвести этот файл",
  "chat.attachment.pause": "Пауза",
  "chat.attachment.duration_unmeasured": "Длительность не измерена",
  "chat.attachment.progress": "Позиция воспроизведения",
  "chat.attachment.meta_partial": "Часть сведений об этом файле прочитать не удалось",
  "chat.attachment.meta_missing": "Сведения об этом файле прочитать не удалось",
  "chat.attachment.not_authorized": "Файл нельзя открыть: нет доступа",
  "chat.attachment.unavailable": "Этот файл временно недоступен",
  "chat.attachment.gone": "Этот файл не найден, возможно, его удалили",
  "chat.attachment.processing": "Этот файл ещё обрабатывается",

  "chat.thread.today": "Сегодня",
  "chat.thread.yesterday": "Вчера",
  "chat.message.menu": "Действия с сообщением",
  "chat.message.reply": "Ответить",
  "chat.message.copy": "Копировать текст",
  "chat.message.edit": "Изменить",
  "chat.message.delete": "Удалить",
  "chat.message.delete_confirm": "Удалить это сообщение для всех?",
  "chat.message.edited": "изменено",
  "chat.message.sending": "Отправляется",
  "chat.message.sent": "Отправлено",
  "chat.message.delivered": "Доставлено",
  "chat.message.read": "Прочитано",
  "chat.message.failed": "Не отправлено",
  "chat.message.retry": "Отправить ещё раз",
  "chat.message.discard": "Не отправлять",
  "chat.message.cancel": "Отменить",
  "chat.message.file_refused": "Не удалось подтвердить, что этот файл ваш. Сообщение не отправлено.",
  "chat.message.quote_missing": "Более раннее сообщение",
  "chat.quote.photo": "Фото",
  "chat.quote.gif": "GIF",
  "chat.quote.video": "Видео",
  "chat.quote.voice": "Голосовое сообщение",
  "chat.quote.file": "Файл",
  "chat.quote.location": "Геопозиция",
  "chat.quote.photos.one": "{count} фото",
  "chat.quote.photos.few": "{count} фото",
  "chat.quote.photos.many": "{count} фото",
  "chat.quote.photos.other": "{count} фото",
  "chat.quote.videos.one": "{count} видео",
  "chat.quote.videos.few": "{count} видео",
  "chat.quote.videos.many": "{count} видео",
  "chat.quote.videos.other": "{count} видео",
  "chat.quote.files.one": "{count} файл",
  "chat.quote.files.few": "{count} файла",
  "chat.quote.files.many": "{count} файлов",
  "chat.quote.files.other": "{count} файла",
  "chat.quote.attachments.one": "{count} вложение",
  "chat.quote.attachments.few": "{count} вложения",
  "chat.quote.attachments.many": "{count} вложений",
  "chat.quote.attachments.other": "{count} вложения",
  "chat.quote.gone": "Сообщение недоступно",
  "chat.thread.jump_seeking": "Ищем сообщение…",
  "chat.thread.jump_gone": "Этого сообщения больше нет в переписке",
  "chat.thread.jump_failed": "Не удалось перейти к сообщению",
  "chat.message.you": "Вы",
  "chat.composer.attach": "Прикрепить",
  "chat.composer.record": "Записать голосовое сообщение",
  "chat.composer.voice_hint": "Удерживайте, чтобы записать, отпустите, чтобы отправить",
  "chat.composer.voice_send": "Отправить голосовое сообщение",
  "chat.composer.voice_cancel": "Отмена",
  "chat.composer.slide_cancel": "Влево — отмена",
  "chat.composer.voice_locked": "Запись закреплена",
  "chat.composer.voice_timer": "Время записи",
  "chat.composer.voice_draft": "Черновик голосового сообщения",
  "chat.composer.voice_delete": "Удалить запись",
  "chat.composer.reply_to": "Ответ: {name}",
  "chat.composer.editing": "Редактирование сообщения",
  "chat.composer.cancel_reply": "Отменить ответ",
  "chat.composer.cancel_edit": "Отменить редактирование",
  "chat.composer.save": "Сохранить",
  "chat.attach.camera_photo": "Фото",
  "chat.attach.camera_video": "Видео",
  "chat.attach.gallery": "Галерея",
  "chat.attach.document": "Файл",
  "chat.attach.location": "Геопозиция",
  "chat.attach.location_failed": "Не удалось определить местоположение",
  "chat.attach.location_denied": "Доступ к геопозиции для этого сайта выключен",
  "chat.preview.title": "Отправить вложение",
  "chat.preview.location_title": "Отправить геопозицию",
  "chat.preview.caption": "Добавить подпись",
  "chat.preview.send": "Отправить",
  "chat.preview.cancel": "Отмена",
  "chat.preview.more": "ещё {count}",
  "chat.attachment.play_video": "Воспроизвести видео",
  "chat.attachment.location": "Геопозиция",
  "chat.attachment.open_map": "Открыть на карте",
  "chat.attachment.map": "Карта",
  "chat.attachment.download_name": "Скачать {name}",
  "chat.attachment.map_attribution": "© участники OpenStreetMap",
  "chat.preview.edit": "Изменить",
  "stapel.permissions.chat.share_location.ask.title": "Поделиться геопозицией?",
  "stapel.permissions.chat.share_location.ask.rationale": "Текущее местоположение уйдёт в этот разговор один раз и только после нажатия «Отправить».",

  "chat.subject.label": "О чём этот диалог",
  "chat.subject.open": "Открыть",
  "chat.subject.gone": "Это удалено.",
  "chat.subject.unavailable": "Сейчас это недоступно.",
  "chat.subject.unresolved": "Не удалось загрузить, о чём этот диалог.",

  "chat.thread.loading": "Загрузка сообщений…",
  "chat.thread.empty": "Сообщений пока нет. Напишите первым.",
  "chat.thread.retry": "Повторить",
  "chat.thread.load_older": "Показать более ранние",
  "chat.thread.beginning": "Это начало переписки.",
  "chat.thread.system": "Системное сообщение",
  "chat.thread.empty_subject":
    "Сообщений об этом пока нет. Напишите первым — переписка останется здесь.",
  "chat.thread.menu": "Действия с диалогом",

  // None of these words is "delete": the wire verb is DELETE and nothing is
  // deleted. The confirmation has to state both halves in one sentence — what
  // happens to your list, and what the other person keeps.
  "chat.leave.action": "Покинуть диалог",
  "chat.leave.body":
    "Диалог исчезнет из вашего списка. Собеседник сохранит переписку.",
  "chat.leave.confirm": "Покинуть",
  "chat.leave.pending": "Выходим…",
  // Both genders at once, like the last-seen line above: the contract knows a
  // user id and never a gender, and picking one would be wrong for half a
  // marketplace.
  "chat.system.participant_left": "{name} покинул(а) диалог",
  "chat.system.room_closed": "{name} закрыл(а) комнату",
  "chat.system.room_reopened": "{name} снова открыл(а) комнату",
  "chat.message.deleted": "Сообщение удалено",
  "chat.message.hidden": "Скрыто модератором",
  "chat.message.moved": "Сообщение перенесено в другую комнату",
  "chat.list.preview_hidden": "Сообщение скрыто",
  "chat.composer.room_closed": "Комната закрыта для новых сообщений.",
  "chat.composer.read_only": "Вы можете читать этот диалог, но не писать в него.",
  "chat.transport.degraded.access_revoked": "Этот диалог вам больше недоступен.",
  "chat.transport.degraded.workspace_boundary":
    "Новые сообщения здесь вам больше не приходят: у вас больше нет общего рабочего пространства.",

  "chat.split.empty": "Выберите диалог",

  "chat.composer.placeholder": "Напишите сообщение…",
  "chat.composer.send": "Отправить",
  "chat.composer.sending": "Отправка…",
  "chat.composer.blocked.empty": "Сначала напишите текст.",
  "chat.composer.blocked.too_long":
    "Это длиннее {max} символов — немного сократите.",
  "chat.composer.blocked.sign_in": "Войдите, чтобы отправить сообщение.",
  "chat.composer.sign_in":
    "Вы пишете как гость — переписка сохранится только в этом браузере. " +
    "Войдите, чтобы её не потерять.",

  "chat.start.button": "Написать продавцу",
  "chat.start.starting": "Открываем…",
  "chat.start.blocked.self": "Это ваше собственное объявление.",

  // ── The call control ──────────────────────────────────────────────────────
  "chat.call.button": "Позвонить",
  "chat.call.blocked.sign_in": "Войдите, чтобы позвонить.",
  "chat.call.blocked.mandate_unknown": "Секунду…",
  "chat.call.blocked.unknown_peer": "Здесь некому звонить.",
  "chat.call.blocked.self": "Это ваше собственное объявление.",
  "chat.call.blocked.no_thread": "Сначала откройте переписку, потом звоните.",
  "chat.call.blocked.busy": "Вы уже в звонке.",
  "chat.call.blocked.pending": "Звоним…",
  "chat.start.blocked.unknown_seller": "У этого объявления не указан продавец.",
  "chat.start.blocked.sign_in": "Войдите, чтобы написать продавцу.",
  "chat.start.blocked.mandate_unknown": "Проверяем вашу сессию…",
  "chat.start.sign_in": "Войти",

  // The last-seen verb carries both genders: the contract knows a user id,
  // never a gender, and picking one would be wrong for half of a marketplace.
  "chat.notify.title": "Сообщать о новых сообщениях?",
  "chat.notify.body":
    "Покажем уведомление, когда придёт сообщение, а эта вкладка не будет открыта. Больше ничего.",
  "chat.notify.denied":
    "Уведомления для сайта отключены. Включите их в настройках сайта в браузере.",
  "chat.notify.from": "Новое сообщение",
  "chat.notify.allow": "Разрешить",
  "chat.notify.not_now": "Не сейчас",
  "chat.notify.never": "Больше не показывать",

  "chat.presence.online": "в сети",
  "chat.presence.last_seen": "был(а) в сети {when}",
  "chat.presence.unknown": "не в сети",
  "chat.presence.left": "покинул(а) диалог",

  "chat.transport.live": "На связи",
  "chat.transport.connecting": "Подключаемся…",
  "chat.transport.catching_up": "Догоняем…",
  "chat.transport.idle": "Приостановлено",

  "chat.transport.degraded.reconnecting": "Переподключение…",
  // A question, not a result: the refresh has not landed, and one of its
  // three outcomes is being signed out.
  "chat.transport.degraded.renewing_credential":
    "Проверяем вашу сессию — живые сообщения ждут ответа.",
  "chat.transport.degraded.reconnecting_long":
    "Всё ещё переподключаемся — показываем сообщения на момент последнего обновления.",
  "chat.transport.degraded.never_connected":
    "Живые сообщения не доходят до приложения — обновляем каждые несколько секунд.",
  "chat.transport.degraded.sign_in_required":
    "Живые сообщения остановлены — войдите снова, чтобы их вернуть.",
  "chat.transport.degraded.forbidden":
    "Живые сообщения недоступны в этом разговоре.",
  "chat.transport.degraded.revoked":
    "У вас больше нет доступа к этому разговору.",
  "chat.transport.degraded.origin_not_allowed":
    "Живые сообщения заблокированы для этого сайта — их должен разрешить администратор.",
  "chat.transport.degraded.unsupported":
    "Живые сообщения недоступны — приложению нужно обновление.",
  "chat.transport.degraded.no_socket":
    "Живые сообщения здесь отключены — обновляем каждые несколько секунд.",

  "chat.nav.conversations": "Сообщения",
};

/**
 * Register the pair's `ru` locale into a core i18n engine (call once at
 * startup, after {@link registerChatI18n}). Layers per the merge-priority
 * convention (i18n-shipping.md §3): the en floor is registered UNDER the ru
 * texts inside the `ru` locale, so a key the ru bundle ever misses degrades to
 * its English text — never to a raw key.
 */
export function registerChatI18nRu(engine: I18nEngine): void {
  engine.registerBundle("ru", chatI18nBundleEn);
  engine.registerBundle("ru", chatI18nBundleRu);
}
