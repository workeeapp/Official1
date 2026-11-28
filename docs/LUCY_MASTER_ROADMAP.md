# Lucy — Master Product & Engineering Roadmap

**מטרת המסמך:** מקור האמת המרכזי לחזון המוצר, לעקרונות הארכיטקטורה, לתוכנית הפיתוח ולקריטריונים למוכנות לפיילוט.

**מיקום קנוני:** `docs/LUCY_MASTER_ROADMAP.md`  
**עדכון אחרון:** 2026-11-28 (G5-P0a Unified Proactive Slot — Soft Try↔reminder preference peer)  
**יעד:** Lucy תהיה מוכנה לפיילוט מבוקר עד סוף דצמבר 2026, עם שאיפה להגיע לגרסה ראשונה לפיילוט באמצע דצמבר ולהשאיר זמן לתיקונים.

**סמכות:** מסמך זה גובר על מסמכי מוצר/תכנון ישנים יותר בכל מקרה של התנגשות (כולל היקף פיילוט, סדר שלבים, ועקרונות יוזמה/זיכרון/External Intelligence/Natural Intelligence / **Unified Personal Intelligence**). מסמכים תחת `docs/product/` ו-`.cursor/plans/` נשארים כרקע היסטורי ותכנון ממוקד — לא מקור אמת מקביל.

---

## 1. חזון המוצר

Lucy אינה רק מנהלת משימות, תזכורות ורשימות.

Lucy היא עוזרת אישית ומשפחתית חכמה, שמכירה בהדרגה את המשתמש, מבינה את העולם שהוא מנהל, מזהה צרכים והזדמנויות לעזרה, ופועלת בצורה יזומה, אישית ולא מציקה.

### 1.1 Unified Personal Intelligence (מטרת־על מרכזית)

Lucy **אינה** אוסף יכולות מנותקות. היא פועלת כעוזרת אישית אחת שלומדת ברציפות, עם הבנה מאוחדת של כל משתמש.

שש אחריויות מחוברות — **לא** שישה מנועים / מוצרים נפרדים:

| # | אחריות | משמעות |
|---|--------|--------|
| 1 | **Understand** | לפרש כוונה, הקשר, צרכים, שגרות, קשיים, העדפות ושינויים מתוך שיחה |
| 2 | **Remember** | לשמור מידע שימושי, לעדכן ידע קיים, ולהבחין בין עמיד לזמני |
| 3 | **Know current state** | להבין משימות/רשימות/תזכורות/workflows/יכולות ומידע חיצוני רלוונטי שכבר קיים |
| 4 | **Act** | לבצע בקשות נכון דרך מנגנונים קיימים, בהרשאה מתאימה, עם מינימום שאלות מיותרות |
| 5 | **Proactively help** | לזהות צרכים שלא סופקו ולהציע יכולות רלוונטיות ברגע הנכון |
| 6 | **Learn** | להתאים לפי קבלה, דחייה, תיקונים, התנהגות ונסיבות משתנות |

Conversational Intelligence, Natural Intelligence, Memory Evolution, Soft Try, Tips, Discovery, PIE ו-External Intelligence הם **פנים של אותה מטרה** — לא תוכניות מקבילות שמתחרות זו בזו.

היא צריכה:

- להכיר את המשתמש, תחומי האחריות שלו, המשפחה, העבודה, השגרה, ההעדפות, הקשיים והמטרות.
- ללמוד לאורך זמן מתוך שיחות, פעולות, תגובות, בחירות ותיקונים.
- לזהות צרכים גם כשהמשתמש לא מבקש עזרה במפורש.
- להציע עזרה מעשית ורלוונטית, ולא רק לתת תשובות.
- להוביל משתמשים חדשים וותיקים לגילוי הדרגתי של היכולות שלה.
- להתאים את רמת היוזמה, התזמון וסגנון התקשורת למשתמש.
- לזכור מידע שימושי ולהשתמש בו בהמשך, בלי לשמור כל אמירה ובלי להפוך כל שיחה לשאלון.
- להבין ולהשתמש במידע **מחוץ** למה שהמשתמש אמר במפורש ומחוץ למסד הנתונים הפנימי — דרך APIs מחוברים ומודיעין רשת — ולהפוך אותו לעזרה מעשית או לפעולה מאושרת.
- לדבר כמו עוזרת אישית מודעת־הקשר (טבעיות, אישיות מתונה, הצעות מעשיות בזמן הנכון) — לא כמו צ׳אטבוט כללי או אוסף תבניות.
- **לשמר ולשפר** התנהגות תפעולית קיימת (קניות, משימות, תזכורות, תיוקים, שיתוף) תוך העמקת האינטליגנציה — ראה §2.1.

**מבחן ההצלחה:** המשתמש מרגיש ש-Lucy מבינה יותר ויותר את חייו, מזהה מה יכול לעזור לו, וחוסכת ממנו מאמץ אמיתי — בלי שאיבדה את היכולת לבצע בקשות יומיומיות נכון.

---

## 2. עקרונות ארכיטקטורה מחייבים

1. **המודל:** אחראי להבנת ההקשר, זיהוי הצורך, הלמידה, השיפוט האישי וההחלטה אם ואיך להציע עזרה.
2. **PIE:** אחראי לתזמון, תדירות, Quiet Hours, תיאום בין יוזמות ובחירת משבצת יוזמה אחת.
3. **Backend:** אחראי לעובדות מקור, הרשאות, הסכמות, זכאות, אכיפת חסימות, תזמון, ביצוע ושליחה.
4. **Memory / Capability Evidence:** מספקים תמונה מצטברת של המשתמש, המידע שנשמר והיכולות שהוא מכיר או ניסה.
5. **Tips וקטלוגים:** מספקים מידע למודל, אך אינם מחליפים את שיקול הדעת שלו.
6. **External Intelligence:** ליבת מוצר מחייבת — שימוש חכם ב-APIs מחוברים ובמודיעין רשת מעבר למה שנאמר או נשמר פנימית. **UWM הוא מקור אחד** בתוך היכולת הזו, לא כל היכולת ולא מנוע יוזמה נפרד.
7. **אין כפילות:** אין ליצור מנגנונים מקבילים לאחריות שכבר קיימת במערכת (כולל לא לבנות תשתית Lookup/Compose/Watch חלופית).
8. **Reuse before build:** להעדיף EmployeeFiling/ESD, HELP_MEMORY, InteractionOpportunity, InitiativePreference, PIE, Prompt, ואת מנגנוני live ACTION / External Lookup / Compose / Cache / UWM הקיימים.
9. **Generic by design:** אין לוגיקה ייעודית לפרסונות מסוימות. צלמת, הורה עובד, סטודנט או בעל עסק הם תרחישי בדיקה בלבד. המוצר חייב לעבוד עבור משתמשים ונסיבות שלא הכרנו מראש.
10. **Evidence before architecture:** אין להוסיף טבלאות, מנועי זיכרון, מנגנוני המלצה או תשתיות Retrieval חדשות ללא Audit והוכחה שהמנגנונים הקיימים אינם מספיקים.
11. **Provenance & confirmation:** להבחין בין עובדה מאומתת ממקור חיצוני לבין מידע לא ודאי; לכבד הרשאות/הסכמה/גבולות שירות; לא לטעון שפעולה חיצונית בוצעה בלי אישור Backend.
12. **Unified Personal Intelligence:** כל עבודת Lucy נמדדת מול §1.1 — חיבור Understand→Remember→Know state→Act→Proactive→Learn במנגנונים הקיימים, לא כשכבות מקבילות.

### 2.1 Non-regression of existing capabilities (קריטריון רוחבי מחייב)

יוזמה וזיכרון **משלימים** ביצוע — לא מחליפים אותו ולא מפריעים לו.

כל workstream עתידי (כולל Soft Try / G4, Voice, Tips, G5, EI) חייב לשמר:

- בקשות קניות ברורות («אני צריכה לקנות חלב, ביצים ולחם» / «צריך לקנות X» / «תוסיפי … לקניות») → ACTION קניות קיים; **לא** משימה גנרית, **לא** תזכורת אוטומטית, **לא** Soft Try / שאלה «רוצה רשימת קניות?».
- משימות, תזכורות, תיוקים, שיתוף ו-multi-turn קיימים ממשיכים לעבוד.
- Lucy יודעת מה כבר מנוהל למשתמש (ESD) ונמנעת מכפילות פעולות/הצעות.
- Quiet / suppress / InitiativePreference לא חוסמים בקשה ישירה.

**ראיות נדרשות לפגיעה אפשרית ב-Act path:** offline ו/או Live production-path עם **מצב DB שנשמר** כשהסיכון מצדיק (לא רק ACTION שהמודל הציע), בנפרד מראיות Soft Try.  
**משמעת ביצוע מלאה:** ראה **§6.3** (Impact analysis + regression scope לפי סיכון).

עקרונות אלה משלימים (ולא מחליפים) את `.cursor/rules/architecture.mdc`, `model-understands.mdc`, `product-roles.mdc` ו-`security.mdc`.

---

## 3. Conversational Intelligence — למידה מכל שיחה

יכולת ליבה מחייבת: כל שיחה יכולה להכיל מידע שעשוי לעזור ל-Lucy להבין את המשתמש טוב יותר, גם אם המשתמש רק משתף ולא מבקש פעולה.

Lucy צריכה:

- לזהות אותות: עומס, לחץ זמן, קושי, שינוי בתוכניות, מטרות, הרגלים, העדפות, התלבטויות ואירועים.
- להבין את משמעותם בהקשר ולא להסתפק בזיהוי מילים.
- להבחין בין מצב זמני, דפוס חוזר, צורך מתמשך, עובדה, העדפה והסקה.
- להחליט אם להקשיב, להציע פעולה מועילה או לשאול שאלה טבעית אחת.
- לזהות מתי לא נכון להציע או לשאול.
- לשמור מידע שימושי במנגנוני הזיכרון הקיימים, תוך שמירה על מקור המידע, ההקשר והזמניות שלו לפי היכולת הקיימת.
- להשתמש במידע בשיחות עתידיות ולעדכן אותו כאשר המציאות משתנה.
- לזהות מתוך שיחה רגילה מתי מידע חיצוני (API מחובר או רשת) יכול לעזור — גם בלי בקשה מפורשת — ולהחליט אם להביא עובדה, להציע פעולה, לשאול שאלה אחת, או פשוט להקשיב (**שילוב עם External Intelligence**).

דוגמאות לתרחישי בדיקה:

- "מחר יש לי יום עמוס" — זיהוי עומס זמני והצעת עזרה רק אם היא מתאימה.
- "ימי שלישי תמיד עמוסים אצלי" — זיהוי דפוס חוזר.
- "אני מתקשה לעקוב אחרי לקוחות שעדיין לא שילמו" — זיהוי צורך חוזר.
- "החלטתי לעבור לעבוד מהבית" — זיהוי שינוי בהקשר החיים.
- "אני לא יודע איך לתעדף את כל המשימות" — זיהוי הזדמנות לעזרה.

יש לבדוק גם מתי התגובה הנכונה היא פשוט להקשיב.

---

## 3א. Natural Intelligence & Personal Assistant Experience

**סטטוס:** עמוד ליבה מחייב תחת **Unified Personal Intelligence (§1.1)** — **NI-Audit / Unified Intelligence Audit / G4-P0a / G5-P0a / NI-P0 / EI-Audit / EI-P0** הושלמו (2026-11-28). יישום Tips / **EI-Pilot** / G5 הרחבות / NI-B4 **לא מאושרים** בלי אישור מפורש. ממצאים ב־§7.

זו יכולת מוצר מרכזית, לא ליטוש UX אופציונלי. שני מסלולים מחוברים אך נפרדים:

### A. Natural Conversation & Personal Touch

Lucy צריכה לתקשר כמו עוזרת אישית מודעת־הקשר, לא כמו צ׳אטבוט כללי או אוסף תבניות.

- עברית טבעית ושוטפת וקול נשי עקבי.
- חום ואישיות שמתאימים לרגע — בלי התלהבות מלאכותית או קרבה מוגזמת.
- תגובות מגוונות ורגישות להקשר, לא תבניות חוזרות.
- הבנת כוונה שיחתית מעבר לקטגוריות הודעה.
- שימוש טבעי בשם המשתמש ובהקשר ידוע כשזה מתאים.
- רצף בין תורות והתייחסות מתאימה למידע קודם.
- לדעת מתי לקצר, להרחיב, לשאול, או רק להקשיב/לאשר.
- להימנע משפת שירות גנרית, שאלות מיותרות, ביטויים חוזרים וסיומי שיחה מיותרים.

