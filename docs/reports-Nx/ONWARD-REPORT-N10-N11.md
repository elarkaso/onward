# Onward — report z implementace N10 (rychlé zadání) a N11 (více uživatelů a registrace)

Verze 1.0 · 4. 12. 2026 · navazuje na `ONWARD-NICE-TO-HAVES.md` (v1.5) a předchozí reporty (`…-MVP`, `…-N1-N2`, `…-N4-N5`, `…-N6-N7`, `…-N8-N9`)

Stejný styl jako dříve: nejdřív „proč“, potom „jak“ na skutečném kódu. N10 je čistá doménová funkce s malým rozhraním. U N11 byla registrace sama o sobě snadná, protože `ownerId` je všude od začátku. Víc práce dalo všechno, co se změní, když na jednom serveru žijí lidé, kteří si navzájem nevěří.

## 1. Shrnutí

| Položka | Co uživatel dostal |
|---|---|
| **N10** Rychlé zadání | `Zavolat elektrikáři zítra !!` vytvoří úkol „Zavolat elektrikáři“ s termínem zítra a střední prioritou. Pod polem se ukáže, co aplikace rozpoznala, s tlačítkem **Ponechat v názvu**. Celé jde vypnout ve Vzhled a zkratky. |
| **N11** Registrace | Odkaz **Vytvořit účet** na přihlášení (`/registrace`). Nový uživatel je rovnou přihlášený a začíná s prázdnými projekty. Správce může registraci vypnout nebo ji pustit jen s kódem pozvánky. |
| **N11** Účet | Stránka **Účet** (`/ucet`): změna hesla (odhlásí ostatní zařízení), **Odhlásit ostatní zařízení**, **Smazat účet** i se všemi daty (potvrzení heslem). |
| **N11** Bezpečnost | Audit oddělení uživatelů a opravy, které otevřená registrace vyžaduje: skutečná IP za Caddy, limit pokusů na IP, ochrana importu a hledání proti zahlcení serveru. |

| Kontrola | Výsledek |
|---|---|
| Unit testy domény | 243/243 (140 nových: 138 testů parseru, z toho 126 tabulkových případů, a 2 testy limitů importu) |
| Integrační testy API (skutečná MongoDB) | 78/78 (12 nových) |
| Komponentové testy FE | 115/115 (15 nových) |
| E2E v prohlížeči | 26/26 (3 nové) |
| ESLint, Prettier, build | čisté |

## 2. N10 — rychlé zadání

### 2.1 Proč jen konec textu

Nejtěžší na rychlém zadání není poznat „zítra“, ale **nesníst slovo, které termínem není**. Česky „po“ znamená pondělí i „po obědě“, „ne“ neděli i zápor a „do“ je předložka. Parser proto rozpoznává **jen tokeny na konci** názvu. Opakovaně odřízne rozpoznaný konec, nejvýš jeden termín a jednu prioritu, v libovolném pořadí:

| Zadání | Název | Termín | Priorita |
|---|---|---|---|
| `Zavolat elektrikáři zítra !!` | Zavolat elektrikáři | zítra | střední |
| `Zavolat !! zítra` | Zavolat | zítra | střední |
| `Zaplatit nájem do 5. 12.` | Zaplatit nájem | 5. 12. | — |
| `Koupit dárek v pátek !!!` | Koupit dárek | nejbližší pátek po dnešku | vysoká |
| `Zavolat po obědě` | *beze změny* | — | — |
| `Zítra koupit mléko` | *beze změny* (není na konci) | — | — |
| `zítra` | *beze změny* (název by zůstal prázdný) | — | — |

