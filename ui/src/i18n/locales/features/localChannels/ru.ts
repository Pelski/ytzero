import type { localChannelsEn } from "./en";

export const localChannelsRu: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "Создать локальный канал",
  localChannelFolder: "Папка на сервере",
  localChannelFolderHint: "Укажите абсолютный путь к папке на сервере YT Zero. Поддерживаются MP4, M4V и WebM. Файлы остаются на месте; настраивать папки может только администратор.",
  localChannelName: "Название канала (необязательно)",
  localChannelNameHint: "По умолчанию используется имя папки.",
  localChannelCreateAction: "Создать и просканировать",
  localChannelCreateError: "Не удалось создать локальный канал. Проверьте папку на сервере и повторите попытку.",
  localChannelScan: "Сканировать папку",
  localChannelScanSuccess: "Папка просканирована",
  localChannelScanError: "Не удалось просканировать папку. Проверьте, сохранился ли у сервера доступ к ней.",
  localChannelEmpty: "Нет файлов для воспроизведения. Добавьте в папку файлы MP4, M4V или WebM и повторите сканирование.",
  localChannelServerFolder: "Папка на сервере: {folder}",
};