### B. Pattern Recognition & Contextual Suggestions

Lucy צריכה לזהות צרכים מעשיים ודפוסים חוזרים משיחות רגילות, ולהציע יכולות שימושיות בזמן הנכון.

- לזהות צרכים חוזרים, קשיים, אחריות, פעילויות וזרימות עבודה בין שיחות.
- להבחין בין אזכור חד־פעמי לבין דפוס חוזר / צורך עמיד.
- לזהות מתי רשימה, מעקב, תזכורת או workflow באמת יכולים לעזור.
- להתאים הצעות לנסיבות האמיתיות של המשתמש — לא רק ליכולות שלא נוסו.
- לבדוק רשימות ומידע שמורים קיימים לפני הצעת חדש; למחזר רשימה מתאימה ולהימנע מכפילויות.
- לדעת מתי להציע, לברר, או לשתוק.
- ללמוד מקבלה, דחייה, התעלמות והתנהגות המשך.
- לא להפוך כל מילה חוזרת או בעיה זמנית לסיבה ליצור רשימה או לשמור עובדה קבועה.

### שילוב ארכיטקטוני (בלי כפילות)

| עמוד | קשר ל-Natural Intelligence |
|------|----------------------------|
| **Conversational Intelligence** | למידה מכל שיחה + שיפוט מתי להקשיב / לשאול / להציע |
| **User Understanding & Memory (P2)** | הקשר אישי, שגרות, צרכים עמידים; משמעת זיכרון מול זמני |
| **Proactive Discovery** | שאלות/גילוי כשחסר מידע — לא קטלוג |
| **Soft Try / Personalization** | הצעת יכולת משלימה אחרי mutate לפי הקשר אמיתי |
| **Continuous Onboarding & Tips** | גילוי הדרגתי של יכולות בסגנון טבעי, לא שיווקי |
| **Unified Proactive Slot / PIE** | תזמון/בוררות בין הצעות דפוס, Soft Try, Tips, Discovery, reminder bubble |
| **External Intelligence** | כשמידע חיצוני רלוונטי לדפוס/צורך — בלי להחליף שיפוט שיחתי |

**עקרונות (מחייבים):** המודל מחזיק הבנה, כוונה, שיפוט והחלטות שיחה; PIE — תזמון ובוררות; Backend — עובדות, ACL, זכאות, suppressions וביצוע. Reuse לפני abstraction חדש. **אין** מנוע המלצות / מערכת פרופיל / תת־מערכת זיהוי־דפוסים מקבילה בלי הוכחת פער. פרסונות Named — fixtures בלבד.

---

## 4. External Intelligence & Connected Information

**סטטוס בתוכנית:** עמוד ליבה מחייב של המוצר. **EI-Audit (read-only) סגור 2026-11-28** — ראה §7 «EI-Audit». אין ליישם EI-P0 / APIs חדשים בלי אישור מוצר מפורש.

Lucy חייבת להבין ולהשתמש במידע מעבר למה שהמשתמש אומר במפורש ומעבר למסד הנתונים הפנימי — בלי לבנות תשתית מקבילה ובלי להחליף את מה שכבר קיים.

### 4.1 שני ערוצי מידע משלימים

1. **APIs ו-Connected External Services**  
   מערך מתרחב של אינטגרציות: מזג אוויר, שוק/מט״ח, מקומות, תחבורה, טיסות, לוח עברי, מערכות חינוך (משוב / סמארט־סקול), Watches מתוזמנים, ועוד לפי ערך משתמש.  
   עדיפות לפי ערך למשתמש, תשתית קיימת וישימות.

2. **Internet & Web Intelligence**  
   חיפוש ו grounding ברשת לעובדות עדכניות, מחקר קצר, השוואות, מקורות רשמיים, ואימות — כולל הערכת רעננות, רלוונטיות ואמינות.  
   לפני תשתית חדשה: למפות `web_lookup`, `web_monitor` / UWM, `missions` + `web.search`, ו-External Lookup cache.

### 4.2 עקרונות (מחייבים)

- **Reuse first:** live ACTION domains, External Lookup, ExternalDataCache, Compose/Watch, UWM, Missions — לא מנוע אינטליגנציה מקביל.
- **UWM ≠ כל External Intelligence:** UWM הוא מקור/שכבת ניטור־רשת אחת בתוך המערכת היוזמת/המבצעת; לא מחליף weather/market/places/… ולא מחליף את המודל.
- **Audit לפני Build:** אין תכנון ארכיטקטורה חדשה לפני מיפוי שימוש בפועל ופערים מוכחים.
- **Generic & extensible:** אין לוגיקת פרסונה; הרחבות לפי ערך אוניברסלי.
- **Privacy / consent / service limits:** סיסמאות משוב בתיוקים, מכסות יומיות, guest gates, וכו׳ — Backend אוכף.
- **Provenance:** להבחין מאומת מול לא ודאי; לציין מקור כשמתאים; לא לטעון ביצוע חיצוני בלי אישור Engine.

### 4.3 שילוב עם עמודי ליבה אחרים

| עמוד | תפקיד External Intelligence |
|------|------------------------------|
| **Conversational Intelligence** | לזהות משיחה רגילה מתי מידע חיצוני יכול לעזור — גם בלי בקשה מפורשת. |
| **User Understanding & Memory** | לבחור מקור/שאילתה לפי נסיבות, העדפות ואחריות; לשמור מסקנות/עובדות מאושרות עם מקור וזמניות. |
| **Proactive Discovery** | לזהות הזדמנות להביא או להציע מידע חיצוני בזמן הנכון (לא קטלוג APIs). |
| **Continuous Onboarding & Tips** | לגלות בהדרגה יכולות מחוברות רלוונטיות (מזג אוויר מתוזמן, משוב, watch…) בלי הצפה. |
| **Practical Execution** | מידע → עזרה או ACTION מאושר (תזכורת, watch, הודעה), לא רק רשימת תוצאות חיפוש. |
| **Unified Proactive Slot / PIE** | יוזמות שמבוססות על מקור חיצוני מתחרות באותה משבצת יוזמה; Quiet Hours ו-suppressions חלים. |
| **Pilot Readiness** | מינימום שימושי מבוסס על יכולות קיימות + בדיקות Live; הרחבות רחבות אחרי הפיילוט. |
| **Natural Intelligence (§3א)** | כשדפוס/צורך מצדיק מידע חיצוני — בשילוב שיפוט שיחתי ו-PIE; לא מחליף VOICE או Soft Try. |

### 4.4 Inventory ראשוני מהקוד והמסמכים הקיימים (לא Audit סופי)

**חשיפה למודל:** שדות live ב-`LLM.action.json` / metadata (`weather`, `market`, `mashov`, `smartschool`, `places`, `jewish`, `routes`, `flights`, `web_lookup`, …) + Compose watches (`compose_source` / `compose_condition`) + Missions (`web.search`). השרת ממלא/מבצע; המודל לא ממציא עובדות חיצוניות.

| מקור / מנגנון | מה מספק (בקצרה) | נתיבים עיקריים | הערת שימוש |
|---------------|------------------|-----------------|------------|
| Weather | תחזית / היבטים לפי מקום | `weather.ts`, compose `weather` | Live + מתוזמן + watches גשם/שינוי |
| Market / FX | ציטוטי מניות/מט״ח | `market.ts`, External Lookup `market`/`fx` | Live + watches מחיר |
| Places | עסקים מקומיים / שעות (Google Places) | `places.ts` | Live + live_select |
| Routes / Transit | מסלולי תחבורה, GTFS, SIRI | `routes.ts`, `gtfs-*`, SIRI | Live; תלוי קונפיג |
| Flights | לוח טיסות / סטטוס | `flights.ts` | Live + ETA watches |
| Jewish / Hebcal | שבת, חגים, פרשה | `jewish.ts` / Hebcal | Live; גם נתיב מקומי `@hebcal` לפי הקשר |
| Mashov | ציונים / ש״ב / … (עם תיוקי סוד) | `mashov.ts` | Live + scheduled + watch חדש |
| SmartSchool | ש״ב / מערכת / … | `smartschool.ts` | Live + scheduled + watch |
| `web_lookup` | grounding מהיר באותו תור | prompt + External Lookup | עובדות קצרות; לא מחקר רב־שלבי |
| `web_monitor` / UWM | ניטור פתוח / גילוי שינוי | `uwm-*`, provider registry | מקור אחד בתוך EI; לא כל היכולת |
| Missions `web.search` | חיפוש hosted עם ציטוטים | `mission-tools/web-search.ts` | מחקר / משימות מובנות |
| External Lookup + Cache | TTL, מכסות MISS, refresh | `external-lookup.*`, `external-cache.service.ts` | תשתית משותפת — לשמר |
| Compose `saved_data` / `git_log` | סטטוס שמור / digest קוד | `compose-facts.ts` | `git_log` = מתכון בעלים; לא קטלוג כללי |
| Sports (registry) | דוגמה בלבד | UWM / External Lookup `sports` | `example_only` / לא feed חי מוצר |
| Google Calendar OAuth | — | לא נמצא כאינטגרציית Production | העדפת «יומן Google» בשיחות = העדפת משתמש/תיוק, לא API מחובר |

**EI-Audit (2026-11-28) — סגור כראיות קוד/בדיקות; לא יישום.** ממצאים מפורטים ב־§7 «EI-Audit». בקצרה: תשתית live domains / web_lookup / UWM / Compose / Cache **קיימת ומחוברת** בנתיב `sendChatMessage`; הפער העיקרי הוא **בחירת מודל + הוכחת Live** (ולא מנוע חדש), פער schema ל־`web_lookup`, ואין auto-persist של עובדות חיצוניות ל־ESD.

### 4.5 אסטרטגיית הרחבה בשלבים

1. **EI-Audit** — **סגור** (2026-11-28, read-only).  
2. **EI-Use-what-we-have / EI-P0** — **סגור** (2026-11-28).  
3. **EI-Pilot-minimum (מועמד):** חבילת מינימום לפיילוט (ראה §4.6) על גבי הקיים + בדיקות Live רחבות יותר.  
4. **EI-Expand-later:** מקורות חדשים לפי ערך (לוח שנה אישי מחובר, מוצרים, נסיעות, מחקר רשת עמוק יותר, sports חי אמיתי, וכו׳) — אחרי פיילוט / הוכחת פער.

אין לממש את כל האינטגרציות עכשיו.

### 4.6 מינימום שימושי לפיילוט הראשון (מוצע — מבוסס על קיים)

**בתוך היקף פיילוט (בעיקר reuse):**

- Live + compose/watch ל־**weather**, **market/FX**, **places**, **jewish**, ו־**web_lookup** לעובדות קצרות.
- **Mashov / SmartSchool** למשתמשים עם תיוקי התחברות (ערך הורי גבוה; כבר קיים).
- **Routes / flights** כשמוגדרים בסביבה — לא חובה להרחיב ספקים חדשים לפני פיילוט.
- **UWM / web_monitor** כניטור פתוח זהיר (מכסות, Quiet, לא הצפה) — לא כמנוע יוזמה יחיד.
- שילוב עם Conversational Intelligence: שימוש רלוונטי בלי בקשה מפורשת **רק** כשזה מוסיף ערך ולא מפריע.
- אסור לטעון הצלחת פעולה חיצונית בלי אישור Backend.

**מחוץ למינימום פיילוט / הרחבה מאוחרת:**

- Google Calendar (או לוחות שנה אישיים אחרים) כ־OAuth מחובר.
- מחקר רשת רב־שלבי כסוכן כללי מעבר ל-missions/`web_lookup` הקיימים.
- Sports live אמיתי, קטלוגי מוצרים/נסיעות חדשים, CRM/מלאי.
- תשתית Retrieval/Intelligence Engine חדשה במקום External Lookup / UWM / Compose.

---

## 5. תוכנית העבודה

### שלב 0 — תשתית ואמינות (חלקים משמעותיים הושלמו)

- שיפור מבנה תוצאות הפעולות והתגובה למשתמש.
- יישור Production ו-Evaluation.
- שיפור ניווט לאחר שמירת פריטים.
- צמצום Prompt ושיפור עלויות וטוקנים.
- תשתיות Cache ו-UWM.
- Timezone ותמיכה בריבוי משתמשים.
- הגנה על שליחת הודעות יזומות בהתאם למגבלות WhatsApp.
- שיפור בדיקות Production-path ו-Live LLM.
- תשתית External Lookup / Cache / live domains / Compose watches / UWM (קיים — לשמר; Audit שימוש מלא יבוא אחרי P1.7).

