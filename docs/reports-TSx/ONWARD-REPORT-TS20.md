# Onward — report z implementace TS20

Verze 1.0 · 6. 12. 2026 · navazuje na [`TECHDEBT-AND-SECURITY.md`](../TECHDEBT-AND-SECURITY.md) (v1.9)

| Část | Odpovědnosti po rozdělení | Komponentový scénář |
|---|---|---|
| `TaskDetail.jsx` | `useTaskDetail.js` drží rozepsaný název a poznámku, validaci a akce úkolu. `TaskSubtree.jsx` vykresluje podúkoly a jejich řádek pro přidávání; vlastní výběr řádků a klávesový fokus má v `useTaskSubtree`. | Prázdný název se neuloží, opravený se uloží přes Enter. Detail úkolu z archivovaného oddílu je jen pro čtení. |
| `ProjectPage.jsx` | Stránka načte data a sestaví hlavičku, seznam nebo nástěnku, detail a dialogy. `useProjectView.js` drží navigaci a akce; `useProjectRows.js` odvozuje řádky a určuje jedinou zastávku Tab pro strom. | Šipka přesune zastávku Tab, Enter otevře odpovídající detail a po zavření se fokus vrátí na původní úkol. |
| `dnd.jsx` | Skládá poskytovatele tažení a jeho vizuální kopii úkolu. `useProjectDnd.js` obsluhuje senzory, průběh tažení, příkazy a hlášení pro čtečku. `dragGeometry.js` řeší zásah řádku nebo oddílu a výpočet místa dopadu bez Reactu. | Klávesnice zahájí a zruší tažení, čtečka dostane české hlášení a přesun se neodešle. Stávající testy dál ověřují výpočet hloubky. |
| `SectionCard.jsx` | `useSectionCard.js` obsluhuje rozbalení, nabídku oddílu, nové úkoly a jejich zanoření. Komponenta zobrazuje hlavičku, otevřené a dokončené úkoly i sbalený sloupec nástěnky. | Tab zanoří rozepsaný úkol pod posledního viditelného sourozence. Enter ho uloží jako podúkol a ponechá pole připravené pro další zadání. |
| `Sidebar.jsx` | `useSidebar.js` načítá souhrny, obsluhuje otevření a zavření navigace a řazení projektů. Komponenta vykresluje odkazy, počítadla a úchyty. | Alt+↓ přesune projekt, fokus zůstane na jeho odkazu a stránka se nezmění. |

## Rozsah

Bez změny API, formátu uložených dat, českých textů a klávesových zkratek. Není potřeba migrace ani nové nastavení. Komponentové testy používají skutečný router a klienta TanStack Query; odpovědi nahrazují jen na hranici HTTP. Prohlížečové scénáře pokrývají také detail na mobilu, práci s oddíly a tažení myší na seznamu i nástěnce.
