# Bušírna DEV

Testovací verze pro GitHub Pages `/busirna-dev/`.

## Instalace a test

```powershell
npm install
npm run build
npm run dev
```

Nasazujte pouze do repository `busirna-dev`. Ostrý projekt neměňte.

## Důležité

- Databáze má stejné schéma (verze 1, stores `exercises`, `workouts`, `goals`), ale oddělený název `busirna-dev`, aby DEV a PROD na stejné doméně GitHub Pages nesdílely data.
- Původní DEV záznamy z databáze `busirna` se automaticky nepřenášejí.
- Všechny funkční komponenty jsou převzaty ze souboru `busirna-source.txt`.
- Ikony jsou nové oranžové varianty; v balíčku je 7 dostupných obrázků cviků; ostatní obrázky `public/exercises/*.webp` zkopíruj z existujícího projektu. Při aktualizaci zachovej existující složku `public/exercises`.
- Visual in this file was generated with Microsoft Copilot. (Oranžová ikona je vytvořena jako vektorová grafika v tomto balíčku.)