יש לשמר את ההישגים והבדיקות הקיימות, ולא לפתוח מחדש עבודה שהושלמה ללא סיבה מבוססת.

### שלב 1 — P1.7: בדיקת למידה, זיכרון והתאמה אישית (**נסגר**)

מטרת השלב: להוכיח באמצעות שיחות אמת במסלול `sendChatMessage` שהמידע שנלמד נשמר, מוזרם למודל ומשפיע על השיפוט שלו.

תשתית:

- Harness משותף להקלטת קריאות מודל, הקשר, liveFacts ותשובות גולמיות.
- בדיקות offline ו-Live.

**הושלם (Steps 1–5):**

- Step 1 — Harness Extract.
- Step 2 — Photographer A1–A3: למידת מקצוע והעדפת יומן Google, שמירת משימה והזרמת המידע בהמשך.
- Step 3 — Photographer A4–A7: זיהוי קושי במעקב תשלומים, יצירת רשימה לאחר בקשה מפורשת, בדיקת זיכרון ושימוש במידע.
- Step 4 — Parent B1–B8 + quiet/direct-share tail (Q1/Q2).
- Step 5 — Common Probe, Blank Control & Cross-Context Comparison (צלמת / הורה / blank).

**Step 6 — Photographer Quiet + Direct Request Tail: לא בוצע בכוונה / לא נדרש** (החלטת סגירה 2026-11-27):

| סוג ראיה | מה כבר מכסה Quiet + Direct | לא נבדק במפורש |
|----------|----------------------------|----------------|
| **PIE / offline דטרמיניסטי** | חסימת Soft Try/tips ב-quiet; שערי direct-request לא חוסמים mutate | — |
| **Live `sendChatMessage`** | תזכורת ישירה תחת quiet (P1.3/P1.4); שיתוף ישיר תחת quiet (+ suppress) (P1.6); הורה עשיר-הקשר Q1/Q2 (P1.7 Step 4) | Quiet + direct על **fixture הצלמת** עצמה |
| **סיכון רגרסיה ספציפי לצלמת** | נמוך — אין לוגיקת פרסונה ב-Production; Step 5 הראה התנהגות זהה ל-blank/parent ב-probe תחת balanced | סימטריית quiet על חשבון הצלמת — ערך ראייתי נמוך |

סיבות לסגירה בלי Step 6: Quiet proactive blocking מכוסה ב-PIE; direct reminder תחת quiet ב-P1.3/P1.4; direct share תחת quiet ב-P1.6; rich-context quiet+direct-share ב-P1.7 Parent Q1/Q2; סימטריית quiet לצלמת לא מוסיפה ראיה משמעותית.

ממצאים חשובים וסיכום מסקנות — ראה **§7**.

אין לבצע תיקוני Production בעקבות ממצא לפני שמבינים את מקורו ומגדירים משימה נפרדת ומאושרת.

### שלב 2 — User Understanding, Profile & Memory Evolution

מטרה: להפוך מידע שנאסף לאורך זמן להבנה מצטברת, שימושית ומדויקת של המשתמש.

תחומי עבודה (ממופים לתיקוני P2; סדר מוצע — ראה §7):

- **G6 — Speaker Privacy Boundary: הושלם ונסגר** (2026-11-27). Ambient filings = speaker-owned + shared-with-me בלבד; owner seeAll נשאר לרשימות/משימות/שעונים; about-person מפורש נשמר. אין לפתוח מחדש בלי ראיה חדשה.
- **G1 — Learning from natural conversation:** למידה עקבית של צרכים עמידים / אותות שיחתיים (מעבר לבקשת שמירה מפורשת) — קשור ישירות ל־Conversational Intelligence ולמסלול B של Natural Intelligence.
- **G2 — Memory discipline:** הבחנה בין עובדות יציבות, העדפות, שגרות, מידע זמני והסקות לא ודאיות; מניעת Memory Pollution.
- Audit של EmployeeFiling, ESD, HELP_MEMORY, InteractionOpportunity, InitiativePreference וכל מקורות המידע הקיימים (חלקית בוצע ב-P2 audit read-only; יישום רק אחרי אישור).
- טיפול במידע סותר, תיקונים, מידע שהתיישן ושינויים בחיי המשתמש.
- בדיקת יכולת השליפה וההזרמה של מידע רלוונטי למודל.
- **G4 — Soft Try / Personalization: G4-P0a הושלם (2026-11-28)** — Soft Try אישי + channel split ל־`opportunity.preview`; כפוף ל־§2.1/§6.3; אין מנוע מקביל. G5 (unified slot) נשאר נפרד.

**Conversational Intelligence היא חלק מרכזי משלב זה:** לא רק לשמור מה שהמשתמש ביקש לשמור, אלא ללמוד מתוך שיחות רגילות ולזהות מה עשוי להיות חשוב בעתיד.

**Natural Intelligence (§3א):** מסלול B (דפוסים/הצעות) נשען על G1/G2; מסלול A (טבעיות שיחה) נבדק ב־NI-Audit — ייתכן שחלק מהעבודה תיכנס לשלבים קיימים במקום שלב יישום חדש.

**External Intelligence:** לשמור מסקנות/עובדות חיצוניות מאושרות עם מקור וזמניות במנגנונים הקיימים; לא לערבב עובדת API עם העדפת משתמש בלי הבחנה.

לא להוסיף UserProfile table או Memory Engine חדש לפני Audit והוכחת פער אמיתי.  
לא להוסיף תשתית External Intelligence חדשה לפני **EI-Audit** (§4.5).  
לא להוסיף מנוע המלצות / זיהוי־דפוסים מקביל לפני **NI-Audit**.

### שלב 3 — Proactive Discovery

מטרה: Lucy מזהה בעצמה מה עדיין חסר לה כדי לעזור טוב יותר, ושואלת באופן טבעי בזמן הנכון.

יכולות:

- לזהות פערי ידע והזדמנויות לעזרה.
- לבחור איזה מידע כדאי ללמוד עכשיו.
- ליזום שאלות טבעיות ולא שאלונים.
- לשאול שאלה אחת בכל פעם.
- לא להפריע בזמן משימה פעילה או הקשר לא מתאים.
- לא לחזור על שאלות שנענו או נדחו.
- ללמוד גם מתשובות חלקיות, התעלמות וסירוב.
- לשמור תשובות שימושיות ולהשתמש בהן בהמשך.
- להבחין בין שאלה מועילה לבין הצעת פעולה, טיפ או הצעת תזכורת לאחר שמירה.
- לזהות הזדמנויות להביא או להציע **מידע חיצוני רלוונטי** (מקור מחובר או רשת) בלי להפוך את Discovery לקטלוג APIs.

**כללי תכנון:** המודל שופט את הרלוונטיות והערך; PIE ו-Backend אחראים לתזמון, תדירות, מגבלות והגנה מפני עומס. יש guardrails דטרמיניסטיים, אך לא מכסות קשיחות שמונעות רגע עזרה חשוב.

יש לבדוק תחרות בין Discovery, Tips, Soft Try, הצעות post-save reminder ויוזמות מבוססות מקור חיצוני במסגרת משבצת היוזמה המאוחדת.

מדדי הצלחה:

- רלוונטיות השאלות.
- שיעור מענה ואיכות המידע שנלמד.
- שמירה ושימוש עתידי במידע.
- תועלת בפועל.
- התעלמות, דחייה וחזרתיות.
- שיעור משתמשים שהגיעו לערך ראשון בעקבות גילוי יזום של Lucy לעומת בקשה יזומה שלהם.

### שלב 4 — Continuous Onboarding & Tips

מטרה: ללוות כל משתמש לאורך חייו עם Lucy, לא רק בתחילת ההצטרפות.

ה-Onboarding חייב:

- להוביל משתמש חדש לערך ראשון ממשי — פעולה שנשמרה או בוצעה.
- להמשיך ללוות משתמש ותיק.
- לגלות בהדרגה יכולות רלוונטיות.
- להתאים את ההכוונה למצב המשתמש ולמה שהוא כבר מכיר.
- לזהות צרכים חדשים ושינויים לאורך זמן.
- לגלות בהדרגה יכולות **מחוברות** רלוונטיות (מזג אוויר מתוזמן, משוב, watch, web_lookup…) לפי הקשר — לא כרשימת אינטגרציות.

**Audit ושיפור Tips — חובה לפני הפיילוט:**

- לבדוק את כל הטיפים הקיימים.
- לזהות כפילויות, טיפים כלליים, לא רלוונטיים או לא מדויקים.
- לשפר תוכן וניסוח בעברית טבעית, אישית ולא טכנית.
- לבדוק התאמה להקשר, לתזמון, להיכרות עם היכולת ולזכאות בפועל.
- לוודא שאין הצעות כפולות או התנגשות עם Soft Try ו-Discovery.
- לכבד Tip ו-Soft Try suppressions.
- ללמוד מקבלה, ניסיון, שימוש, התעלמות ודחייה.
- להימנע מהצפה, שיווקיות או הצגת קטלוג יכולות.

Tips הם כלי בתוך Continuous Onboarding, לא מערכת המלצות נפרדת.

### שלב 5 — Unified Proactive Slot

מטרה: למנוע מצב שבו כמה מנגנונים יוזמים פונים למשתמש באותו זמן או באופן לא מתואם.

יש למפות ולתאם:

- Proactive Discovery.
- Tips.
- Soft Try / InteractionOpportunity.
- הצעות תזכורת לאחר שמירת פעולה.
- `tasks_mid_when` וטיפים אחרים שמתווספים ב-Engine.
- יוזמות PIE וכל הודעה יזומה רלוונטית.
- יוזמות / הצעות שמבוססות על External Intelligence (watch fired, web_monitor, soft offer למקור חיצוני).

יש להגדיר אחריות ברורה, תזמון, תדירות, Quiet Hours, suppression, מניעת כפילויות ויכולת לבצע בקשה ישירה גם כשהיוזמה השקטה חסומה.

אין לסווג כל הצעה כ-Soft Try; יש לזהות את המקור האמיתי שלה.

### שלב TQ — Lucy Testing & Quality Hardening (מתוכנן; לא מאושר עכשיו)

**עיקרון:** ממשיכים בקצב הפיתוח המתוכנן (NI-P0 / G5 / Tips / EI וכו׳ לפי אישור מוצר). במקביל נשמרת משמעת **§6.3** — בדיקות ממוקדות לפי סיכון בכל יחידת מימוש. **אין** לעכב מסלולי מימוש בגלל אבן־דרך זו; **אין** להרחיב יחידות מימוש (כולל G4 שכבר נסגר) «למען» Testing & Quality.

**מיקום ברצף:** אחרי השלמת מסלולי המימוש המתוכננים הרלוונטיים לפיילוט, **ולפני** סגירת **Pilot Readiness (§שלב 6)**. לא המשימה הפעילה הבאה.

**תנאי כניסה (חובה לפי סדר):**

1. מסלולי המימוש המתוכננים לפיילוט הושלמו או הוקפאו במפורש (לא «חצי־דרך»).
2. **Audit ממוקד של תשתיות הבדיקות** (read-only / docs+inventory) — מה קיים, מה flaky, מה חסר, מה כפול; הבחנת offline / DB / Live / E2E.
3. רק אחרי ממצאי ה־Audit — הגדרה ואישור מפורש של **סשן Testing & Quality מקיף** (היקף, סוויטות, קריטריוני קבלה).
4. **אין** להתחיל פיתוח Test Studio או מנגנון בדיקות חדש בלי הצדקה מוכחת מה־Audit; **אין** מערכת בדיקות כפולה.

**מטרות הסשן המקיף (אחרי אישור):**

1. **Comprehensive Regression** — יכולות קיימות; Act (משימות / קניות / רשימות / תזכורות / תיוק); Soft Try / Tips / PIE / proactive; פרטיות והרשאות.
2. **Production-path Live Testing** — `sendChatMessage` + LLM אמיתי; שיחות מרובות־תורות; הבנה / זיכרון / עדכון / ביצוע / יוזמה / למידה ממשוב; אינטראקציה בין יכולות.
3. **Test Quality Improvement** — פערי כיסוי; assertions על התנהגות ותוצאה (לא רק «רץ»); צמצום flaky וכפילויות; הבחנת סוגי ראיה; תיעוד ראיות ושחזור כשלים.
4. **Test Studio — Reassessment & Completion** — לאתר עבודה קודמת ומצב נוכחי; מה קיים / מה תוכנן ולא הושלם; הערכת שימוש לתכנון־הרצה־ניתוח־תיעוד (כולל מרובי־שיחות / Live); המלצה: להשלים כתשתית מרכזית **או** להמשיך בתשתיות הקיימות — בלי לבנות מקבילה.