**Co se rozpozná** (česky i anglicky, s diakritikou i bez, bez ohledu na jazyk rozhraní):
- **Priorita:** `!` nízká, `!!` střední, `!!!` vysoká, jen jako samostatné slovo (`Ahoj!` zůstane).
- **Relativní dny:** `dnes`/`today`, `zítra`/`tomorrow`, `pozítří`, `za 3 dny`/`in 3 days`, `za týden`/`next week`.
- **Dny v týdnu**, jen celá slova a i v pádech, ve kterých se říkají: `v pondělí`, `ve středu`, `do pátku`, `on monday`. Zkratky záměrně ne: české dvoupísmenné (po, út, st…) i anglické třípísmenné (sun, sat, wed…) jsou zároveň běžná slova. (Anglické zkratky parser zprvu bral; vyřazené jsou po kontrole reportů, viz `ONWARD-REPORT-N12-N13.md`, kap. 4.) Stejný den jako dnes znamená **příští týden**: kdo v pátek napíše „v pátek“, myslí ten příští.
- **Datum:** `2026-12-05`, `5. 12.`, `5. 12. 2027`, `5. prosince`, `Dec 5`, `5 Dec`. Bez roku se bere nejbližší budoucí výskyt („5. 1.“ napsané v prosinci = leden příštího roku). Neplatné datum (`31. 2.`) se nerozpozná.

Parser `parseQuickAdd(text, today)` je **čistá funkce v doméně** (`packages/domain/src/quick-add.js`). `today` dostává zvenku, takže je deterministická a testuje se 138 testy, z toho 126 tabulkových případů (`it.each`).

### 2.2 Rozhraní

- **`useQuickParse`** (`features/project/useQuickParse.js`) se sdílí mezi řádkem přidání na počítači (`AddRow`), mobilním sheetem (`QuickAdd`) a přidáním pod-úkolu v detailu.
- **`QuickParseHint`** zobrazuje „Rozpoznáno: Zítra · !! Střední“ (ikona kalendáře + text, ne jen ikony) a tlačítko **Ponechat v názvu**. To vypne rozpoznávání pro aktuální zadání; další zadání začíná znovu se zapnutým rozpoznáváním.
- Nápověda je `aria-live="polite"` a pole na ni odkazuje přes `aria-describedby`. Čtečka tak oznámí změnu rozpoznání, ne každé napsané písmeno, protože text nápovědy se mění, jen když se změní výsledek.
- `AddRow.onSubmit` dostává `{ title, due, priority }` místo samotného názvu. Řádek „Přidat oddíl“ používá stejný `AddRow` bez `quickParse` (výchozí `false`), protože názvy oddílů se nerozpoznávají; řádky úkolů a pod-úkolů rozpoznávání zapínají.
- Vypínač „Rozpoznávat termín a prioritu v názvu“ je v D4 vedle jednoklávesových zkratek a ukládá se v zařízení.

## 3. N11 — více uživatelů a registrace

### 3.1 Registrace

```text
POST /api/auth/register  { email, password, code? }  → { user } + přihlašovací cookie
GET  /api/auth/config                                 → { registration: 'open' | 'code' | 'closed' }
```

| Proměnná | Význam |
|---|---|
| `REGISTRATION=closed` | registrace vypnutá (403 `REGISTRATION_CLOSED`), účty jen přes CLI jako dosud |
| `REGISTRATION_CODE=…` | registrace jen s kódem pozvánky (403 `INVALID_CODE`), porovnání v konstantním čase |
| `REGISTER_RATE_LIMIT` | registrací za hodinu z jedné IP (výchozí 5) |

**Pozor při aktualizaci:** výchozí je `REGISTRATION=open`, i v `compose.yaml`. Po nasazení na existující instanci se tedy registrace otevře každému, kdo zná adresu. Kdo chce zůstat u jednoho účtu, nastaví v `.env` vedle `compose.yaml` `REGISTRATION=closed`. **Aktualizace (TS4):** výchozí je nově `closed` (API i compose); otevřít ji musí `REGISTRATION=open` nebo `REGISTRATION_CODE`, viz `docs/reports-TSx/ONWARD-REPORT-TS1-TS5.md`.

