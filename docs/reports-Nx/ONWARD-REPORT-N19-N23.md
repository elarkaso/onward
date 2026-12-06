# Onward — report z implementace N19–N23

Verze 1.0 · 6. 12. 2026 · navazuje na [`ONWARD-NICE-TO-HAVES.md`](../ONWARD-NICE-TO-HAVES.md) (v1.12)

| Položka | Chování | Co ověřuje regrese |
|---|---|---|
| **N19** Mobilní nástěnka | Jeden řádek s názvem aktuálního oddílu a jeho pozicí. Nabídka ukazuje počty otevřených úkolů, označuje aktuální oddíl a tlumí sbalené. Sloupce lze dál přejet prstem; na desktopu se nic nemění. | Výběr v nabídce, změna názvu po posunu a přístupnost na mobilu. |
| **N20** Rychlý termín | V přehledech Dnes a Nadcházející lze nastavit Dnes, Zítra, Za týden a Bez termínu. Vlastní datum se dál zadává v detailu. | Odklad na zítřek přesune úkol do Nadcházejících; „Zpět“ ho vrátí. |
| **N21** Výběr cílového oddílu | Aktuální projekt je první i po vyhledávání. Současný oddíl je označený a nelze ho zvolit. Enter přesune až na cíl výslovně vybraný šipkou; kliknutí vybírá přímo. | Dva projekty se stejně pojmenovaným oddílem; žádný přesun samotným Enterem, ani když aktuální projekt nemá další oddíl. |
| **N22** Projekt podle existujícího | Ze zvoleného aktivního projektu se převezmou názvy a pořadí nearchivovaných oddílů, rozvržení a nastavení oddílu pro dokončené. Úkoly se nekopírují. Nad 20 oddílů dialog vysvětlí limit místo zkrácení. | Nová ID oddílů, přemapování dokončených, vynechání archivovaných oddílů a odmítnutí nadlimitního vzoru. |
| **N23** Rozsah Nadcházejících | Lze zvolit 7, 14 nebo 30 dní. Výchozích je 14 dní; zařízení si volbu pamatuje a ukládá odpovědi pro jednotlivé rozsahy zvlášť. | Různé výsledky a texty pro každý rozsah, zachování volby při obnovení stránky. |

Pro nasazení není potřeba migrace databáze ani změna konfigurace. Používají se stávající příkazy `task.update`, `task.move`, `project.create` a parametr `days` na API Nadcházejících.

## Ověření

- Prošlo 64 vybraných testů domény, 33 integračních testů API s MongoDB a 121 testů webu.
- Prošlo 17 scénářů Playwright v desktopovém a mobilním Chromiu, včetně kontrol axe na mobilní nástěnce, v nabídce termínů a ve výběru cíle přesunu.
