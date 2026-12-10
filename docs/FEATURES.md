# Funkce

Verze 1.4 · 10. 12. 2026 · navazuje na seznamy [`NICE-TO-HAVES.md`](NICE-TO-HAVES.md) a [`TECHDEBT-AND-SECURITY.md`](TECHDEBT-AND-SECURITY.md)

Seznam se zaměřuje na oddělení komplexnějších funkčností od drobností typu "nice to have", tyto komplexnější funkčnosti budou zapsané jako položky k implementaci v tomto seznamu.

Číslování: F1, F2, …; čísla se po dokončení položky znovu nepoužijí (jako N3 v `NICE-TO-HAVES.md`).

Sloupce: **Oblast** je část produktu, které se funkce týká. **Priorita** (vysoká / střední / nízká) určuje pořadí realizace. **Náklad** (S / M / L) odhaduje rozsah práce stejně jako v ostatních seznamech.

| # | Funkce | Oblast | Priorita | Náklad | Poznámka k realizaci |
|---|---|---|---|---|---|
| F3 | Štítky a filtry napříč projekty | Úkoly a pohledy | střední | L | Vize uvádí štítky i filtry v roadmapě, z MVP je výslovně vyřadila (`ONWARD-VIZE.md`, úvod a tabulka roadmapy). Úkol nemá pole `labels` a hledání (`apps/api/src/read-models/views.js`, `SearchPage.jsx`) filtruje jen textem. Štítky z Todoistu zůstávají při importu jako text v názvu (`reports-Nx/ONWARD-REPORT-N1-N2.md`, kap. 6). Přidat štítky k úkolu s limitem počtu a délky a kvótou (TS6). Přidat pohled podle štítku a filtry hledání podle štítku, priority a termínu; filtry použít v databázi před výběrem nejlepších výsledků, jako řazení všech shod hledání z TS42 (navazuje na N24). Doplnit rychlé zadání (`@štítek`), paletu `Ctrl+K`, export / import (mapování štítků z Todoistu) a přejmenování nebo smazání štítku napříč projekty. Ověřit izolaci vlastníků, filtr nad více než 500 shodami a přenos štítků exportem a importem. |
| F5 | Obnova zapomenutého hesla a ověření e-mailu | Účty | střední | L | Server neumí posílat e-maily, zapomenuté heslo obnovuje správce přes CLI a účet jde založit i na cizí e-mail (`reports-Nx/ONWARD-REPORT-N10-N11.md`, kap. 5). Trasy v `apps/api/src/routes/auth.js` obnovu hesla, ověření ani změnu e-mailu nemají. Přidat volitelné SMTP (validace konfigurace jako u TS27) a jednorázové tokeny s krátkou platností uložené jen jako hash. Požadavek na obnovu musí mít limit pokusů a nesmí prozradit, zda účet existuje. Po obnově hesla odvolat všechna přihlášení. Zvážit ověření e-mailu při registraci a změnu e-mailu na stránce Účet. Bez nastaveného SMTP zůstává dnešní chování. Ověřit s testovacím SMTP: token je jednorázový, vyprší, po obnově staré přihlášení dostane `SESSION_REVOKED` a odpověď je stejná pro existující i neexistující e-mail. |
| F6 | Čas termínu a připomínky | Úkoly a oznámení | střední | L | Vize uvádí „čas a připomínky“ v roadmapě. Termín je jen datum (`dueSchema` v `packages/domain/src/schemas.js`) a web nepoužívá oznámení ani Web Push (`apps/web/src/app/pwa.js` slouží jen offline cache). Rozdělit do dvou fází. Fáze 1: volitelný čas termínu, řazení podle něj v „Dnes“ / „Nadcházejících“, rychlé zadání („zítra 9:00“) a export / import. Fáze 2: připomínky přes Web Push (VAPID) s odběrem vázaným na přihlášené zařízení. Odběr zanikne s odhlášením a odvoláním zařízení, plánovač v API odešle oznámení jen jednou i při více instancích. Oznámení neobsahuje poznámku. Ověřit plánovač s posunutými hodinami a časovými pásmy, zrušení odběru po odvolání zařízení a řazení podle času. |
| F7 | Markdown v poznámkách | Úkoly | nízká | M | Vize uvádí „markdown v poznámkách“ v roadmapě. Poznámka je dnes jen `<textarea>` v detailu úkolu (`apps/web/src/features/task-detail/TaskDetail.jsx`) a odkazy v ní nejsou klikatelné. Přidat zobrazení s bezpečně vykresleným Markdownem (odstavce, seznamy, zaškrtávací seznamy, odkazy, kód) a úpravu po kliknutí nebo klávesou. Bez surového HTML, odkazy jen `http(s)` / `mailto` s `rel="noopener noreferrer"`, kompatibilní s CSP z TS1. Hledání dál prohledává surový text a úryvky ho nevykreslují. Ověřit komponentové testy s pokusy o XSS (`<script>`, `javascript:`, obrázky) a že CSP test projde beze změny. |
| F8 | Přehled dokončené práce | Pohledy | nízká | M | Dokončení ukládá `doneAt` (`packages/domain/src/commands/tasks.js`), ale dokončené úkoly jsou vidět jen sbalené v oddílu svého projektu. Pohled přes všechny projekty ani počet za období neexistuje (`apps/api/src/read-models/views.js` má jen Dnes, Nadcházející a hledání). Ve vizi výslovně není. Přidat pohled „Hotovo“ s úkoly seskupenými podle dne dokončení a rozsahem jako u Nadcházejících (N23), případně počet dokončených za 7 dní v souhrnu projektu. Potřebuje index `{ownerId, done, doneAt}`. Ověřit izolaci vlastníků, hranice dnů v místním čase a že znovu otevřený úkol z přehledu zmizí. |
| F9 | Přílohy k úkolům | Úkoly a úložiště | nízká | L | Vize uvádí „přílohy“ v roadmapě. API dnes přijímá jen JSON a import CSV s limitem těla, `compose.yaml` nemá úložiště souborů. Přidat úložiště (svazek nebo S3) s kvótou objemu na účet (případně podle tarifu, mapa `PLANS` v `apps/api/src/plans.js` z F1), kontrolou typu a velikosti a stahováním přes `Content-Disposition: attachment` s `nosniff`. Přílohy zahrnout do koše, smazání účtu, serverových záloh a exportu, nebo jasně popsat, kde chybí. Nový zdroj rizik: před realizací projít s TS seznamem. Ověřit kvóty, izolaci vlastníků, smazání souborů se smazáním úkolu a účtu a obnovu ze zálohy. |