- **Heslo:** jen délka (8–200 znaků), žádná pravidla o skladbě. Podle NIST SP 800-63B je dlouhá věta bezpečnější než „Heslo1!“. Formulář požadavek ukazuje předem, ne až v chybě. **Aktualizace (TS4):** server navíc odmítne heslo ze seznamu nejčastějších hesel nebo shodné s e-mailem (400 `WEAK_PASSWORD`).
- **Obsazený e-mail** vrací 409 `EMAIL_TAKEN`. Tím se dá zjistit, že e-mail existuje. U osobní aplikace dávám přednost srozumitelnosti („Přihlaste se, nebo použijte jiný e-mail“) před mlčením. Zneužití brzdí limit registrací na IP.
- **Souběžná registrace** stejného e-mailu: rozhodne unikátní index `users.email`, druhá dostane 409.
- Registrace i přihlášení sdílí `finishSignIn` (`features/auth/session.js`). Uložená offline cache (N7) jiného uživatele se při tom smaže.

### 3.2 Odvolatelné přihlášení

Session je od MVP **šifrovaná cookie bez stavu na serveru**. Server si nic nepamatuje, a proto ji neumí odvolat: po změně hesla by ukradená cookie platila dál 30 dní. S více uživateli to už nejde nechat být.

```js
// apps/api/src/plugins/auth.js
const user = await users.findOne({ _id: userId }, { projection: { sessionVersion: 1 } });
if (!user || (user.sessionVersion ?? 0) !== (request.session.get('sv') ?? 0)) {
  request.session.delete();
  throw new DomainError('UNAUTHORIZED', 'session revoked');
}
```

Cookie nese **verzi přihlášení** (`sv`). Změna hesla i „Odhlásit ostatní zařízení“ zvýší `users.sessionVersion` a aktuálnímu zařízení vydají novou cookie. Ostatní zařízení dostanou 401. Smazaný účet neprojde, protože uživatel neexistuje. Stojí to jeden dotaz na `_id` za požadavek. Cookie z doby před N11 (bez `sv`) platí dál jako verze 0. Změna hesla přes CLI verzi také zvýší, takže obnova zapomenutého hesla odhlásí všechna zařízení. **Aktualizace (TS7):** přihlášení je záznam v kolekci `sessions` a cookie nese jen jeho id; dotaz na `_id` jde do `sessions` místo `users`. Verze přihlášení zůstala jen pro výměnu starších cookie, viz `docs/reports-TSx/ONWARD-REPORT-TS6-TS10.md`.

### 3.3 Účet

| Akce | API | Pozor na |
|---|---|---|
| Změnit heslo | `POST /api/auth/password { currentPassword, newPassword }` | špatné současné heslo = **403 `WRONG_PASSWORD`**, ne 401 (frontend na 401 odhlašuje) |
| Odhlásit ostatní zařízení | `POST /api/auth/sessions/revoke` | toto zařízení zůstane přihlášené |
| Smazat účet | `DELETE /api/auth/account { password }` | jedna transakce přes `projects`, `sections`, `tasks`, `ops` a `users`: buď zmizí vše, nebo nic |

Změna hesla i smazání mají limit pokusů na uživatele (`LOGIN_RATE_LIMIT`, výchozí 10 za 15 min), aby šlo ukradenou session zneužít k hádání hesla co nejméně. Před smazáním stránka nabízí tlačítko **Stáhnout zálohu**, které otevře dialog Import a export (N2). Po smazání se vymaže cache v zařízení a přihlašovací stránka ukáže „Účet byl smazán.“ (stav navigace, protože přihlášení toasty nemá).

### 3.4 Audit oddělení uživatelů

Před otevřením registrace prošel API bezpečnostní audit (subagent, jen čtení): může uživatel B číst nebo měnit data uživatele A?