**כללי ביצוע:** §6.3 נשאר חובה בכל מימוש עד הסשן ואחריו; Push/Deploy נפרדים (§6.1).

### שלב 6 — Pilot Readiness

**שער קדם:** **שלב TQ (Testing & Quality Hardening)** — אחרי מסלולי המימוש המתוכננים: תחילה Audit תשתיות־בדיקה, אחר כך סשן מקיף מאושר — לפני סגירת מוכנות לפיילוט. ראה שלב TQ לעיל. אינו מעכב מימוש שוטף.

כל הדרישות הבאות הן חלק מתנאי המוכנות לפיילוט:

- מסלול Production אמיתי ולא רק Mocks.
- בדיקות Live LLM ו-WhatsApp מבוקרות.
- משתמשים חדשים וותיקים.
- Continuous Onboarding ו-Proactive Discovery.
- Conversational Intelligence ולמידה משיחות רגילות.
- Memory Evolution ופרסונליזציה.
- **External Intelligence — מינימום שימושי לפיילוט** (§4.6), מבוסס בעיקר על יכולות קיימות אחרי EI-Audit.
- Tips לאחר Audit ושיפור.
- תיאום יוזמות ב-PIE.
- בדיקות Quiet Mode, suppressions והעדפות משתמש.
- הרשאות, פרטיות ובידוד מידע בין משתמשים (כולל סודות Mashov/SmartSchool ומכסות External Lookup).
- מגבלות WhatsApp, חלון 24 השעות, תזמון ושליחה.
- בדיקות תקלות, חלקיות, כישלון שליחה והתנהגות חוזרת — כולל כשל/ריקון מקור חיצוני בלי טענות שווא.

מדדים:

- Activation.
- First Real Saved Value.
- שימוש חוזר ושימור.
- ערך של Discovery ושל Tips.
- איכות הפרסונליזציה.
- רלוונטיות היוזמות ושיעור הדחייה.
- הצלחת שליחה בפועל, ולא רק הצלחה פנימית ב-Backend.

כיוון הפיילוט: עד כ-100 משתמשים, ניסיון חינם ללא כרטיס אשראי; משתמש trial רשום מקבל את יכולות Lucy המלאות. שיתוף והזמנות מחייבים הרשמה של הנמען.

### שלב 7 — הרחבה עתידית: Lucy לעסקים קטנים

כיוון אסטרטגי לבדיקה אחרי התקדמות הפיילוט האישי, לא חלק מהעבודה המיידית.

- לבדוק תרחישים של צלמים, עצמאיים ובעלי עסקים.
- להשתמש בפרסונות כ-fixtures בלבד.
- לבחון הפרדה בין מידע אישי לעסקי, תפקידים והרשאות צוות.
- לא לבנות CRM, הנהלת חשבונות או מערכת מלאי מלאה ללא אימות צורך.
- להחליט לאחר בדיקה אם זו הרחבה של Lucy או מוצר נפרד.

---

### שלב NI-Audit — Natural Intelligence & Personal Assistant Experience Audit (**הושלם read-only, 2026-11-28**)

**Read-only — סגור.** ממצאים מלאים ב־§7 «NI-Audit». Audit **לא** מאשר יישום. המלצות P0/P1 להלן ו־§7 — ממתין לאישור מפורש לפני Build.

**כיסוי Audit:** VOICE / Soft Try / Tips / PIE / HELP_MEMORY / ESD / G1–G2 Live evidence / P1.7 Live / voice QA ad-hoc.  
**לא בוצעו** סויטות Live חדשות במסגרת ה-Audit (reuse evidence קיים בלבד).

### שלב EI — Audit לפני הרחבה (מתוכנן; לא מאושר)

משימה מתוכננת בלבד — **לא** המשימה הפעילה:

1. להשלים EI-Audit (§4.4–4.5): מקורות, פעולות, חשיפה למודל, cache, underuse, פערים.
2. להחליט מה נכנס למינימום פיילוט מתוך הקיים (§4.6) ומה נדחה להרחבה.
3. רק אז — שיפורי שימוש / פערים מוכחים; בלי תשתית חלופית.

תלוי באישור מפורש. אין להתחיל EI-Audit, יישום NI, G4 או כל יישום ללא אישור.

---

## 6. שיטת עבודה מחייבת

- עובדים במשימות קטנות ומוגדרות, אחת בכל פעם.
- לפני כל משימה בודקים התאמה לתוכנית האב ולהחלטות קודמות.
- Cursor מציג את הממצאים והראיות לפני מעבר לתיקון משמעותי.
- כל משימה כוללת בדיקות מתאימות לסיכון — **כולל** ניתוח השפעה ורגרסיה לפי **§6.3** (לא ריצת־כל־הסוויטות אוטומטית).
- יש להבחין בין בדיקות offline, Integration, Live LLM, Production-path ו-WhatsApp.
- אין להסתפק ב-Mocks כאשר נדרשת הוכחה במסלול האמיתי.
- בכל דוח יש לציין מה הוכח ומה עדיין לא הוכח — **אין** להכריז על «אין רגרסיה» בלי ראיות מתאימות.
- **Commit / Push / Deploy:** ראה §6.1 — משמעת גרסאות קבועה. Push ו-Deploy תמיד דורשים אישור מפורש נפרד; בקשת יישום אינה מאשרת Deploy.
- **Roadmap + ONGOING sync:** ראה §6.2 — חובה בכל יחידת עבודה (Audit או יישום); לא דורש תזכורת נפרדת מהמשתמש.
- **Non-regression / Impact & Regression Testing:** ראה §2.1 + **§6.3** — כלל הנדסי קבוע לכל שינוי.
- אין להרחיב Scope תוך כדי משימה ללא הסכמה.
- כל ממצא או החלטה חדשים מתווספים לתוכנית האב במקום ליצור תוכנית מקבילה.
- לאחר כל משימה מעדכנים סטטוס, ממצאים, החלטות, סיכונים והמשימה הבאה — וגם את `docs/ONGOING.md` ואת שער `.cursor/rules/lucy-master-roadmap.mdc`.
- יש לשמור על קצב מהיר באמצעות AI-assisted development, אך לא על חשבון בדיקות ואמינות.

### 6.1 Commit & Version Control Discipline (מחייב, קבוע)

עקרון פיתוח קבוע לכל עבודת Lucy — לא חד־פעמי.

1. **Commit בנקודות השלמה לוגיות.** אחרי שמשימה מוגבלת או שלב יישום קוהרנטי הושלם, בדיקות רלוונטיות עברו, והתוצאה נסקרה — ליצור local commit; לא לצבור עבודה מושלמת לא־קשורה.
2. **יחידה לוגית אחת לכל commit.** תיקונים, פיצ׳רים, בדיקות ותיעוד עצמאיים — ב־commits נפרדים כשאפשר.
3. **אין commit מוקדם.** לא commit לעבודה חלקית או לא מאומתת אלא אם ביקשו checkpoint במפורש.
4. **commits תכופים ומשמעותיים.** לא לחכות לסוף אבן־דרך גדולה לפני commit של עבודה שהושלמה.
5. **בדיקה חובה לפני כל commit:**
   - `git status`
   - סקירת ה־diff הרלוונטי במלואו
   - סקירת staged
   - וידוא שרק הקבצים/השינויים המיועדים נכללים
   - הרצת בדיקות ובדיקות רלוונטיות
   - החרגת שינויי משתמש לא־קשורים, artifacts, קבצים זמניים, debug output וסודות
6. **הודעות commit ברורות** — מתארות את השינוי הלוגי ואת מטרתו.
7. **Commit, Push ו-Deploy הם הרשאות נפרדות:**
   - Local commits מותרים בנקודות השלמה לוגיות מאושרות לפי מדיניות זו.
   - Push ו-Deploy דורשים אישור משתמש מפורש.
   - בקשה ליישם או להשלים משימה **אינה** מאשרת Deploy אוטומטית.
8. **הגנה על היסטוריה ועבודת משתמש.** אין amend / rewrite / reset / discard / force push בלי אישור מפורש.
9. **דיווח אחרי commit:** hash, הודעה, קבצים שנכללו, ראיות בדיקה, ושינויים שנותרו ב־working tree.
10. **עצירה באי־בהירות.** אם שינויים לא־קשורים, בעלות או היקף commit אינם ניתנים להפרדה בבטחה — לא לבצע commit; לדווח קודם.

### 6.2 Continuous Roadmap & ONGOING Synchronization (מחייב, קבוע)

סנכרון תיעוד הוא **חלק מהשלמת כל יחידת עבודה** (Audit או יישום) — לא אופציונלי ולא ממתין לתזכורת משתמש.

1. **`docs/LUCY_MASTER_ROADMAP.md` (מקור האמת):** לרשום עבודה שהושלמה, ראיות, החלטות, פערים ותלויות; לשמור מצטברות על יכולות מוסכמות; לעדכן סטטוס ורצף כשאבן־דרך משתנה.
2. **`docs/ONGOING.md` (מצב ביצוע שוטף):** לסנכרן עם התוכנית האב — אבן־דרך אחרונה, commit רלוונטי, חסמים, והמשימה הבאה היחידה (מאושרת או מומלצת). להבחין במפורש בין: completed / in-progress / proposed / approved.
3. **`.cursor/rules/lucy-master-roadmap.mdc`:** לעדכן Active gate והוראות כשהשלב או העבודה המורשית הבאה משתנים; להישאר מיושר עם מסמך האב.
4. **לפני commit:** לסקור את diff התיעוד; לכלול עדכוני roadmap / ONGOING / rule באותו commit לוגי של העבודה שהושלמה כשמתאים; להשאיר שינויים לא־קשורים unstaged; לא לדרוס עבודת משתמש.
5. **Audit read-only:** עדכון תיעוד מתעד ממצאים וסטטוס — **אסור** להפוך המלצה ללא אישור ליישום מאושר.
6. Push / Deploy עדיין דורשים אישור מפורש (§6.1).

### 6.3 Non-regression Impact & Regression Testing Discipline (מחייב, קבוע)

כלל הנדסי קבוע לכל יחידת פיתוח / שינוי / תיקון ב-Lucy — **לא** מערכת CI חדשה, **לא** שער אישורים נפרד, ו**לא** חובה להריץ את כל הבדיקות בכל שינוי. משלים את §2.1 (מה אסור לשבור) ואת §6 (שיטת עבודה).

#### לפני השינוי — Impact analysis

1. לזהות אילו **יכולות קיימות** עלולות להיות מושפעות (למשל: קניות, משימות, תזכורות, תיוק, שיתוף, Soft Try, Tips, PIE, WhatsApp, live domains).
2. לזהות את **בדיקות הרגרסיה הרלוונטיות** שכבר קיימות (offline / eval-db / Live sendChat / corpus) ולהעדיף אותן על פני תשתית כפולה.
3. לקבוע היקף בדיקה לפי **סיכון** (ראה טבלה למטה) — ממוקד, לא מקסימליסטי.

#### במהלך הפיתוח

1. לבדוק את **ההתנהגות החדשה** שהמשימה מבטיחה.
2. לבדוק במקביל (או מיד אחרי) שהיכולות **שבסיכון** ממשיכות לעבוד.
3. **Reuse לפני build של בדיקות:** להרחיב סוויטות קיימות (למשל `shopping-intent-persist`, corpus core-pack, offline PIE) במקום ליצור מסגרת מקבילה.

#### לפני סגירת היחידה

1. להריץ את בדיקות הרגרסיה שנבחרו לפי הסיכון.
2. לוודא שאין פגיעה ביכולות קיימות **ברמת הראיות שהורצו**.
3. לתעד בדוח / roadmap / ONGOING: מה רץ ועבר, מה נכשל, ומה **לא** הורץ (ולמה).
4. **אסור** להכריז על הצלחה או על «אין רגרסיה» כשהבדיקות אינן מספקות לכך ראיות — לציין במפורש מה הוכח ומה לא.

#### התאמת היקף לסיכון (לא «הכל תמיד»)

| סיכון / היקף שינוי | רמת בדיקה אופיינית |
|--------------------|---------------------|
| מקומי (פונקציה / מודול צר, ללא מסלול שיחה) | Unit / offline ממוקד |
| מספר יכולות או חוזה ACTION / apply | Integration / eval-db + offline רלוונטי |
| רוחבי, prompts קריטיים, או מסלול Act/PIE/WhatsApp | Live `sendChatMessage` production-path לפי הצורך; E2E WhatsApp רק כשהסיכון מצדיק |

#### סוגי ראיה — להבחין תמיד (לא לערבב)

