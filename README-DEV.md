# Bušírna DEV 1.2

Čtyři nové funkce: vlastní plány, zobrazení minulého tréninku cviku, poznámky a rozšířené XP/achievementy.

Databáze `busirna-dev` má verzi 2: původní stores `exercises`, `workouts`, `goals` zůstávají; přibývá `plans`. Záznamy tréninků mají nepovinné `note`. Staré záznamy se zachovají. Záloha nyní zahrnuje i plány, starší zálohy bez plánů lze importovat.

Tento ZIP je zdrojový projekt bez `node_modules`, `dist` a obrázků z `public`. Kopíruj do stávajícího `Busirna - dev` a zachovej složku `public`, `.git` a GitHub Actions workflow. Ostrou Bušírnu neměň.

`npm.cmd run build` před commitem.
