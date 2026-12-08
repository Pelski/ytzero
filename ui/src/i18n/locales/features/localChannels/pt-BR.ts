import type { localChannelsEn } from "./en";

export const localChannelsPtBr: Record<keyof typeof localChannelsEn, string> = {
  localChannelCreate: "Criar canal local",
  localChannelFolder: "Pasta no servidor",
  localChannelFolderHint: "Digite o caminho absoluto de uma pasta no servidor YT Zero. Arquivos aceitos: MP4, M4V e WebM. Os arquivos permanecem no local; somente administradores podem configurar pastas.",
  localChannelName: "Nome do canal (opcional)",
  localChannelNameHint: "Por padrão, usa o nome da pasta.",
  localChannelCreateAction: "Criar e verificar",
  localChannelCreateError: "Não foi possível criar o canal local. Confira a pasta no servidor e tente novamente.",
  localChannelScan: "Verificar pasta",
  localChannelScanSuccess: "Pasta verificada",
  localChannelScanError: "Não foi possível verificar a pasta. Confira se o servidor ainda consegue lê-la.",
  localChannelEmpty: "Nenhum arquivo reproduzível encontrado. Adicione arquivos MP4, M4V ou WebM à pasta e verifique novamente.",
  localChannelServerFolder: "Pasta no servidor: {folder}",
};