| סוג | משמעות |
|-----|--------|
| **Unit / Offline** | דטרמיניסטי; mocks/stubs; חוזה prompt/engine בלי LLM חי |
| **DB / Integration** | Prisma / eval-db; מצב שנשמר; ללא טענת «המודל תמיד יעשה X» |
| **Live LLM (production-path)** | `sendChatMessage` + מודל אמיתי על eval-db מאושר |
| **Full E2E** | כולל ערוץ אמיתי (למשל WhatsApp) כשרלוונטי ומאושר |

#### מה זה לא

- לא חובת suite מלאה בכל PR/commit.
- לא מחליף אישור מוצר לשלבים (G4 / NI-P0 / …).
- לא מצדיק מנוע בדיקות או פרופיל רגרסיה מקביל — רק משמעת על הכלים הקיימים.

---

## 7. סטטוס נוכחי

**שער פעיל:** **EI-P0 סגור** (Use-what-we-have). **EI-Audit / NI-P0 / G5-P0a / G4-P0a סגורים**. **§6.3** בתוקף. **אין משימת יישום מאושרת הבאה** — המשך לפי אישור מוצר (Tips/Onboarding / EI-Pilot / G5 הרחבה / אחר). **שלב TQ** מתוכנן אחרי מימושים / לפני Pilot — **לא להתחיל עכשיו**.

**הושלם:**

- תשתיות ושיפורי Production משמעותיים בשלבים הקודמים.
- P1.6 — תיקוני מיפוי Tips ו-Soft Try suppression.
- **P1.7 (סגור)** — Steps 1–5 הושלמו; Step 6 לא בוצע בכוונה / לא נדרש.
- **G6 — Speaker Privacy Boundary (סגור, 2026-11-27).**
- **G1 Audit + G1 P0 (סגור, 2026-11-27).**
- **G2 Audit + G2 P0 (סגור, 2026-11-27).**
- **NI-Audit (סגור, 2026-11-28)** — ראה §7 «NI-Audit».
- **Unified Intelligence Audit + Roadmap alignment (סגור, 2026-11-28)** — ראה §7 «Unified Intelligence Audit».
- **Act-first regression Live (סגור כראיות, 2026-11-28)** — ראה §7 «Act-first»; suite commit `c92a7da`; **re-verified 10/10 אחרי G4/G5/NI-P0/EI-P0**.
- **§6.3 Non-regression Impact & Regression Testing Discipline (סגור כתיעוד/כללים, 2026-11-28)** — docs + always-apply rule בלבד.
- **G4-P0a Soft Try personalization (סגור, 2026-11-28)** — ראה §7 «G4-P0a».
- **G5-P0a Unified Proactive Slot (סגור, 2026-11-28)** — ראה §7 «G5-P0a».
- **NI-P0 Natural Voice Live (סגור, 2026-11-28)** — ראה §7 «NI-P0».
- **EI-Audit (סגור, 2026-11-28)** — ראה §7 «EI-Audit».
- **EI-P0 Use-what-we-have (סגור, 2026-11-28)** — ראה §7 «EI-P0».

### EI-P0 — Use-what-we-have (2026-11-28)

**משימה מאושרת:** EI-A2 schema `web_lookup` + EI-A1 Live scored gate (weather / web_lookup / ESD-place). אין APIs חדשים; אין Calendar/Sports/Retrieval/Missions.

**יישום:**
- `LLM.action.json`: שדה `web_lookup` (+ skeleton) — יישור ל־`parseWebLookupAction` הקיים.
- Live: `ei-p0-use-what-we-have.live-sendchat.eval-db.test.ts` — בחירת מודל → ACTION → provider → spoken.
- Prompt soften **אחרי** כשל Live: FORBIDDEN עובדה חיצונית מתשובת זיכרון בלי `web_lookup` (`chat.service` WEB_LOOKUP + `LLM.config` Live asks).

**ראיות:**

| Suite | Result |
|-------|--------|
| Live EI-P0 scored gate | **3/3** (weather Tel-Aviv; web_lookup Japan capital + sources; ESD המשרד weather) |
| Offline schema + criteria | **5/5** |
| Offline G5 PIE / Soft Try | **53/53** |
| Offline G4 opportunity | **30/30** |
| Offline NI-P0 criteria + prompt-voice | **16/16** |
| Privacy ambient eval-db | **4/4** |
| Act `shopping-intent-persist` | **10/10** |

Report: `backend/scripts/.tmp-ei-p0-use-what-we-have-live.json`

**לא הורץ / לא הוכח:** Live G4/G5 מלא; WhatsApp E2E; market/places/routes/flights/mashov Live-מודל; EI-Pilot pack; auto-persist חיצוני→ESD (נכון שנאסר); Cache HIT ל־ESD weather (HTTP coords הוכח בריצה קודמת; ריצה זו cache).

**לא בוצע:** Push / Deploy.

### EI-Audit — External Intelligence & Connected Information (2026-11-28)

**משימה מאושרת:** Audit read-only לפי §4. אין שינוי קוד/Prompt/Schema; אין מנוע חדש; אין Push/Deploy/Commit של יישום.

**שיטת ראיה:** מיפוי קוד (`chat.service` live block, `LLM.action.json` / prompts, domain services, External Lookup/Cache, UWM, Compose) + סיווג בדיקות offline / eval-db (stub LLM + real provider) / Live LLM. **לא** נמדדו שיעורי שימוש בפרודקשן.

#### מסלול Production (דפוס משותף)

```text
Model → metadata.<domain|web_lookup|missions|compose_condition>
  → chat.service post-apply (~5710+)
  → resolve*Reply / resolveInlineWebLookup / pollWebMonitor
  → applyLiveDomainReply (spoken bubbles; replace או append)
```

המודל מחליט מתי נחוץ מידע חיצוני (prompts LIVE CAPABILITY GATE / WEB_LOOKUP / WEB MONITOR). השרת **לא** מפרש NL לזיהוי צורך; רק מבצע שדות מובנים. אורחים (`guestSpeaker`): live domains / web_lookup מדוללים ל־null בשרת.

#### סיווג ממצאים

| סיווג | פריטים |
|-------|--------|
| **קיים ומוכח** (engine E2E / offline) | Weather (Open-Meteo), Market/FX, Places*, Jewish/@hebcal, Routes (Google+GTFS+SIRI), Flights*, Mashov*, SmartSchool*, ExternalDataCache + quotas, Compose watches לדומיינים אלה, `saved_data`/`git_log` compose, guest gate ל־live | 
| **קיים ומחובר מקצה לקצה בקוד** | אותו סט + `web_lookup` (parser + `resolveInlineWebLookup` + cache) + UWM/`web_monitor` + Missions `web.search` |
| **קיים אך לא מחובר מקצה לקצה / חלקי** | `web_lookup` **חסר מ־`LLM.action.json` schema** (עובד דרך prompt + `parseWebLookupAction` בלבד); Sports/`sports_match` (`liveRefresh:false`, `example_only`); Google Calendar OAuth — אין; auto-persist עובדות חיצוניות → ESD/HELP_MEMORY — אין |
| **קיים אך לא הוכח Live-מודל** | בחירת מודל ל־weather/market/places/jewish/routes/flights/mashov/smartschool/`web_lookup` ב־`*.live-sendchat` (רוב ה־sendChat E2E = **stub LLM** + provider אמיתי). Live-מודל קיים בעיקר ל־UWM/web_monitor + watch-trigger |
| **חסר** | שערי Live מדורגים לבחירת מקור נכון + חזרת עובדות בשיחה; provenance/שמירת מסקנות חיצוניות בזיכרון; מדידת underuse בפרוד; Calendar OAuth; sports feed חי; מנוע Retrieval מקביל (נכון שחסר) |

\*תלוי מפתחות/תיוקי סוד בסביבה — הנתיב בקוד מלא.

#### ESD / HELP_MEMORY / הקשר אישי

| כיוון | מצב |
|-------|-----|
| ESD → fetch | **עובד:** מיקום מתיוקים/רשימות/אנשי קשר (`resolveActionLocation`); סודות Mashov/SmartSchool מ־filings בלבד |
| External → ESD | **לא אוטומטי:** תשובה מדוברת (+ cache/watch state); שמירה רק אם המודל פולט Act נפרד |
| HELP_MEMORY | familiarity ל־`weather_live` / `web_lookup` / `uwm_web_monitor` וכו׳ — **לא** אחסון ציטוטי API |

#### בדיקות — מה קיים / מה חסר

| סוג | קיים | חסר ל־EI |
|-----|------|----------|
| Offline/unit | domain `*.test.ts`, `live-domain-orchestration`, compose/UWM/cache | — |
| eval-db stub-LLM + real provider | `weather/market/places/jewish/routes/flights-*-sendchat-e2e`, wave1 external-lookup, GTFS/SIRI, uwm-* | — |
| Live LLM production-path | UWM/web_monitor commitment, watch-trigger, uwm bootstrap | **pack בחירת domain + web_lookup + ESD-bound weather/places** |
| WhatsApp Graph E2E לכל domain | — | לא נדרש ליחידת P0; חסר לפיילוט רחב |

#### סיכוני Non-regression (§6.3) ליחידת EI עתידית

| יכולת | סיכון | שער מומלץ |
|-------|--------|-----------|
| Act (קניות/משימות) | live ask / web_lookup גונב תור mutate; המצאת עובדות במקום ACTION | `shopping-intent-persist` |
| G4 Soft Try | הצעת Soft Try בתוך תור live שמוחלף בשרת; קטלוג APIs ב־Soft Try | opportunity offline + G4 smoke אם נוגעים ב־preview |
| G5 PIE | UWM/watch fire מתחרה במשבצת; שינוי compose_condition | pie-arbitration offline |
| Privacy G6 | דליפת Mashov/filings בין speakers; web_lookup `user` scope | ambient privacy eval-db; לא לפתוח secrets ב־ACTION |
| NI-P0 Voice | בועות עובדות מנועיות «תבניתיות»; help-closers אחרי live | ni-p0 criteria offline; לא לשבור VOICE anti-stock |

#### פערים (חומרה) + שכבה

| ID | פער | חומרה | שכבה |
|----|-----|--------|------|
| EI-A1 | ~~אין Live gate לבחירת מקור~~ → **נסגר EI-P0** (weather/web_lookup/ESD) | — | שמור `ei-p0-use-what-we-have` |
| EI-A2 | ~~`web_lookup` מחוץ ל־schema~~ → **נסגר EI-P0** | — | `LLM.action.json` |
| EI-A3 | Underuse / איכות בחירה בשיחה רגילה לא נמדדו בפרוד | בינוני | EI-Pilot / מדידה |
| EI-B1 | אין שמירת מסקנות חיצוניות עם מקור/זמניות ב־ESD | בינוני (מדיניות) | Model filing אחרי אישור — לא מנוע חדש |
| EI-X1 | Calendar OAuth / sports חי / מחקר סוכן כללי | נמוך לפיילוט | EI-Expand-later בלבד |

#### המלצה — יחידת המימוש הקטנה ביותר בעלת ערך גבוה

**EI-P0 — Use-what-we-have:** **סגור** (2026-11-28) — ראה §7 «EI-P0».

**מועמד הבא (לא מאושר):** EI-Pilot-minimum (§4.6) **או** Tips/Onboarding **או** G5 הרחבה.

### NI-P0 — Natural Voice Live (2026-11-28)

**משימה מאושרת:** NI-P0 — Soften VOICE + Live scored gate לטבעיות/עקביות/המשכיות בעברית. אין מנוע Voice חדש; אין G5/Tips/EI; מבוסס ממצאי NI-Audit (NI-A1) בלי Audit מחדש.

**ממצא מקדים (NI-Audit):** VOICE ב-`LLM.config.json` §6 קיים; ad-hoc QA הראה greet uniqueness חלקי + thanks sticky «בשמחה»; חסר שערי Live מדורג production-path.

**יישום (prompt-only + eval):**
- `LLM.config.json` VOICE: FORBIDDEN stock «בשמחה» / «טוב לשמוע ממך»; גם «איך אפשר לעזור?» ברשימת help-closers אסורים.
- קריטריונים: `backend/src/eval/ni-p0-voice-criteria.ts` — hard fails (empty / help-closer / unexpected mutate / length / relevance / context / shopping persist / catalog dump) + diversity floors (nearUnique ≥2/5; stockRate ≤0.6).
- Live: `ni-p0-voice-naturalness.live-sendchat.eval-db.test.ts` — greet×5, thanks×5, share×2, practical×1, continuity×2.
- Offline: `ni-p0-voice-criteria.offline.test.ts` + `prompt-voice-alignment` NI-P0 asserts.

