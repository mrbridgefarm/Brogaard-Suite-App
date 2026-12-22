# Brogaard Kalender

[![Version](https://img.shields.io/badge/release-v0.3.4-2563eb?style=flat-square)](https://github.com/mrbridgefarm/Brogaard-Suite-App/releases/latest)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0--only-059669?style=flat-square)](LICENSE)
[![Build Android APK](https://github.com/mrbridgefarm/Brogaard-Suite-App/actions/workflows/build-apk.yml/badge.svg)](https://github.com/mrbridgefarm/Brogaard-Suite-App/actions/workflows/build-apk.yml)

**Brogaard Kalender** (visningsnavn på telefonen: **Kalender**) er en privat, open source Android-kalenderapp med indbygget CalDAV-protokol, designet primært til [**Brogaard Suite**](https://github.com/mrbridgefarm/Brogaard-Suite) med valgfri understøttelse af øvrige CalDAV-tjenester. Appen er bygget på egen **Vue 3 + TypeScript + Pinia + Dexie + Capacitor 8**-motor kombineret med native Android-tjenester i Java til baggrundssynkronisering, påmindelser, gennemsigtige startskærms-widgets og dynamisk dato-ikon.

---

## Skærmbilleder

| CalDAV-login (udbydervælger) | Stor måned (op til 7 aftaler) | Udseende & temaer | Dagsorden-widget & Dato-ikon |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/01-login.jpg" alt="Log ind på Brogaard Kalender med server-udbyder" width="210" /> | <img src="docs/screenshots/02-stor-maaned.jpg" alt="Stor måned i Brogaard Kalender" width="210" /> | <img src="docs/screenshots/03-udseende.jpg" alt="Indstillinger for udseende og tema" width="210" /> | <img src="docs/screenshots/04-widgets.jpg" alt="Dagsorden-widget med start-sluttid og dynamisk dato-ikon" width="210" /> |

---

## Funktioner

### Fleksibel CalDAV-forbindelse & offline-first cache
- **Rullepanel med server-udbydere:** Vælg **Brogaard-Suite** (forbinder automatisk uden indtastning af serveradresse), **Zoho Calendar**, **Google Kalender** eller **Yderligere CalDAV-server** (hvor du selv indtaster en valgfri server-URL til f.eks. Nextcloud, Radicale, SOGo eller Fastmail).
- **Hurtig delta-synkronisering & konflikthåndtering:** Alle kalenderdata gemmes lokalt i en offline IndexedDB-cache. Ved synkronisering hentes kun ændringer via `getctag`, ETag-sammenligning og batchet `calendar-multiget`, med automatisk genforsøg ved `HTTP 412`-ETag-konflikter.
- **Opdatér adgangskode uden gensetup:** Redigér brugernavn, kontonavn eller ny adgangskode direkte på en eksisterende CalDAV-konto under *Indstillinger → Konti & Sync*.
- **Konfigurerbar historik & løbende indlæsning:** Vælg standardperiode (`30 / 60 / 90 / 180 / 365 dage` eller fuld historik). Bladrer du længere tilbage (f.eks. til 2024), hentes ældre år automatisk løbende og caches offline.
- **Sikker dansk teksthåndtering:** Fuld understøttelse af `æøå` og `ÆØÅ` på tværs af XML/ICS-svar og påmindelser.

### Baggrundssynkronisering & notifikationer
- **Android `WorkManager`-baggrundstjeneste:** Synkroniserer automatisk i baggrunden (konfigurerbart interval), selv når appen er lukket, så både widgets og alarmer holdes ajour.
- **Præcise påmindelser med udsættelse (Snooze):** Planlægger native Android-notifikationer (`AlarmManager`) med Android 13+ tilladelsesstyring, **"Udsæt 10 min"**-knap direkte i notifikationen, test-notifikation i Indstillinger og direkte åbning af aftalen ved tryk.

### Kalendervisninger & slank navigation
- **Stor måned (Brogaard Suite-stil):** Fuldskærms-månedskalender med ugenumre, mindre datonumre der følger din valgte skriftstørrelse, automatisk 5/6-ugers højde, **gennemgående spændende bjælker på tværs af dage for flerdages-begivenheder**, op til **7 spor synlige pr. uge** samt fuldt dagsoverblik ved tryk.
- **Slanke bjælker & sidemenu:** Skiftet mellem *Stor måned* og *Kompakt* ligger i hamburger-menuen (`☰`), og både top- og bundlinje er gjort ekstra slanke for maksimal plads til kalendercellerne.
- **Dag & Uge (side om side):** Samtidige aftaler placeres automatisk pænt **ved siden af hinanden** i kolonner i stedet for oven på hinanden, og i *Indstillinger → Generelt* kan du skjule **Uge**-fanen på telefonen og vælge din **standardvisning ved opstart** (`Dagsorden`, `Dag`, `Uge`, `Måned`, `År`).
- **Dagsorden:** Viser både start- og sluttidspunkt (`09:00–10:30`) samt sted for dagens og kommende aftaler.
- **Hurtig redigering, flytning & gentagelser:** Standardinterval på **60 minutter** ved oprettelse, indbygget **analogt ur** til valg af tidspunkt, nye aftaler starter uden påmindelse (`Ingen påmindelse`), alle nye og redigerede aftaler med klokkeslæt oprettes altid i lokal **`Europe/Copenhagen`/`Europe/Berlin`**-tidszone (`VTIMEZONE` + `TZID`, aldrig ren UTC), brugerdefineret **gentagelsesinterval** (f.eks. *Hver 2. uge*), **valgfrie ugedage** og **slutdato (`Gentages til`)**, samt fuldt valg mellem *Kun denne* (`RECURRENCE-ID`), *Denne og fremtidige* eller *Hele serien* ved både redigering og sletning.
- **E-mailinvitationer & RSVP (CalDAV Auto-Scheduling):** Tilføj deltagere via e-mail for automatisk udsendelse af invitationer/opdateringer gennem Brogaard Suite (SOGo) m.fl., samt direkte **Accepter / Måske / Afslå**-knapper på modtagne invitationer.
- **Klikbare adresser & mødelinks:** Steder åbner automatisk i Google Maps, links i beskrivelser er klikbare, og Teams/Zoom/Meet-links fremhæves med en direkte **"Deltag i møde"**-knap.

### Udseende & temaer
- **Hjørneform på aftaler:** Vælg mellem **Skarp**, **Afrundet** og **Rund**.
- **Aftale-stil:** Vælg mellem **Fyldt**, **Tonal**, **Blød** og **Kontur**.
- **Skriftstørrelse:** Tilpas visningen mellem **Lille**, **Normal**, **Stor** og **Ekstra stor** (inkl. datonumre i månedsvisningen).
- **Dæmp tidligere aftaler:** Slå dæmpning til/fra under *Indstillinger → Udseende*, så afsluttede aftaler nedtones automatisk.
- **Brogaard Dark & Dagslys:** Vælg mellem rent mørkt eller lyst tema uden tunge baggrundsbilleder.
- **Dansk & engelsk:** Fuld brugerflade på dansk og engelsk samt indbyggede danske helligdage og `.ics`-import/eksport.

### Dynamisk dato-ikon, opdatering & startskærms-widgets
- **Dynamisk dato-ikon (2 designs):** Vælg under *Indstillinger → Udseende* mellem **Brogaard** (standard Android-ikonomrids i Bridgefarm-Suite stil med dato og 3 prikker) eller **Hvid med ugedag** (hvidt ikon med lokaliseret rød ugedag med store bogstaver som `MAN`/`MON` øverst og stort slankt sort datonummer nederst). Opdateres via `RTC_WAKEUP`-midnatsalarm samt periodisk WorkManager-sync.
- **Indbygget app-opdatering via GitHub:** Appen tjekker automatisk hver 24. time — også i baggrunden via Android `WorkManager`, selv når appen er lukket — og giver en Android-notifikation (*"Ny version klar – tryk for at opdatere"*), der åbner direkte til *Indstillinger → Generelt*, hvor den signerede APK kan hentes med fremdriftslinje og installeres (understøtter både offentlige repos uden login og private repos med valgfrit lokalt GitHub-token).
- **3 native Android-widgets:**
  - **Dagsorden (Agenda):** Månedsheader med `+`-genvej, datonummer over ugedag, start–sluttidspunkt (`09:00–10:30` / *Hele dagen*), fjerner automatisk afsluttede aftaler i dag og viser *"Der er ikke mere i dag."*, standardvisning **7 dage frem** (konfigurerbar 7 / 14 / 30 / 90 dage) og fuld synkronisering af appens hjørneform, aftale-stil og dæmpning.
  - **Måned:** Interaktiv månedskalender med månedspile og hændelsesprikker.
  - **Dato-ikon (1×1):** Live datomærke i Bridgefarm-Suite eller minimalistisk hvid stil.
- **Fuld gennemsigtighed & tema:** Hver widget kan konfigureres individuelt med **System / Mørkt / Lyst** tema og **0–100 % gennemsigtig baggrund**.

---

## Installation (Signeret Android APK & AAB)

1. Gå til [**Releases**](https://github.com/mrbridgefarm/Brogaard-Suite-App/releases) i dette repository.
2. Download den signerede **`Brogaard-Kalender-release.apk`** fra den nyeste release (`v0.3.4`) — fra og med `v0.2.4` kan fremtidige opdateringer hentes og installeres direkte inde i appen under *Indstillinger → Generelt*.
3. Åbn APK-filen på din Android-telefon og tillad installation fra denne kilde, hvis Android spørger.

> **Bemærk ved opgradering fra tidligere `debug`-udgaver:** Hvis du allerede har `Brogaard-Kalender-debug.apk` (`v0.1.x`) installeret på telefonen, skal den afinstalleres **én gang**, før du installerer den signerede `Brogaard-Kalender-release.apk` (da release-nøglen har en anden signatur). Alle fremtidige signerede release-udgaver opdateres direkte oveni uden afinstallation.
>
> Til distribution via Google Play Console medfølger desuden den signerede Android App Bundle **`Brogaard-Kalender-release.aab`** på hver release.

---

## Byg & signering via GitHub Actions

Al typekontrol (`vue-tsc --noEmit`), enhedstest (`vitest run`), web-build (`vite build`), Capacitor-synkronisering (`npx cap sync android`) og Android Gradle-bygning kører automatisk i [`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml) ved hjælp af repositoryets konfigurerede GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`):

- **`push` til `main` / `pull_request`:** Kører hurtig typekontrol (`vue-tsc --noEmit`), Vitest-enhedstests og web-build (`vite build`) helt uden Android-build eller Actions-lagerforbrug (`0 MB`).
- **`push` af versionstag (`v*`, f.eks. `v0.2.3`) eller manuel `workflow_dispatch`:** Synkroniserer Capacitor Android, bygger og signerer alle pakker uden Gradle-cache eller midlertidige Actions-artifakter, og ved tag oprettes automatisk en GitHub Release med `Brogaard-Kalender-release.apk`, `Brogaard-Kalender-release.aab` og `Brogaard-Kalender-debug.apk`.

---

## Licens

Dette projekt er fri open source-software udgivet under **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**. Se [LICENSE](LICENSE) for den fulde licenstekst.
