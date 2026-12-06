# Onward — report z implementace N17–N18

Verze 1.0 · 6. 12. 2026 · navazuje na [`ONWARD-NICE-TO-HAVES.md`](../ONWARD-NICE-TO-HAVES.md) (v1.13)

| Položka | Chování | Co ověřuje regrese |
|---|---|---|
| **N17** Paleta příkazů | `Ctrl+K` / `⌘K` otevře paletu i při vypnutých jednoklávesových zkratkách. Vyhledá projekt, oddíl nebo úkol a nabídne akce pro tvorbu, přehledy, koš, téma a jazyk. Bez připojení nabízí jen uložené projekty a oddíly. | Ovládání klávesnicí, přechod na výsledek, spuštění akce a omezená nabídka offline. |
| **N18** Živá synchronizace | Otevřený účet dostane přes SSE oznámení po potvrzení změny. Druhé zařízení znovu načte dotčené projekty a přehledy bez změny fokusu. Při čekajících příkazech nejdřív nechá doběhnout lokální změny. Po připojení znovu ověří data; odvolaná relace ukončí spojení. | Změny mezi dvěma relacemi, obnovení spojení, vlastní změny a čekající mutace, odvolání relace a přenos přes Caddy. |

SSE nepřenáší obsah úkolů ani poznámek. Oznámení je důvodem k novému načtení existujících dotazů, ne náhradou jejich odpovědí. Po výpadku není nutné přehrát historii oznámení: nové spojení označí uložené přehledy a projekty k ověření.

Pro jednu instanci API stačí výchozí `EVENTS_BACKEND=memory`. Pro více instancí nad stejnou MongoDB nastavte na všech `EVENTS_BACKEND=changestream`. V tomto režimu jsou oznámení součástí transakce a potvrzené zápisy sledují všechny instance. Caddy neposílá `/api/events` přes kompresi; běžné HTTP odpovědi se komprimují dál.

## Ověření

- Prošlo 152 vybraných testů API s MongoDB: SSE, zápisové cesty, odvolání relací (včetně resetu přes CLI) a dvě instance API se `changestream`.
- Prošlo 133 cílených testů webu: paleta, zkratky, projekt, klientská synchronizace, offline fronta a přihlášení.
- V desktopovém i mobilním Chromiu prošlo 10 scénářů palety a synchronizace. V desktopovém Chromiu prošlo dalších 14 regresí přihlášení, hlavních toků a rychlého zadání.
- Produkční smoke prošel 6 testy, včetně nekomprimovaného streamu za Caddy, okamžitého doručení změny a ukončení streamu po odhlášení.