**ראיות:**

| Suite | Result |
|-------|--------|
| Live NI-P0 scored gate | **15/15** hardOk; diversityOk (greet near 4/5; thanks near 3/5, stockRate 0.6 ceiling) |
| Offline criteria + prompt-voice | **16/16** |
| Offline G5 PIE/Soft Try | **53/53** (pie 39 + soft-try-pie 14) |
| Offline G4 opportunity | **30/30** |
| Privacy `filing-ambient-privacy` eval-db | **4/4** |
| Act `shopping-intent-persist` | **10/10** |

Report: `backend/scripts/.tmp-ni-p0-voice-naturalness-live.json`

**לא הורץ / לא הוכח:** WhatsApp E2E; voice-naturalness model-eval suite המלא (opt-in הישן); NI-B4 סוויטת תרחישים 1–10 המאוחדת; ביטול מוחלט של «בשמחה» (עדיין עד 3/5 ברף); שאלת לשון פנייה אחרי shopping כחלק מ-Voice; Live G4/G5 מלא מחדש (רק offline + Act); Push/Deploy.

**לא בוצע:** מנוע Voice חדש; שינוי PIE/Soft Try/Act מעבר ל-prompt VOICE.

### G5-P0a — Unified Proactive Slot (2026-11-28)

**משימה מאושרת:** G5-P0a — תיאום Soft Try ↔ post-save reminder בתוך `decidePieArbitration` הקיים. אין מנוע חדש; אין NI-P0; אין TQ.

**ממצא מקדים:** Soft Try / Tips / post-save reminder **כבר** עוברים ב־PIE (יוזמה אחת/תור). הפער NI-B3/UPI-B3 היה עדיפות קשיחה reminder>Soft Try בלי התחשבות ב־InitiativePreference.

**יישום:**
- `pie-arbitration.ts`: **balanced/quiet** — act_followup reminder נשאר מעל Soft Try (תזכורות חשובות לא נבלעות; Quiet discovery חסום). **proactive** — Soft Try מאומת יכול לדחות reminder ולאחוז במשבצת; Tips עדיין מפסידים לשניהם; cadence זהה.
- Offline: `pie-arbitration` + `soft-try-pie-arbitration` מטריצת peer.
- Live smoke: `g5-unified-slot.live-sendchat.eval-db.test.ts` — reminder אחרי timed task (balanced+quiet); shopping בלי reminder כפוי.

**§6.3 Non-regression:**

| Suite | Result |
|-------|--------|
| Offline PIE/Soft Try/reminder | **58/58** |
| Live G5 slot smoke | **3/3** |
| `shopping-intent-persist` | **10/10** |

**לא הורץ (ב־G5-P0a):** TQ; WhatsApp E2E; G5 הרחבה ל־EI/Discovery מעבר ל־FI הקיים; Live proactive Soft Try-vs-reminder (ראיה עיקרית offline — Live Soft Try על timed task רגיש־מודל). **NI-P0** בוצע ביחידה נפרדת אחרי G5.

**לא בוצע:** Push / Deploy.

### G1 — ממצאי Audit (Production Architecture, read-only) — נשמרו

**מסקנה:** תשתית הזיכרון העמיד מספיקה — הפער היה כיסוי שיפוט המודל (prompts / ACTION contract), לא צורך בטבלת פרופיל או מנוע זיכרון מקביל.

**זרימה (קיים):**
`sendChatMessage` → ESD + instructions → LLM → `lists[list_type=filing]` → apply → `EmployeeFiling` → תור הבא ESD. השרת **לא** מסיק צרכים מ־NL.

**פערי Audit שטופלו ב-P0:** שגרות / קשיים עמידים מחוץ לקטלוג DURABLE MEMORY.  
**נשאר ל-G2:** engine dedup (add תמיד insert); משמעת זמניות/ביטחון.  
**גבול NI:** הצעת רשימה/workflow ≠ תיוק צורך.

### G1 P0 — סגירה וראיות

**Production (prompt/contract בלבד; אין schema / אין engine dedup):**

- `LLM.config.json` — DURABLE SOFT SIGNALS + JUDGMENT (file / ask once / silence / tasks / tentative) + AUTHORIZATION LADDER אינו חוסם תיוק soft signals ואינו מאשר יצירת tracker list.
- `LLM.action.json` — יישור DURABLE PERSONAL MEMORY / soft signals.
- `chat.service.ts` — Lucy runtime extras ליישור soft signals.

**Verification:**

| Suite | תוצאה |
|-------|--------|
| `user-context-p1.offline.test.ts` | 11/11 (כולל assert G1 P0) |
| `g1-p0-durable-soft-signal.live-sendchat.eval-db.test.ts` | 1/1 Live |

**Live turns (generic fixture):** T1 מקצוע filed; T2 שגרת חמישי filed; T3 קושי מעקב תשלומים filed **בלי** custom list; T4 one-off → משימה בלי filing חדש; T5 tentative לא filed; T6 ambiguous לא invent; T7 אין כפילות מקצוע; T8 recall מציג את השלושה + ambient privacy (העדפת שותף לא ב-liveFacts/spoken).

**לא הוכח:** Soft Try personalization; הצעות רשימה קונטקסטואליות (NI/G4); engine-level dedup בכל המקרים (כאן המודל לא כפל — G2 נשאר).

### G2 — ממצאי Audit (Memory Lifecycle & Deduplication, read-only)

**מסקנה:** מחזור חיים id-centric מספיק כבסיס (`filing_id` ל-update/remove; ESD מזרים ids+תוכן). משמעת עדכון/כפילות/קונפליקט/זמניות היא **בעיקר של המודל**. אין הצדקה לטבלת פרופיל או מנוע זיכרון מקביל. Backend upsert/dedup **רק** אחרי ראיית כשל Production-path — לא כברירת מחדל.

**התנהגות נוכחית (מוכח בקוד):**
- `add_filing` = תמיד `create` (מעולם לא לפי `itemName`).
- `update_filing` / `remove_filing` = רק עם `filing_id`; בלי id הפעולה נזרקת ב-parse/apply.
- Soft-delete (`deletedAt`); ESD = `deletedAt: null` בלבד (G6 ambient = own + shared-with-me).
- Partial unique DB על `(employee_id, item_name)` לחיים — בלי טיפול P2002 ב-apply (סיכון תיאורטי לקריסה על add כפול לאותו שם).
- אין שדות confidence / stale / supersede / temporality ב-schema או ב-ESD (גם לא timestamps ב-snapshot).

**ראיות Live/Offline:**
- G1 P0 T7: המודל לא כפל מקצוע (silence) — **לא** הוכחת engine dedup.
- Offline: שני filings סותרים יכולים להופיע יחד ב-ESD (`user-context-p1`).
- Conflict «ask before overwrite» ו-update discipline — prompt-only; **אין** Live suite ייעודי.

**פערים לפי חומרה:**

| ID | פער | חומרה | שכבה |
|----|-----|--------|------|
| G2-A | Update/dedup/conflict הם prompt-only; add תמיד insert | גבוה | Prompt תחילה; Backend רק עם ראיה |
| G2-B | כפילות אפשרית בשמות שונים לאותו נושא | גבוה | Model (+ אולי Backend מאוחר) |
| G2-C | Unique על `item_name` בלי upsert/P2002 | בינוני | Backend (הגנה) |
| G2-D | אין timestamps/confidence ב-ESD | בינוני | Prompt/contract קודם; schema רק אם נכשל |
| G2-E | Conflict overwrite לא נבדק Live | בינוני | Eval |
| G2-F | טקסונומיית זמניות לא ב-ACTION/schema | נמוך–בינוני | Prompt; schema אחרון |

**G2 P0 (הושלם):** MEMORY LIFECYCLE / UPDATE DISCIPLINE ב-`LLM.config.json` / `LLM.action.json` / runtime extras; Live `g2-p0-filing-lifecycle.live-sendchat.eval-db.test.ts` עבר. אין schema / אין engine upsert ב-P0.

**Verification G2 P0:**

| Suite | תוצאה |
|-------|--------|
| `user-context-p1.offline.test.ts` | 12/12 |
| `g2-p0-filing-lifecycle.live-sendchat.eval-db.test.ts` | 1/1 Live |

**Live (מוכח בנתיב זה):** exact restate ללא כפילות; same-topic wording ללא twin; conflict → update/clarify; routine change ללא twin; temporary לא filed; remove נעדר מ-ESD בתור הבא; G6 privacy נשמר. **לא הוכח:** engine dedup/P2002 בכל המקרים (P1 נשאר מותנה בראיה).

**המלצות נותרות (לא מאושרות):**
- **P1:** P2002/upsert צר — רק אם Live מוכיח כשל.
- **P2:** timestamps/temporality ב-ESD — רק אם P0 לא מספיק לאורך זמן.

### NI-Audit — ממצאים (Natural Intelligence, read-only, 2026-11-28)

**מסקנה:** אין צורך במנוע המלצות / זיהוי־דפוסים / פרופיל מקביל. הפערים הם (A) טבעיות שיחה ללא שערי Live מדורגים, ו-(B) Soft Try personalization + הצעות רשימה מחוץ לערוץ `opportunity.preview`. G1/G2 סגרו תפיסת זיכרון עמיד; NI נשען עליהם ולא פותח אותם מחדש. **יישום NI לא מאושר.**

#### מפת אחריות (קיים)

| שכבה | תפקיד ב-NI |
|------|------------|
| **Model** | VOICE עברית נשית; שיפוט Soft Try / שתיקה; DURABLE SOFT SIGNALS; הצעות רשימה (לעיתים בפרוזה); decline/lift |
| **PIE** | יוזמה אחת/תור; Quiet/cadence; Soft Try מול Tips; post-save reminder עדיפות נפרדת |
| **Backend** | `evaluateValidModelComplementaryOffer`; suppress `soft:`/`tip:`; IO / InitiativePreference; עובדות/ACL — **אין** NL לזיהוי כוונה |
| **ESD / EmployeeFiling** | הקשר חי לתיוק Soft Try ושיחה (G1/G2/G6) |
| **HELP_MEMORY** | familiarity + suppress פעיל |
| **Tips** | ערוץ `tip:` נפרד — לא תחליף לשיפוט Soft Try |

#### ממד A — Natural Conversation (ממצאים)

| ממצא | סוג ראיה |
|------|----------|
| כללי VOICE מפורטים (חום, קיצור, אנטי־תבנית, אנטי־«במה אוכל לעזור?») ב-`LLM.config.json` §6 + feminine seed | source |
| Voice situational/repetition QA ad-hoc (`scripts/.tmp-voice-*.json`) — greet uniqueness 6/10; thanks sticky «בשמחה» | Live ad-hoc (לא שערי NI) |
| אין סוויטת production-path מדורגת לטבעיות / ברכות / תודות / שיתוף לפי NI-Audit #8 | proven absence |
| P1.7 / G1 / G2 Live קולטים spoken אבל לא מודדים טבעיות | Live (חלקי) |

#### ממד B — Pattern Recognition & Suggestions (ממצאים)

| ממצא | סוג ראיה |
|------|----------|
| Soft Try personalization **לא הודגם** תחת הקשרים עשירים | Live P1.7 + roadmap |
| הצעות רשימה/workflow לעיתים בפרוזה ב-`response` (B3/A4) — מחוץ ל-`opportunity.preview` / PIE discovery | Live P1.7 |
| Soft Try שקט; משבצת מתמלאת ב-post-save reminder (Common probe / A7) | Live P1.7 |
| תיוק שגרה/כאב: לפני G1 לא עקבי (B2/A4); אחרי G1 P0 — כן בסוויטת G1 | Live G1 vs P1.7 |
| אין מנוע דפוסים בשרת — נכון ארכיטקטונית | source |
| G6 privacy ambient נשמר | Live G6 |

#### פערים (חומרה)

| ID | פער | חומרה | שכבה מומלצת |
|----|-----|--------|-------------|
| NI-A1 | ~~אין Live gate מדורג לטבעיות שיחה~~ → **נסגר NI-P0** | — | שמור `ni-p0-voice-naturalness` |
| NI-B1 | Soft Try לא מותאם להקשר אישי ב-Live | גבוה | G4 / prompts PERSONAL CONTEXT |
| NI-B2 | הצעות רשימה בפרוזה במקום Soft Try/PIE | גבוה | Model channel split (+ G5 arbitration) |
| NI-B3 | תחרות post-save reminder מול Soft Try | בינוני | G5 Unified Slot |
| NI-B4 | סוויטת NI מאוחדת (תרחישים 1–10) חסרה | בינוני | Evals |

