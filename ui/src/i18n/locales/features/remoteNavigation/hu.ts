import type { remoteNavigationEn } from "./en";

export const remoteNavigationHu: Record<keyof typeof remoteNavigationEn, string> = {
  remoteNavigation: "Távirányítós navigáció",
  remoteNavigationHint: "A nyílbillentyűkkel vagy a W A S D billentyűkkel mozoghatsz, az Enterrel választasz, az Esc vagy a Backspace billentyűvel lépsz vissza – akár egy tévétávirányítóval. Alapértelmezés szerint ki van kapcsolva, és csak ezen az eszközön tárolódik. A szövegmezőre lépve az csak kijelölődik: nyomd meg az Entert a gépelés megkezdéséhez, ekkor minden billentyű a megszokott módon működik, az Esc pedig befejezi a gépelést. Megnyitott videó mellett a lejátszó gyorsbillentyűihez rendelt billentyűk megtartják a funkciójukat (az S alapértelmezés szerint képernyőképet ment); fókuszált lejátszónál a balra/jobbra nyíl teker, az Enter pedig elindítja vagy szünetelteti a lejátszást. Az X vagy a Shift+Enter megnyitja a videó műveleteit.",
};
