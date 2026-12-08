import type { I18nDictionary } from "@stapel/core";

/**
 * Russian bundle for `@stapel/permissions-react` — the
 * `@stapel/permissions-react/i18n/ru` subpath, opt-in: register it with
 * `engine.registerBundle("ru", permissionsI18nBundleRu)`.
 */
export const permissionsI18nBundleRu: I18nDictionary = {
  "stapel.permissions.dismiss": "Закрыть",

  "stapel.permissions.generic.ask.title": "Разрешить доступ?",
  "stapel.permissions.generic.ask.rationale": "Этой функции нужно разрешение.",
  "stapel.permissions.generic.ask.primary": "Продолжить",
  "stapel.permissions.generic.ask.secondary": "Не сейчас",
  "stapel.permissions.generic.denied_soft.title": "Доступ заблокирован",
  "stapel.permissions.generic.denied_soft.rationale":
    "Браузер запретил это для сайта. Откройте настройки сайта через значок рядом с адресом, разрешите доступ и проверьте снова.",
  "stapel.permissions.generic.denied_soft.primary": "Проверить снова",
  "stapel.permissions.generic.denied_soft.secondary": "Не сейчас",
  "stapel.permissions.generic.denied_destructive.title": "Доступ заблокирован",
  "stapel.permissions.generic.denied_destructive.rationale":
    "Браузер запретил это для сайта. Откройте настройки сайта через значок рядом с адресом, разрешите доступ и проверьте снова.",
  "stapel.permissions.generic.denied_destructive.primary": "Проверить снова",
  "stapel.permissions.generic.denied_destructive.secondary": "Больше не показывать",

  "stapel.permissions.notifications.ask.title": "Включить уведомления?",
  "stapel.permissions.notifications.ask.rationale":
    "Сообщим, когда что-то потребует вашего внимания, даже если вкладка в фоне.",
  "stapel.permissions.notifications.denied_soft.title": "Уведомления заблокированы",
  "stapel.permissions.notifications.denied_soft.rationale":
    "Браузер запретил уведомления для этого сайта. Откройте настройки сайта через значок рядом с адресом, разрешите уведомления и проверьте снова.",

  "stapel.permissions.camera.ask.title": "Разрешить камеру?",
  "stapel.permissions.camera.ask.rationale": "Камера нужна, чтобы снимать фото и видео.",
  "stapel.permissions.camera.denied_soft.title": "Камера заблокирована",
  "stapel.permissions.camera.denied_soft.rationale":
    "Браузер запретил камеру для этого сайта. Откройте настройки сайта через значок рядом с адресом, разрешите камеру и проверьте снова.",

  "stapel.permissions.microphone.ask.title": "Разрешить микрофон?",
  "stapel.permissions.microphone.ask.rationale": "Микрофон нужен, чтобы записывать голосовые сообщения и говорить в звонках.",
  "stapel.permissions.microphone.denied_soft.title": "Микрофон заблокирован",
  "stapel.permissions.microphone.denied_soft.rationale":
    "Браузер запретил микрофон для этого сайта. Откройте настройки сайта через значок рядом с адресом, разрешите микрофон и проверьте снова.",

  "stapel.permissions.location.when_in_use.ask.title": "Разрешить геолокацию?",
  "stapel.permissions.location.when_in_use.ask.rationale": "Геолокация нужна, чтобы показывать то, что рядом с вами.",
  "stapel.permissions.location.when_in_use.denied_soft.title": "Геолокация заблокирована",
  "stapel.permissions.location.when_in_use.denied_soft.rationale":
    "Браузер запретил геолокацию для этого сайта. Откройте настройки сайта через значок рядом с адресом, разрешите геолокацию и проверьте снова.",

  "stapel.permissions.clipboard-read.ask.title": "Разрешить вставку?",
  "stapel.permissions.clipboard-read.ask.rationale": "Доступ к буферу обмена позволяет вставлять скопированное одним нажатием.",
  "stapel.permissions.clipboard-read.denied_soft.title": "Буфер обмена заблокирован",
  "stapel.permissions.clipboard-read.denied_soft.rationale":
    "Браузер запретил доступ к буферу обмена для этого сайта. Откройте настройки сайта через значок рядом с адресом, разрешите доступ и проверьте снова.",

  "stapel.permissions.persistent-storage.ask.title": "Хранить данные на устройстве?",
  "stapel.permissions.persistent-storage.ask.rationale":
    "Так браузер не удалит сохранённое для работы без сети, когда место заканчивается.",
  "stapel.permissions.persistent-storage.denied_soft.title": "Хранилище остаётся временным",
  "stapel.permissions.persistent-storage.denied_soft.rationale":
    "Браузер хранит данные этого сайта как временные. Это можно изменить в настройках сайта через значок рядом с адресом.",
};