Instrukce pro AI Agenta:
V případě zadání některé z těchto položek Fx vypracuj implementační report a tento seznam uprav podle stavu položky (tj. v případě úspěšného vyhotovení položky tu položku smaž)

Úpravy v rámci verze 1.1:
přidány F2–F9 z porovnání roadmapy v `ONWARD-VIZE.md` a omezení v reportech N1–N23 s implementací: opakované úkoly, štítky a filtry, hromadné akce, obnova hesla, čas a připomínky, Markdown v poznámkách, přehled dokončené práce a přílohy.

Úpravy v rámci verze 1.2:
F1 (Free a placený tarif) dokončena a odebrána ze seznamu, report v [`reports-Fx/ONWARD-REPORT-F1.md`](reports-Fx/ONWARD-REPORT-F1.md).

Úpravy v rámci verze 1.3:
F2 (Opakované úkoly) dokončena a odebrána ze seznamu, report v [`reports-Fx/ONWARD-REPORT-F2.md`](reports-Fx/ONWARD-REPORT-F2.md).

Úpravy v rámci verze 1.4:
F4 (Hromadný výběr a hromadné akce) dokončena a odebrána ze seznamu, report v [`reports-Fx/ONWARD-REPORT-F4.md`](reports-Fx/ONWARD-REPORT-F4.md).
