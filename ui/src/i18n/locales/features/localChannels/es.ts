import type { localChannelsEn } from "./en";

export const localChannelsEs: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "Crear canal local",
  localChannelFolder: "Carpeta del servidor",
  localChannelFolderHint: "Introduce la ruta absoluta de una carpeta en el servidor de YT Zero. Archivos compatibles: MP4, M4V y WebM. Los archivos permanecen donde están; solo un administrador puede configurar carpetas.",
  localChannelName: "Nombre del canal (opcional)",
  localChannelNameHint: "Se utiliza el nombre de la carpeta por defecto.",
  localChannelCreateAction: "Crear y explorar",
  localChannelCreateError: "No se pudo crear el canal local. Comprueba la carpeta del servidor e inténtalo de nuevo.",
  localChannelScan: "Explorar carpeta",
  localChannelScanSuccess: "Carpeta explorada",
  localChannelScanError: "No se pudo explorar la carpeta. Comprueba que el servidor aún puede leerla.",
  localChannelEmpty: "No se encontraron archivos reproducibles. Añade archivos MP4, M4V o WebM a la carpeta y vuelve a explorarla.",
  localChannelServerFolder: "Carpeta en el servidor: {folder}",
};
