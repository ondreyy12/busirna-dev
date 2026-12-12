# Bušírna DEV 1.1

Úpravy osmi požadavků UX. Databázové schéma zachováno (verze 1, stores exercises/workouts/goals); DEV používá oddělenou databázi `busirna-dev`.

**Nasazení:** Zkopíruj soubory z tohoto balíčku do existujícího projektu `busirna-dev`, nepřepisuj složku `public` ani ikony, které již fungují. Balíček neobsahuje kompletní `public`.

`npm.cmd install` a `npm.cmd run build`, pak commit a push pouze do `busirna-dev`.

**Čísla:** Pole lze vymazat při psaní, ale při opuštění neplatné hodnoty se vrátí původní číslo. Dokončená série s nulovou vahou nebo opakováním blokuje dokončení tréninku.
