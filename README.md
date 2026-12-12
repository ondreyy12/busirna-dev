# Bušírna 0.3

Kompletní aktualizace Bušírny se statistikami a grafy. Zachovává všechny hlavní funkce verze 0.2.1 včetně exportu/importu záloh. Databáze se jmenuje `busirna` a zůstává ve verzi schématu 1.

## Instalace
1. **Nejdříve v Bušírně 0.2.1 exportuj JSON zálohu** a ulož ji mimo prohlížeč.
2. Zastav Vite pomocí Ctrl+C, zálohuj původní projektovou složku.
3. Rozbal ZIP a překopíruj jeho obsah přes původní projekt (bez ručních úprav kódu).
4. Spusť `npm.cmd install`, `npm.cmd run build` a `npm.cmd run dev`.
5. Otevři stejnou adresu `http://localhost:5173/` ve stejném prohlížeči, aby se načetla původní IndexedDB.

## Novinky
- Domů: celkový počet tréninků, tréninky za aktuální kalendářní měsíc, počet překonání osobních rekordů a seznam osobních maxim.
- Cviky: kliknutím na cvik se otevře detail s osobním rekordem, poslední váhou, grafem posledních 12 tréninků a historií maxima v jednotlivých trénincích.
- Porovnání maximální váhy se stejným cvikem z předchozího tréninku.
- Graf je vytvořen v CSS, bez další závislosti. Bere jen dokončené série dokončených tréninků.

## Poznámky
- První zaznamenaná maximální váha cviku je výchozí hodnota, ne překonání rekordu. Další vyšší maximum se počítá jako nový rekord.
- Zobrazené datum patří zahájení tréninku.
- XP, achievementy a adaptivní cíle zatím nejsou implementovány.
- PWA ikony pro finální instalaci na iPhone ještě doplníme.
- Import zálohy nahrazuje existující data, neslučuje je.

## Oprava 0.3.1
Na Domů > Statistiky > Osobní maxima jsou nyní tlačítka tmavá a čitelná, bez výchozího bílého pozadí prohlížeče.

## Bušírna 0.4
Gamifikace na Domů: XP, levely, tituly, devět achievementů. Výpočet se odvozuje od dokončených tréninků a sérií, bez změny IndexedDB. Za trénink +50 XP, za překonání osobního rekordu +25 XP a za odemčený odznak +50 XP. Každých 200 XP znamená další level. Rekord se počítá jen při zvýšení maximální váhy oproti předchozímu záznamu stejného cviku. Přepočítává se z historie, takže mazání tréninků upraví XP.

## 0.4.1
Na hlavní obrazovce jsou standardně pouze tři achievementy: poslední odemčené (podle pořadí odznaků v pravidlech), případně doplněné zamčenými. Tlačítko Zobrazit vše rozbalí všechny odznaky a Skrýt je znovu sbalí. Databáze ani XP se nemění.

## Bušírna 0.5: Cíle
- Domů > Moje cíle > Spravovat: vytvoření vlastního cíle pro cvik a váhu, úprava/mazání aktivních cílů, přehled splněných.
- Doporučené cíle: podle historie maximálních dokončených vah, navýšení o 2,5 kg nebo 5 kg při rostoucím trendu posledních tří záznamů, zaokrouhlení na 2,5 kg. **Návrh se uloží až po kliknutí na Přijmout návrh.**
- Splnění cíle se vyhodnocuje automaticky z historie dokončených tréninků, nikoliv podle ručně zaškrtnutého stavu.
- Data se ukládají do existujícího IndexedDB object store `goals` ve schématu verze 1, které existovalo už ve verzi 0.2.1. JSON export/import cíle obsahuje.
- Návrhy jsou pouze motivační, ne doporučení bezpečné zátěže.
- Před aktualizací exportuj JSON zálohu, použij stejný prohlížeč a origin `localhost:5173`.

## Bušírna 0.6: Mobilní ovládání
- Aktivní trénink: přejetí série doleva nebo podržení zobrazí nabídku Duplikovat / Smazat / Zavřít; stejně funguje tlačítko ⋯. Smazání má možnost Zpět jako dříve.
- Historie: rozbal trénink a klikni Upravit. Lze změnit váhu, opakování, dokončení série, přidat nebo odebrat sérii a odebrat cvik. Změny se projeví až po Uložit úpravy; Zrušit zahodí rozpracované změny.
- Potvrzení před smazáním celého dokončeného tréninku, který ovlivňuje i statistiky, XP a cíle.
- Mobilní velikosti ovládacích prvků, číselná klávesnice, safe-area pro spodní navigaci.
- Databázové schéma `busirna` verze 1 beze změny. Zálohování JSON zůstává zachované.

Před instalací: exportuj zálohu v 0.5, zastav Vite, překopíruj obsah ZIP, spusť `npm.cmd install`, `npm.cmd run build`, `npm.cmd run dev`. Otevři stejný localhost origin.

PWA ikony, nasazení přes HTTPS a skutečné testování na iPhonu budou součástí finální fáze 1.0.

## Bušírna 0.7: Redesign
- Kompletní vizuální sjednocení čtyř obrazovek podle původního tmavého fitness návrhu: neonově zelená, fialové XP, nové karty, hierarchie typografie, ikony v navigaci a cvicích.
- Funkce a schéma IndexedDB zůstávají beze změny oproti 0.6.
- Před aktualizací exportuj JSON zálohu, překopíruj celý projekt, spusť `npm.cmd install`, `npm.cmd run build` a `npm.cmd run dev`.
- Finální PWA ikona a HTTPS nasazení až ve fázi 1.0.