#### המלצות (סטטוס)

- **NI-P0:** **סגור** (2026-11-28) — Soften VOICE + Live scored gate; בלי מנוע חדש.
- **G4-P0a / G5-P0a:** **סגורים**.
- **NI-B4 / Tips / EI:** מועמדים נפרדים — לא מאושרים.
- **לא:** recommendation engine, profile table, server pattern detector, persona production logic.

#### תלויות

G1/G2 memory ✅; G6 privacy ✅; Conversational Intelligence = אותו עמוד; Tips = תמיכה; EI = רק כשרלוונטי אחרי NI שיפוט. אין לפתוח G1/G2 מחדש בלי ראיה חדשה.

### G6 — סגירה וראיות

**Production (בוצע; local commits קיימים; עדיין ללא Push/Deploy):**

- `employee-records.service.ts`: ambient `ownFilings` תמיד speaker-scoped (`employeeId` + `deletedAt: null`) — **לא** דרך owner `seeAll`.
- שיתופים נשארים דרך `partnerFilings` + `visibleToIncludes`.
- רשימות / משימות / שעונים: owner `seeAll` ללא שינוי.
- `chat.service.ts`: הנחיות owner ESD/VISIBILITY — ambient filings = own + shared-with-me; נשמר Soft Try FORBIDDEN attributing.
- About-person מפורש לבעלים נשמר (`getEmployeeRecordSnapshot(aboutPerson.id)`).

**Verification:**

| Suite | תוצאה |
|-------|--------|
| `owner-visibility.test.ts` | 13/13 |
| `user-context-p1.offline.test.ts` | pass (fixture מעודכן לחוזה החדש) |
| `filing-ambient-privacy.eval-db.test.ts` | 4/4 |
| `filing-ambient-privacy-soft-try.live-sendchat.eval-db.test.ts` | 1/1 |

**הבחנת ראיות (לא להגזים):**

- **DB/mock:** שאילתת ambient speaker-scoped; החרגת filing פרטי; הכללת shared; about-person; non-owner ללא שינוי.
- **Live SendChat:** מחרוזת העדפה פרטית של חבר אחר **לא** הופיעה ב-`liveFacts` / Soft Try preview / spoken.
- Live **לא** מוכיח ש-Soft Try תמיד נדלק או שכל הצעה רלוונטית.

אין לפתוח מחדש את G6 בלי ראיה חדשה. Local commits: `666d6b5` (G6 implementation/tests) ו־`b5a8c5e` (roadmap docs כולל Natural Intelligence). **אין** Push/Deploy.

### P1.7 — ממצאים ומסקנות (נשמרו)

- עובדות נשמרות ומועברות נכון למודל (ESD / liveFacts).
- הלמידה אינה עקבית לאותות הקשריים שימושיים (למשל כאב מעקב לקוחות שלא שילמו, ושגרת הורה — לא תויקו באופן עמיד).
- Common Probe הניב את **אותה פעולה** אצל צלמת, הורה ו-blank control.
- פרסונליזציית Soft Try **לא הודגמה**.
- הצעות post-save reminder הן התנהגות חוזרת **נפרדת** — לא Soft Try ולא Proactive Discovery.
- לא נצפתה זליגת מידע בין הקשרים (P1.7); G6 סגר חשיפת ambient filings פרטיים של חברים לבעלים.

### Quiet + Direct — סוגי ראיה (לא לערבב)

| סוג | סטטוס | דוגמאות כיסוי |
|-----|--------|----------------|
| PIE / offline דטרמיניסטי | Quiet חוסם Soft Try/tips; direct path לא נחסם ע״י Soft Try gate | `pie-arbitration.offline.test.ts`, `initiative-preference-p12.offline.test.ts` |
| Live `sendChatMessage` | תזכורת ישירה תחת quiet; שיתוף ישיר תחת quiet; הורה Q1/Q2 | P1.3 / P1.4 / P1.6 / P1.7 Parent Q1/Q2 |
| Fixture צלמת תחת quiet | **לא נבדק במפורש** — נסגר כלא נדרש | — |

### Act-first regression — ראיות Live (2026-11-28)

**משימה מאושרת:** option 2 — Act-first בלבד. G4 נשאר מושהה. אין G5.

**סוויטה:** `backend/tests/shopping-intent-persist.live-sendchat.eval-db.test.ts`  
**דוח:** `backend/scripts/.tmp-shopping-intent-persist-live.json`  
**תוצאה:** Vitest **10/10 passed** (~77s) על `sendChatMessage` + eval-db + Live OpenAI.

| Case | DB / התנהגות |
|------|----------------|
| multi-need «אני צריכה לקנות חלב, ביצים ולחם» | shoppingAfter = חלב, ביצים, לחם; tasks=[]; listType shopping; no Soft Try create קניות |
| «צריך לקנות יוגורט» | יוגורט נוסף ל-shopping DB; לא task/reminder |
| «תוסיפי חלב לקניות» | מכבד קיים («כבר מופיע») — אין כפילות מזיקה |
| «קניתי חלב» | חלב נמחק (soft) מה-DB |
| MT יוגורט add→buy | remove מה-DB |
| add לחם על הקשר קיים | אין custom list invent |
| task smoke | «להתקשר לרופא» ב-tasks; לא shopping |
| reminder smoke | clock active נשמר (`saved=1`); chore ב-tasks |
| filing smoke | כתובת הרצל ב-EmployeeFiling |

**השפעת G4 WIP על Act path (inspection, לא discard):**  
שינויי `opportunity.service` (quiet lists Soft Try / filing→lists / USING_IDS) **לא** משנים apply של shopping. שינוי `chat.service` PERSONAL CONTEXT כולל גדר B-IMPLICIT-SAVE לקניות (מגן על Act). **אין** רגרסיה שנצפתה; **אין** תיקון Production שנדרש מממצא זה.

**לא בוצע אז:** commit של מקור G4; Push/Deploy; הרחבת Soft Try. *(G4-P0a הושלם ביחידה נפרדת — ראה למטה.)*

### G4-P0a — Soft Try personalization + channel split (2026-11-28)

**משימה מאושרת:** G4-P0a תחת §2.1 + §6.3. אין G5 / NI-P0 / מנוע חדש.

**יישום (Production path):**
- `opportunity.service`: quiet `lists` Soft Try; filing→lists applied support; `USING_IDS.lists` = `custom_list` only.
- `chat.service`: PERSONAL CONTEXT (G4) + B-IMPLICIT-SAVE shopping fence; familiarity resolve גם ל־quiet lists Soft Try.
- `LLM.config.json`: STRUCTURED LIST HOW → `opportunity.preview` channel; DURABLE SOFT SIGNALS Soft Try carve-out; Stage D Soft Try wording.

**סוויטות:**
| Suite | Result | Notes |
|-------|--------|--------|
| Offline engine/prompt (`opportunity.offline`, `prompt-structured-offer`, `user-context-p1`) | **71/71** | quiet lists Soft Try; shopping familiarity ≠ block; custom_list/suppress gates; HOW channel |
| Live G4 `g4-soft-try-personalization.live-sendchat.eval-db.test.ts` | **6/6** | דוח: `backend/scripts/.tmp-g4-soft-try-personalization-live.json` |
| Non-regression `shopping-intent-persist` (§6.3) | **10/10** | אחרי שינויי G4; Act-first נשמר |

**ראיות Live להתאמה אישית (שני fixtures):**
| Fixture | Soft Try preview (capability `lists`) |
|---------|----------------------------------------|
| photographer | מעקב לקוחות חתונה / תשלומים |
| employed_parent | רשימת אירוע כיתה / מי מביא |

**Acceptance:** channel split (`opportunity.preview`); אין Soft Try create כשקיימת רשימה מתאימה; one-off לא → workflow Soft Try; silence OK; `soft:lists` suppress נשמר; Shopping Act תקין.

**לא הורץ ביחידה זו:** NI-P0 Voice; G5 slot; full WhatsApp E2E; G1/G2/G6 reopen (מעבר ל־smoke דרך shopping/filing ב־Act suite); Tips overhaul; EI-Audit.

**לא בוצע:** Push / Deploy.

### Unified Intelligence Audit — ממצאים (read-only, 2026-11-28)

**היקף:** Audit + יישור Roadmap בלבד. אין שינויי schema. G4 source/prompt WIP קיים ב־working tree **נשמר ולא נכלל** ביחידה זו. **יישום לא מאושר.**

#### 1) מפת ארכיטקטורה והתנהגות (production path)

```text
Speaker (web / WhatsApp webhook)
  → sendChatMessage
  → liveFacts: ESD (lists/tasks/filings/clocks) + HELP_MEMORY + RECENT_OFFERS + session envelope
  → Model (instructions = worker DB prompt + Lucy runtime extras)
  → structured ACTION in metadata (lists / filing / reminders / directory / messages / opportunity / …)
  → Engine apply (Prisma) + PIE arbitration (one initiative slot)
  → spoken reply (+ Soft Try preview append only when settle allows)
  → next turn: updated ESD / HELP_MEMORY / suppressions
```

| אחריות §1.1 | שכבה שמחזיקה אותה היום | חיבור בפועל |
|-------------|-------------------------|-------------|
| Understand | Model (+ prompts Stage A / VOICE / soft signals) | שרת **לא** מפרש NL |
| Remember | EmployeeFiling + ESD; G1/G2 prompts | apply → next-turn facts |
| Know current state | ESD lists/tasks/clocks + HELP_MEMORY + live domains | מוזרק כל תור |
| Act | ACTION → employee-records / reminders / … | DDA + authorization ladder |
| Proactively help | Soft Try (`opportunity.preview`) + Tips (`tip:`) + STRUCTURED LIST OFFER + post-save reminder | PIE בורר; ערוצים עדיין מתחרים |
| Learn | decline/suppress/lift + HELP_MEMORY using/tried + preference filings | Offline+Live חלקי; Soft Try personalization לא הודגם |

**הבחנה בקשה ישירה מול יוזמה:** Stage A §5 / B-IMPLICIT-SAVE / explicit request → Act עכשיו. Soft Try / STRUCTURED LIST OFFER / Tips → רק כשאין בקשה שממלאת את הצורך. Quiet + soft:suppress חוסמים יוזמה; בקשה ישירה חייבת לעבור (מוכח Offline + Live P1.3/P1.4/P1.6).

#### 2) מטריצת יכולות (ראיות קיימות)

| יכולת | סטטוס | ראיה | הערות |
|-------|--------|------|--------|
| Shopping explicit add (`תוסיפי חלב/יוגורט לקניות`) | **working** | Live model corpus `shopping-add-milk` / `shopping-add-yogurt` (ACTION); core-pack 34/34 | בעיקר ACTION; לא תמיד assert DB |
| Shopping need (`צריך לקנות חלב…` / multi-item) | **working** (DB persist) | Act-first Live `shopping-intent-persist` 10/10 | Multi-item חלב/ביצים/לחם ב-DB; לא tasks; לא Soft Try create קניות |
| Shopping bought → remove | **working** | `list-buy-milk` / `list-buy-eggs` | |
| Tasks / reminders / filing basics | **working** | core-pack + G1/G2 Live | |
| Durable soft-signal file | **working** | G1 P0 Live | |
| Filing update / no twin | **working** (prompt) | G2 P0 Live | Engine upsert = P1 מותנה |
| G6 ambient privacy | **working** | Live Soft Try privacy + DB suites | |
| Soft Try plumbing / suppress / decline | **working** | P1.3–P1.6 offline+Live | |
| Soft Try personalization by ESD | **partial / unverified as success** | P1.7: לא הודגם | NI-B1 |
| List/workflow offer via Soft Try channel | **partial / broken vs contract** | P1.7 prose offers in `response` | NI-B2; STRUCTURED LIST OFFER עדיין `responses` |
| Soft Try vs post-save reminder slot | **partial** | P1.7 Common/A7 | NI-B3 → G5 |
| Voice naturalness scored gate | **working** (NI-P0 gate) | Live `ni-p0-voice-naturalness` 15/15 | NI-A1 closed; thanks stock still ≤60% |
| Tips as supporting channel | **working** (plumbing) | P1.6 | Overhaul לא מאושר |
| External Intelligence breadth | **partial→improving** | EI-Audit + EI-P0 Live 3/3 | EI-Pilot לרחבה; A1/A2 נסגרו לליבה |
| Parallel recommendation engine | **absent (correct)** | source | אין לבנות |

#### 3) דוגמאות הצלחה / כשל (תצפיות קיימות)