**Výsledek: nemůže.**
- Každý dotaz filtruje `ownerId`: příkazy, pohledy, hledání, export, koš i Zpět.
- Id z klienta neumí převzít cizí dokument:
  - `insertOne` s cizím `_id` skončí duplicitním klíčem a celá transakce se zruší.
  - Odkaz na cizí oddíl nebo rodiče vrátí stejné 404 jako neexistující id.

Audit ale našel slabiny, které se otevřenou registrací stávají reálnými. Tyto jsem opravil:

| Nález | Oprava |
|---|---|
| **Import mohl zablokovat server všem**: limity se kontrolovaly až po rozboru a CSV s hlubokým zanořením kopírovalo zásobník v O(n²) | limity (nejvýš 20 000 řádků CSV; v JSON 200 projektů, 2 000 oddílů a 5 000 úkolů) se kontrolují před sestavením plánu (CSV hned po rozdělení na řádky, JSON hned po kontrole tvaru), zásobník bez kopírování, oddíly seskupené v `Map`; import má limit 20 za hodinu na uživatele |
| **Limity pokusů neviděly skutečnou IP**: za Caddy měli všichni klienti jednu IP, takže kdokoli mohl zamknout přihlášení cizího e-mailu | `TRUST_PROXY` (v compose `uniquelocal`), takže `request.ip` je skutečný klient |
| **Jedno heslo na mnoho e-mailů** z jedné IP limit „IP + e-mail“ nezachytí | druhý limit jen na IP (`http/attempts.js`, 5 × `LOGIN_RATE_LIMIT`, tedy výchozích 50 pokusů za 15 min; počítadlo je v paměti procesu) |
| **Obří e-mail v klíči limitu** mohl zaplnit paměť | klíč zkrácený na 254 znaků |
| **Hledání s NUL znakem** = 500 | řídicí znaky se v `searchTerms` mění na mezeru; hledání má limit 120 za minutu na uživatele |
| Zápis `undoneAt` bez `ownerId` (bezpečné, ale zbytečně) | doplněno (obrana do hloubky) |

**Pozor na Fastify 5:** `trustProxy: 1` (počet proxy) Fastify 5 záměrně ignoruje, protože počet skoků neověří, kdo je bezprostřední soused. Proto `TRUST_PROXY` přijímá adresy (`uniquelocal` = soukromé sítě Dockeru). Odhalil to test s `X-Forwarded-For`.

## 4. Testy

| Úroveň | Soubor | Co hlídá |
|---|---|---|
| unit | `packages/domain/test/quick-add.test.js` | všechny tvary termínu a priority v obou jazycích, pořadí tokenů, předložky, jen konec textu, prázdný název, neplatná data, přechod roku, stejný den v týdnu |
| unit | `transfer.test.js` | příliš mnoho řádků CSV a oddílů JSON → `TOO_LARGE` hned; 5 000 úrovní zanoření pod 1 s |
| integrační | `apps/api/test/accounts.test.js` | registrace (normalizace e-mailu, prázdné projekty, `EMAIL_TAKEN`, krátké heslo, `closed`, kód pozvánky, limit na IP); oddělení dvou registrovaných uživatelů; změna hesla odhlásí jiné zařízení, toto ne; odhlášení ostatních zařízení; smazání účtu odstraní data jen jeho a e-mail jde použít znovu; cookie smazaného účtu neplatí; limit na IP přes mnoho e-mailů; `TRUST_PROXY` |
| integrační | `views.test.js` | NUL v hledání |
| komponentové | `AddRow.test.jsx` | nápověda, odeslání rozpoznaných polí, „Ponechat v názvu“, vypnuté nastavení |
| komponentové | `Register.test.jsx`, `AccountPage.test.jsx` | odkaz na registraci jen když je otevřená; kontrola polí s nápovědou; kód pozvánky; `EMAIL_TAKEN`; přihlášení po registraci; změna hesla (chyba u pole, toast, vyprázdnění); smazání účtu s heslem; odhlášení ostatních zařízení |
| E2E | `e2e/quick-add.spec.js` | „Zavolat elektrikáři zítra !!“ → úkol se štítky Zítra a Střední, axe s nápovědou |
| E2E | `e2e/accounts.spec.js` | registrace z přihlášení, prázdný začátek, cizí projekt není vidět, změna hesla (staré neplatí), smazání účtu, axe registrace, účtu i dialogu |

