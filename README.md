# MPAdmin · Vyúčtování a pokladna

**Operational accounting · offline settlement · transactional integrity**

[![Open MPAdmin web preview](readme-assets/open-web.svg)](https://michalmachalik.github.io/MPAdmin-Preview/) [![Open Windows client preview](readme-assets/open-windows.svg)](https://michalmachalik.github.io/MPAdmin-Preview/#windows)

[Web preview](https://michalmachalik.github.io/MPAdmin-Preview/) · [Windows 2.0.8 preview](https://michalmachalik.github.io/MPAdmin-Preview/#windows) · [Architecture](#architecture) · [Accounting model](#accounting-model) · [Local development](#local) · [Česky](#cesky)

MPAdmin connects the operational cashbook and the Windows settlement client. At the end of a shift, the cashier reconciles machine readings with counted money and supplementary income and expenses. A settlement recorded offline can later be synchronized so that the manager can review the associated cashbook entries and the next accounting period can begin from the correct closing readings.

This repository contains the **public browser implementation of both interfaces**, with fictional accounting records and a local simulation of synchronization. It is not the PHP production server, the native Windows executable or a live database connection.

## Overview

| Capability | Purpose |
| :--- | :--- |
| Settlement workflow | Record opening/closing counters, counted cash and daily income or expenses. |
| Offline Windows workflow | Preserve pending work and synchronize explicitly when connectivity is restored. |
| Cashbook integration | Derive linked entries from machine types and daily adjustment categories. |
| Concurrency | Detect stale record revisions and prevent conflicting edits from silently replacing newer work. |
| Venue isolation | Filter access and synchronization by venue in the demonstration model. |
| Accounting continuity | Derive subsequent periods from the relevant historical readings. |
| Administration and reporting | Machine registers, spreadsheet import, reporting, cashbook views and export workflows. |

The deterministic starting dataset contains **24 fictional venues, 699 machines, 204 settlements and 1,444 cashbook entries**. A six-machine venue makes arithmetic easy to verify manually; a 500-machine venue exercises the same interface with a larger dataset. These figures describe the demo fixture, not customer data, measured throughput or a production performance benchmark.

## Architecture

### Product context

MPAdmin has to accommodate an existing application, database-driven business logic and a Windows client. Architectural evolution must preserve historical accounting records and operational compatibility.

~~~mermaid
flowchart LR
    W["Windows client 2.x<br/>C# · Windows Forms"] --> L[("Local SQL Server Compact<br/>Pending work")]
    W -->|"HTTPS synchronization"| G["Server gateway"]
    M["Web application<br/>PHP · Zend Framework 1"] --> S["Application / business logic"]
    G --> S
    S --> D[("MySQL<br/>Shared accounting records")]
    O["Legacy Windows 1.x"] -. "Existing direct database access" .-> D
    M --> P["PDF / spreadsheet exports"]
~~~

The legacy direct-database connection is a migration constraint, not a recommended architecture for new clients. The newer HTTPS interface allows the system to evolve without assuming that all older installations have already been replaced.

### Public preview architecture

Both browser views share a versioned, fictional state within the same browser origin. Synchronization exercises the same domain concepts through local transitions; no production PHP gateway or SQL transaction is invoked.

~~~mermaid
flowchart TD
    G["GitHub Pages"] --> W["Web interface"]
    G --> C["Windows-style interface"]
    W --> A["Session and write coordination"]
    C --> A
    A --> M["Domain model<br/>Validation · revision checks"]
    M --> Q["Pending queue"]
    M --> S["Confirmed records"]
    Q -->|"Explicit simulated send"| Y["Venue-scoped synchronization"]
    Y --> S
    S --> B["Cashbook / reports"]
    M --> L[("Versioned browser-local state")]
    B --> E["CSV · XLS · PDF"]
~~~

| Module | Responsibility |
| :--- | :--- |
| [docs/app.js](docs/app.js) | Application coordination, both interfaces, persistence and write handling. |
| [docs/data.js](docs/data.js) | Domain state, monetary parsing, validation, revisions, settlement posting, queue and synchronization. |
| [docs/session.js](docs/session.js) | Demo accounts, session behavior and assigned-venue visibility. |
| [docs/windows-grid.js](docs/windows-grid.js) | Windows-style settlement grid interactions. |
| [docs/management.js](docs/management.js), [docs/administration-tools.js](docs/administration-tools.js) | Administrative workflows. |
| [docs/import-grid.js](docs/import-grid.js) | Spreadsheet input interpretation. |
| [docs/machine-detail.js](docs/machine-detail.js), [docs/web-lists.js](docs/web-lists.js) | Machine and operational detail views. |
| [docs/reports.js](docs/reports.js), [docs/pdf-export.js](docs/pdf-export.js) | Reporting and document exports. |
| [docs/calendar.js](docs/calendar.js), [docs/pagination.js](docs/pagination.js) | Date interaction and bounded list presentation. |

## Accounting model

### Monetary representation

The public JavaScript domain model represents monetary values as safe integers in the smallest currency unit (haléře), not as repeated floating-point currency calculations.

Input validation distinguishes whole-crown machine counters and manually entered machine money from decimal settlement adjustments. Czech decimal commas and decimal points are parsed explicitly. Invalid input is rejected rather than interpreted as zero.

For a machine row, let the opening and closing values be denoted by subscripts start and end:

$$
I = IN_{\mathrm{end}} - IN_{\mathrm{start}}, \qquad
O = OUT_{\mathrm{end}} - OUT_{\mathrm{start}}
$$

$$
M =
\begin{cases}
M_{\mathrm{entered}}, & \text{when counted money is explicitly supplied} \\
I, & \text{otherwise}
\end{cases}
$$

$$
\mathrm{Difference} = M-I,\qquad
\mathrm{Yield} = M-O
$$

For settlement rows and daily adjustment categories:

$$
\mathrm{Remittance} =
\sum_i \mathrm{Yield}_i +
\sum_j \mathrm{Income}_j -
\sum_j \mathrm{Expense}_j
$$

An explicit zero is a meaningful accounting observation. It is not a missing value and must not trigger substitution of the calculated counter amount.

[Reference implementation: parseMoney, rowAmounts, totalsFor](docs/data.js)

### Posting contract

A settlement and its derived cashbook entries have distinct identities. Generated cashbook IDs use the settlement identity plus either the machine type or the adjustment date/category. Editing an unsent settlement replaces its associated derived entries and removes obsolete queued entries rather than appending duplicates.

The domain model preserves separate income and expense amounts for adjustments, groups machine yields by type, and associates postings with their originating settlement. Ordinary, managerial and noncash books are distinct views of accounting activity; the regressions check that they do not inadvertently change operational cash.

### Offline and synchronization semantics

~~~mermaid
sequenceDiagram
    actor Cashier
    participant UI as Windows preview
    participant Model as Local domain model
    participant Queue as Pending records
    participant Book as Confirmed ledger simulation
    Cashier->>UI: Save settlement offline
    UI->>Model: Validate values and expected revision
    Model->>Queue: Store settlement and linked postings
    Note over Queue,Book: Pending work is not yet confirmed
    Cashier->>UI: Restore connection / send venue
    UI->>Model: Synchronize selected venue
    Model->>Model: Validate copied state and revision
    alt All selected records accepted
        Model->>Book: Apply selected records
        Model->>Queue: Remove accepted pending work
    else Conflicting or invalid record
        Model-->>UI: Reject operation, retain original state
    end
~~~

The browser model applies mutations to a cloned state. Synchronization returns the new state only after validation and application of the selected records succeed. A collision in a batch leaves the input state unchanged, including changes processed before the collision in that attempted batch.

The UI rereads persisted state before writes. Where available, the Web Locks API coordinates browser-local writers; the fallback does not provide equivalent cross-tab locking. Record revisions and pending versions independently detect stale edits.

This is an executable local accounting model, not a proof of distributed exactly-once delivery or a guarantee about network failure recovery in the native client. Production authorization, transaction isolation and transport retry semantics require separate server/client verification.

## Reproduce a CZK 107.11 settlement

The following walkthrough follows an actual domain calculation through both preview interfaces.

1. Open the [Windows preview](https://michalmachalik.github.io/MPAdmin-Preview/#windows), select **Spustit** and sign in with the displayed demo account.
2. Select **DEMO – Malá provozovna** and **Pracovat offline**. Create a daily settlement.
3. Increase the first machine's **IN Kon.** closing reading by **100 CZK**. Keep the remaining readings at their opening values.
4. Under **Příjmy a Výdaje**, enter **10,15 CZK** income and **3,04 CZK** expense for **Bar**. Select **Uložit do pokladní knihy**.
5. Select **Obnovit připojení**, then **Odeslat data na Server**. Open the same venue and date in the web cashbook.

| Derived posting | Income | Expense | Net |
| :--- | ---: | ---: | ---: |
| VLT | 100.00 | 0.00 | 100.00 |
| Bar | 10.15 | 3.04 | 7.11 |
| **Total** | **110.15** | **3.04** | **107.11 CZK** |

Send the queue again. The same two linked cashbook entries remain; the settlement is not posted twice.

[Posting implementation](docs/data.js) · [Synchronization regressions](tests/demo.test.js) · [Windows browser scenarios](tools/preview-ui.cjs)

## Consistency and failure model

| Invariant | Preview behavior |
| :--- | :--- |
| Venue scope | Sending one venue leaves other venues' pending records in the queue. |
| Revision consistency | A record opened before another edit or send must be reopened if its revision is no longer current. |
| Queue identity | Saving an existing pending record updates the queued version, rather than adding another copy. |
| Period consistency | Incompatible overlapping machine/adjustment periods are rejected. |
| All-or-nothing modeled batch | A collision in the selected synchronization batch does not partially publish the copied state. |
| Historical continuity | Backdated records and catalog corrections are handled without silently rewriting historical machine rows. |
| Linked records | Changes to an unsent settlement update its derived cashbook entries together. |
| Import validation | Invalid or stale administration forms and imports are rejected without partially changing the catalog. |

The test suite includes explicit cases for duplicate sends, stale revisions, partial-batch rejection, backdated settlements, migration of previously stored demo data and separate accounting books.

### Trust boundaries

The preview uses fictional data and browser-local state. Demo credentials and role filtering demonstrate interaction and access rules; they are not production authentication or a security boundary against a browser owner. Do not enter actual customer, financial, installation or credential data.

A production gateway must independently authorize requests and apply its own database and transport guarantees. Client-side checks are not a substitute for server-side enforcement.

## Technology profile

| Layer | Documented product implementation |
| :--- | :--- |
| Web host | Apache in Docker on Debian 10 |
| Web application | PHP 8.4, Zend Framework 1 (ZF1 Future), jQuery / jQuery UI |
| Shared accounting store | MySQL 5.6, views and stored procedures |
| Web reporting | mPDF and spreadsheet exports |
| Windows 2.0.8 | C#, Windows Forms, .NET Framework 4-compatible runtime |
| Client local store | SQL Server Compact |
| Client/server transport | HTTPS; signed installation and update packages |
| Windows build tooling | .NET SDK, PowerShell, Python |
| Public preview | Static HTML, CSS and native JavaScript ES modules, browser-local state |
| Preview exports | Bundled SheetJS, pdf-lib, fontkit and fonts |

The product profile documents the existing compatibility context. In particular, the legacy database version is not a recommendation to deploy a new system on an unsupported runtime. None of the private production stack is required to run this public preview.

## Verification

The public tests are built around accounting behavior rather than screenshots alone.

| Layer | Coverage |
| :--- | :--- |
| [Model tests](tests/demo.test.js) | Integer currency parsing, explicit zero, linked postings, revision conflicts, queue scope, rejected batches, period boundaries, history and import validation. |
| [Browser regression runner](tools/preview-ui.cjs) | Chromium, Firefox and WebKit; detail views, pagination and input validation, plus Chromium scenarios for Windows workflows, 500 machines, exports, administration and narrow viewports. |
| [Application code](docs/) | Inspectable browser implementation without access to the production database. |

The browser runner starts its own local HTTP server and restricts test requests to that origin. The public suite verifies the preview. PHP/MySQL integration, real gateway behavior and Windows installation/update regression testing belong to the product's separate verification environment.

### Repository layout

~~~text
.
├── docs/                       # Published static application
│   ├── index.html
│   ├── app.js                  # Application coordination
│   ├── data.js                 # Domain model and state transitions
│   ├── session.js              # Demo session and venue rules
│   ├── windows-grid.js         # Windows grid behavior
│   ├── management.js           # Administration
│   ├── import-grid.js          # Spreadsheet input
│   ├── reports.js              # Reporting
│   ├── pdf-export.js           # PDF output
│   └── vendor/                 # Bundled libraries and fonts
├── tests/demo.test.js          # Accounting model regressions
├── tools/preview-ui.cjs        # Multi-browser verification
├── package.json                # Test commands
└── readme-assets/              # Documentation-only graphics
~~~

## Evolution strategy

Compatibility is a release constraint, not a reason to postpone design decisions indefinitely. The existing Windows 1.x client accesses MySQL directly. The database modernization is therefore planned for **2027 at the earliest**, after the last 1.x installation has migrated to 2.x.

The following versions are migration candidates, subject to release availability and compatibility verification. They do not describe the currently deployed system.

| Component | Recorded target |
| :--- | :--- |
| Host / HTTP server | [Debian 13.8](https://www.debian.org/News/2026/20261121) · [Apache 2.4.71](https://httpd.apache.org/download.cgi) |
| Web runtime / framework | [PHP 8.6.0](https://www.php.net/releases/8.6/en.php) · [ZF1 Future 1.28.0](https://github.com/Shardj/zf1-future/releases/tag/release-1.28.0) |
| Database | [MySQL 9.7.4.1 LTS](https://dev.mysql.com/doc/relnotes/mysql/9.7/en/news-9-7-4-1.html) |
| Web UI libraries | [jQuery 4.1.0](https://jquery.com/download/) · [jQuery UI 1.14.2](https://jqueryui.com/download/) |
| Windows runtime | [.NET 11.0.0](https://dotnet.microsoft.com/en-us/download/dotnet/11.0) |
| Local database replacement | [SQLite 3.54.1](https://www.sqlite.org/changes.html), under evaluation |

### Migration acceptance criteria

- The PHP/Zend combination requires a joint compatibility test.
- Database migration must account for the last legacy client and existing stored-procedure semantics.
- Replacing SQL Server Compact must preserve existing and **unsent** settlements, not merely migrate a clean installation.
- Accounting equivalence, linked entries, venue permissions and recovery must be verified before an upgrade is accepted.

The public preview demonstrates relevant domain behavior but does not authorize or certify a production deployment.

<a name="local"></a>

## Local development

Requirements: Python 3 for the static server, Node.js for the test runner and a modern browser.

~~~sh
python -m http.server 8000 --bind 127.0.0.1 --directory docs
~~~

Open the [local web interface](http://127.0.0.1:8000/) or [Windows preview](http://127.0.0.1:8000/#windows).

In a second terminal:

~~~sh
npm test

npm install --no-save --package-lock=false playwright
npx playwright install chromium firefox webkit
npm run test:ui
~~~

The browser runner creates an isolated local server for its own tests. The manually served preview is useful for exploration but is not a prerequisite for that runner. No production credentials, PHP runtime or MySQL server are required.

**Obnovit demo** resets the fictional dataset. Because persistence is browser-local, clearing storage or changing browser origins can also remove demo work.

---

<a name="cesky"></a>

## Česky

MPAdmin propojuje webovou pokladní knihu a Windows aplikaci pro vyúčtování. Pokladní zaznamená stavy automatů, skutečnou hotovost a příjmy či výdaje. Rozpracované vyúčtování může uložit offline a následně odeslat. V pokladní knize musí být dohledatelné, ze kterého vyúčtování jednotlivé částky pocházejí.

Tento veřejný repozitář je interaktivní prohlížečový náhled obou rozhraní se smyšlenými daty. Obsahuje 24 provozoven, 699 automatů, 204 vyúčtování a 1 444 pokladních zápisů. Malá provozovna se šesti automaty slouží pro ruční kontrolu výpočtu; velká s 500 automaty pro kontrolu práce s rozsáhlým formulářem. Nejde o výkonnostní benchmark produkčního systému.

### Klíčové technické principy

| Oblast | Řešení |
| :--- | :--- |
| Peněžní přesnost | Celá čísla v haléřích, explicitní validace vstupů a oddělení celých korun od desetinných částek. |
| Význam nuly | Ručně zadaná nula není prázdná hodnota a nesmí být nahrazena vypočteným odečtem. |
| Offline fronta | Uložené, dosud neodeslané záznamy jsou oddělené od potvrzeného stavu. |
| Identita zápisů | Odvozené položky pokladní knihy mají stabilní vazbu na vyúčtování; opakované odeslání nesmí vytvářet duplicity. |
| Souběh | Revize záznamu a verze čekající úpravy odhalují zastaralý formulář. |
| Izolace provozovny | Odeslání vybrané provozovny ponechá ostatní čekající záznamy ve frontě. |
| Chybová situace | Konflikt při simulované dávce nezanechá napůl upravený vstupní stav. |

Přesný výpočet je popsán v [účetním modelu](#accounting-model) a implementován v [docs/data.js](docs/data.js).

### Ověřitelný scénář: 107,11 Kč

1. Ve [Windows náhledu](https://michalmachalik.github.io/MPAdmin-Preview/#windows) spusťte aplikaci, vyberte demo účet, malou provozovnu a práci offline.
2. U prvního automatu zvyšte IN Kon. o 100 Kč. V části Příjmy a Výdaje zadejte Bar: příjem 10,15 Kč, výdaj 3,04 Kč.
3. Uložte vyúčtování do pokladní knihy, obnovte připojení a odešlete data.
4. Ve [webovém náhledu](https://michalmachalik.github.io/MPAdmin-Preview/) otevřete odpovídající provozovnu a datum. Najdete dvě odvozené položky: VLT 100 Kč a Bar 7,11 Kč netto.
5. Odeslání zopakujte. Stejné vyúčtování nesmí vytvořit další duplicitní zápisy.

[Regresní případy](tests/demo.test.js) · [Prohlížečový runner](tools/preview-ui.cjs)

### Architektura a dlouhodobá udržitelnost

Produkt propojuje PHP/Zend web a MySQL databázi s C#/WinForms klientem, který drží lokální práci v SQL Server Compact a v novější generaci komunikuje přes HTTPS. Veřejný náhled používá JavaScript a simuluje společný datový stav pouze v prohlížeči; není připojen k produkčnímu serveru.

Modernizace se řídí zachováním účetních dat, kompatibility a neodeslané práce. Zejména přímý přístup původního klienta 1.x k databázi omezuje bezpečný termín databázového upgradu. [Roadmap](#evolution-strategy) odděluje plánované verze od skutečné implementace.

Testy náhledu pokrývají výpočty, souběžné úpravy, opakované odesílání, historii, importy a různé prohlížeče. Neprokazují produkční transakční izolaci, distribuované doručení právě jednou ani bezpečnost serveru. Místní role a demo účty nejsou produkčním mechanismem autentizace. [Místní spuštění](#local).

## License / Licence

All rights reserved. The public previews are available for evaluation under [LICENSE](LICENSE). Third-party libraries and fonts retain their respective terms: [bundled components](docs/vendor/).

Všechna práva vyhrazena. Veřejné ukázky jsou k dispozici k vyzkoušení v rozsahu licence. Používejte pouze fiktivní údaje.

---

**MPAdmin · Vyúčtování a pokladna** · [Web](https://michalmachalik.github.io/MPAdmin-Preview/) · [Windows 2.0.8](https://michalmachalik.github.io/MPAdmin-Preview/#windows)
