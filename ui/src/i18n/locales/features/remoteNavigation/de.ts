import type { remoteNavigationEn } from "./en";

export const remoteNavigationDe: Record<keyof typeof remoteNavigationEn, string> = {
  remoteNavigation: "Navigation per Fernbedienung",
  remoteNavigationHint: "Mit den Pfeiltasten oder W A S D bewegen, mit Enter auswählen und mit Esc oder Rücktaste zurückgehen – wie mit einer Fernseh-Fernbedienung. Standardmäßig aus und nur auf diesem Gerät gespeichert. Ein Textfeld wird beim Ansteuern nur markiert: Mit Enter beginnt die Eingabe, dann funktioniert jede Taste wie gewohnt, und Esc beendet die Eingabe. Bei geöffnetem Video behalten Tasten, die einem Player-Kürzel zugewiesen sind (standardmäßig speichert S ein Bildschirmfoto), ihre Funktion; bei fokussiertem Player spulen Links/Rechts, und Enter startet oder pausiert die Wiedergabe. X oder Umschalt+Enter öffnet die Aktionen eines Videos.",
};