`scanA11y` v E2E nově čeká, než doběhne animace otevírání dialogu (`data-entering`). Během animace axe naměřil kontrast barev smíchaných s pozadím, tedy chybu, která na hotové obrazovce není.

## 5. Omezení

- **Bez ověření e-mailu a bez „Zapomněl jsem heslo“:** server neumí posílat e-maily. Zapomenuté heslo obnoví správce přes CLI (`npm run user:create`). Účet jde založit i na cizí e-mail; bez ověření se to poznat nedá.
- **Bez kvót na objem dat:** limity hlídají počet požadavků (import, hledání, přihlášení), ne kolik úkolů si kdo uloží. Pro server s cizími lidmi doporučuji `REGISTRATION_CODE`. **Aktualizace (TS6):** kvóty na projekty, oddíly, úkoly, úkoly v projektu a velikost poznámek (`QUOTA_*`) a limit požadavků na přihlášeného uživatele (`USER_RATE_LIMIT`).
- **Bez sdílení projektů:** „více uživatelů“ znamená oddělené účty, ne společné projekty.
- **Odhlášení** odvolá jen cookie v prohlížeči. Zkopírovanou cookie odvolá až „Odhlásit ostatní zařízení“ nebo změna hesla. **Aktualizace (TS7):** odhlášení smaže záznam přihlášení, kopie cookie pak neplatí; stránka Účet odhlásí i jednotlivé zařízení.
- **Zálohy** (`mongodump`, 14 dní) obsahují data smazaného účtu ještě 14 dní. **Aktualizace (TS5):** lhůtu (`BACKUP_KEEP_DAYS`) teď uživateli uvádí dialog smazání účtu; zálohy jsou šifrované a mají kopii mimo server.
- **Rychlé zadání** nerozpozná termín uprostřed věty ani zkratky dnů. Obojí je záměr, viz 2.1.
- **Import CSV** rychlé zadání nepoužívá: slovní termíny z Todoistu se dál jen ohlásí (viz `ONWARD-REPORT-N1-N2.md`, kap. 6).

## 6. Kudy do kódu

| Soubor | Obsah |
|---|---|
| `packages/domain/src/quick-add.js` | `parseQuickAdd` |
| `apps/web/src/features/project/useQuickParse.js`, `QuickParseHint.jsx` | rozpoznávání v polích a nápověda |
| `apps/api/src/routes/auth.js` | registrace, změna hesla, odvolání přihlášení, smazání účtu, limity |
| `apps/api/src/plugins/auth.js` | `requireUser` s verzí přihlášení, `signIn` |
| `apps/api/src/http/attempts.js` | limit pokusů na IP |
| `apps/api/src/config.js`, `compose.yaml`, `.env.example` | `REGISTRATION`, `REGISTRATION_CODE`, `REGISTER_RATE_LIMIT`, `TRUST_PROXY` (`REGISTER_RATE_LIMIT` a `LOGIN_RATE_LIMIT` předává `compose.yaml` až od kontroly reportů, viz `ONWARD-REPORT-N12-N13.md`) |
| `packages/domain/src/schemas.js` | `registerSchema`, `changePasswordSchema`, `deleteAccountSchema`, `PASSWORD_MIN_LENGTH` |
| `apps/web/src/features/auth/Register.jsx`, `session.js` | registrace, `finishSignIn` / `finishSignOut` |
| `apps/web/src/features/account/AccountPage.jsx` | stránka Účet |
| `packages/domain/src/transfer/*.js` | limity importu před rozborem |