**הצלחות:** G1 T1–T8 soft-signal file ללא tracker invent; G2 lifecycle Live; G6 no private-pref leak; Quiet+direct reminder/share; core shopping ACTION cases pass; B-IMPLICIT-SAVE מוגדר ב-prompt לקניות.

**כשלים / פערים שנצפו:** Soft Try לא מותאם להקשרי חיים שונים (P1.7); הצעות רשימה בפרוזה מחוץ ל-`opportunity.preview`; Soft Try שקט כשמשבצת נתפסת ע״י post-save reminder; Voice בלי שערי Live מדורגים; Common Probe זהה בין fixtures (לא רגרסיה בפני עצמה).

#### 4) פערים, שורש, מנגנון קיים

| ID | פער | שורש | מנגנון קיים לתיקון |
|----|-----|------|---------------------|
| UPI-R1 | Non-regression shopping/tasks DB persist | ~~פער מדידה~~ → **נסגר כראיות** ב-Act-first Live 10/10 | שמור כשער §2.1 לכל Soft Try עתידי |
| UPI-B1 | Soft Try לא אישי מספיק | שיפוט מודל + תחרות משבצת; PERSONAL CONTEXT חלקי | prompts + ESD/HELP_MEMORY (G4 מותאם) |
| UPI-B2 | הצעת רשימה מחוץ ל-Soft Try | STRUCTURED LIST OFFER ב-`responses` | channel split → `opportunity.preview` |
| UPI-B3 | Soft Try מול reminder bubble | PIE לא מאחד את כל הערוצים | G5 |
| UPI-A1 | טבעיות שיחה | ~~VOICE בלי Live scored gate~~ → **נסגר NI-P0** | שמור שערי Live; הרחבת NI-B4 נפרדת |
| UPI-X1 | EI לא ממופה מקצה לקצה | ~~Audit~~ + ~~EI-P0 ליבה~~ | EI-Pilot / underuse מדידה |

אין צורך במנוע המלצות / פרופיל / זיכרון מקביל — אותה מסקנת NI-Audit.

#### 5) רצף מוצע (לא מאושר) + תלויות + Acceptance

1. **Gate מוצר:** לאשר היקף יישום אחרי Audit זה (G4 מותאם / NI-P0 / רגרסיית Act-first).  
2. **Act-first non-regression (§2.1):** Live persist לקניות/משימות/תזכורות/תיוק לפני או כחלק מכל Soft Try work — חובה.  
3. **G4 מותאם (מועמד):** Soft Try personalization + channel split; **גדר מפורשת** ש-B-IMPLICIT-SAVE קניות לא הופך ל-Soft Try; שמירת WIP קיים לסקירה.  
4. **NI-P0 Voice** — **סגור** (2026-11-28).  
5. **G5-P0a** — **סגור**; הרחבת slot (EI/Discovery) נשארת מועמדת.  
6. Tips/Onboarding → **EI-Audit**.  
7. **שלב TQ — Testing & Quality Hardening** (אחרי מימושים; תחילה Audit תשתיות־בדיקה, אז סשן מקיף מאושר) → **Pilot Readiness**.

Acceptance לכל שלב: ראיות offline + Live `sendChatMessage`; הבחנת סוג ראיה; §2.1 לא נשבר; אין schema בלי פער מוכח.

#### 6) המלצה לגבי G4

**G4 נשאר מועמד נכון** לממד Soft Try personalization + channel split (NI-B1/B2), **אבל יש להתאים אותו** תחת Unified Personal Intelligence:

- **חובה:** Act-first / shopping non-regression (§2.1) לפני או בתוך אותו unit — לא Soft Try שמחליף ביצוע.
- **להשהות** המשך יישום עד אישור מוצר אחרי Audit זה.
- **WIP שהתחיל** (engine quiet-lists Soft Try, PERSONAL CONTEXT G4, shopping persist test) — לשמור לסקירה; לא commit ביחידה זו; לא להרחיב בלי אישור.
- **G5** נשאר נפרד (תחרות משבצת reminder).
- **NI-P0** נשאר מועמד נפרד לטבעיות — לא מחליף G4.

**החלטה שדורשת אישור מוצר עכשיו:** האם היחידה הבאה היא (א) G4 מותאם + Act-first persist, (ב) Act-first regression בלבד, (ג) NI-P0 Voice, או (ד) רצף אחר.

### רצף מוצע הבא (לא מאושר — ממתינים לאישור מפורש)

1. **G6 / G1 / G2 / NI-Audit / Unified Intelligence / G4-P0a / G5-P0a / NI-P0 / Act-first / §6.3** — הושלמו כמצוין ב־§7.  
2. **מועמד יישום הבא (לא מאושר):** Tips/Onboarding **או** **EI-Pilot-minimum** **או** G5 הרחבה **או** NI-B4 — לפי אישור מוצר.  
3. המשך מסלולי מימוש מתוכננים לפי תלויות (§4.5 EI-Pilot → …) עם §6.3 בכל יחידה.  
4. **שלב TQ — Testing & Quality Hardening** (מתוכנן; לא עכשיו): אחרי מימושים → Audit תשתיות־בדיקה → סשן מקיף מאושר → **Pilot Readiness**.

התוכנית מצטברת תחת **Unified Personal Intelligence (§1.1)** — Natural Intelligence / Memory / Soft Try / Tips / Slot / EI הם פנים של אותה מטרה, לא תוכניות מתחרות. Testing & Quality הוא שער איכות לפני פיילוט — לא מנוע מקביל ולא תחליף ל־§6.3 השוטף.

**אין להתייחס ל-P1.7 או ל-G6 כתחליף לשלבים הבאים.**

### החלטות קודמות שחייבות להישמר

- Model → ACTION → Engine; אין לוגיקת שפה בשרת לזיהוי כוונה.
- Soft Try = `opportunity.preview` (מפתחות `soft:`); טיפים = ערוץ נפרד (`tip:`).
- הצעת תזכורת לאחר שמירה ≠ Soft Try ≠ Proactive Discovery.
- Quiet Mode חוסם יוזמה שקטה; בקשה ישירה עדיין חייבת לעבוד.
- אין פעולה שדורשת הסכמה בלי הסכמה.
- Named personas (צלמת / הורה / …) הן fixtures לבדיקה בלבד — לא לוגיקת Production.
- Reuse ESD / HELP_MEMORY / InteractionOpportunity / InitiativePreference / PIE / External Lookup / Compose / UWM לפני ארכיטקטורה חדשה.
- UWM הוא מקור אחד בתוך External Intelligence — לא כל היכולת.
- שתיקה מותרת; אין מכסת יוזמות.
- היקף פיילוט נוכחי: עד כ-**100** משתמשים (מסמכי ~20 ישנים הם היסטוריים בלבד).
- P1.7 Step 6 לא יירוץ; Quiet+Direct נחשב מכוסה מספיק לסגירת P1.7.
- **G6:** ambient filings speaker-scoped; owner seeAll לא מזרים filings פרטיים של אחרים ל-ESD; Soft Try FORBIDDEN attributing נשאר defense-in-depth.
- Natural Intelligence = ליבת מוצר; יישום רק אחרי NI-Audit מאושר וממצאים — בלי מנוע המלצות מקביל.
- **Unified Personal Intelligence (§1.1):** מטרת־על; שש האחריויות מחוברות במנגנונים הקיימים.
- **Non-regression (§2.1):** יוזמה לא מחליפה ביצוע; קניות/משימות/תזכורות/תיוק נשמרים ונמדדים.
- **Commit & Version Control Discipline (§6.1):** commits תכופים ביחידות לוגיות אחרי השלמה+בדיקות; Push/Deploy תמיד באישור מפורש נפרד; אין rewrite היסטוריה בלי אישור.
- **Continuous Roadmap & ONGOING Sync (§6.2):** חובה לעדכן roadmap + `docs/ONGOING.md` + rule gate בכל יחידת עבודה; Audit אינו מאשר יישום אוטומטית.
- **Non-regression Impact & Regression Testing (§6.3):** לפני/במהלך/אחרי כל שינוי — impact analysis, רגרסיה לפי סיכון, הבחנת סוגי ראיה, איסור הכרזת «אין רגרסיה» בלי ראיות; אין ריצת־כל־הבדיקות אוטומטית.

### סיכונים פתוחים

- G1 P0 + G2 P0 סגרו תיוק soft signals ומשמעת update/dedup ברמת prompt+Live שנבדק; G2 P1 backend רק עם ראיה חדשה.
- Soft Try ↔ reminder ב־PIE (**G5-P0a סגור**) — preference peer; הרחבות EI/Discovery ל־slot נשארות פתוחות.
- Soft Try personalization (**G4-P0a סגור**) — הודגם Live עם ≥2 הקשרים + channel split.
- Natural conversation Live gate (**NI-P0 סגור**) — שערי greet/thanks/share/practical/continuity; thanks stock עדיין ברף 60%.
- Common Probe זהה בין הקשרים — אין לדרוש הבדל מלאכותי; Soft Try מותאם כשיש ESD שונה **הוכח ב־G4-P0a**.
- **Act-first Live עבר** (`shopping-intent-persist` 10/10) — גם כ־Non-regression אחרי G4/G5/NI-P0.
- External Intelligence: **EI-Audit + EI-P0 סגורים**; EI-Pilot / underuse מדידה / Calendar עדיין פתוחים.
- NI-Audit + Unified Intelligence Audit + EI-Audit סגורים; **G5-P0a / NI-P0 / EI-P0 סגורים**; הרחבות Tips/EI-Pilot/G5/NI-B4 לא מאושרות.
- **Testing & Quality Hardening (שלב TQ)** מתוכנן אחרי מימושים — עדיין לא Audit תשתיות ולא סשן מקיף; Test Studio לא בבנייה כעת.

---

## 8. כלל על

Lucy צריכה לעבור ממצב שבו היא בעיקר מבצעת בקשות מפורשות, למצב שבו היא מבינה בהדרגה את המשתמש ואת עולמו — כולל מידע מחובר מהעולם החיצוני — מדברת באופן טבעי ואישי, מזהה דפוסים וצרכים אמיתיים, יודעת מתי לפעול ומתי לשתוק, וזוכרת מספיק כדי להיות עוזרת טובה יותר בפעם הבאה.

הצלחה אינה נמדדת בכמות ההודעות, השאלות או הטיפים ש-Lucy מציגה, אלא בערך המתמשך שהיא יוצרת למשתמש.

---

## 9. מסמכים קשורים (לא מקור אמת מקביל)

| מסמך | תפקיד |
|------|--------|
| `docs/ONGOING.md` | מצב ביצוע שוטף — מיושר ל§7; לא מקור אמת מקביל לחזון/רצף |
| `.cursor/rules/lucy-master-roadmap.mdc` | Always-apply gate + work rules → מצביע למסמך האב |
| `.cursor/rules/architecture.mdc` | שכבות מערכת ו-Simplicity First |
| `.cursor/rules/model-understands.mdc` | Model → ACTION → Engine |
| `.cursor/rules/product-roles.mdc` | Model / PIE / Backend / Tips + Initial/Ongoing |
| `.cursor/rules/security.mdc` | אבטחה |
| `backend/src/services/employee-records.service.ts`, `chat.service.ts` | G6 ambient filing privacy + owner ESD prompts |
| `backend/tests/filing-ambient-privacy*.ts`, `owner-visibility.test.ts` | ראיות G6 (DB/mock + live Soft Try privacy) |
| `backend/src/services/external-lookup.*`, `uwm-*`, live domain services | מימוש External Intelligence הקיים — מקור לראיות ב-EI-Audit |
| `LLM.action.json` | חוזה ACTION כולל live domains / web_lookup |
| `docs/product/lucy-product-discovery.md` | **היסטורי** — גילוי מוצר; היקף פיילוט ישן ~20 **אינו בתוקף** (האב: עד ~100) |
| `docs/product/lucy-existing-capabilities-gap-audit.md` | **היסטורי** לגבי היקף ~20; Inventory reuse-first חלקי (compose/watches) — רקע ל-EI-Audit |
| `docs/infra/lucy-infrastructure-discovery.md` | **היסטורי** לגבי sizing ~20; הערכת תשתית רקע |
| `docs/product/lucy-wave*.md`, `lucy-household-*.md`, `lucy-phase*.md` | תוכניות גל/שיתוף/זהות — רקע |
| `.cursor/plans/*` | תוכניות ממוקדות נקודתיות (כולל UWM) — לא מחליפות את §4 |

בכל התנגשות עם סעיף במסמכים אלה — **מסמך האב הזה קובע**, והמסמך הישן מסומן כהיסטורי עד שיעודכן במפורש.
