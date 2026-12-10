# Lucy — Master Product & Engineering Roadmap

**מטרת המסמך:** מקור האמת המרכזי לחזון המוצר, לעקרונות הארכיטקטורה, לתוכנית הפיתוח ולקריטריונים למוכנות לפיילוט.

**מיקום קנוני:** `docs/LUCY_MASTER_ROADMAP.md`  
**עדכון אחרון:** 2026-12-05 (**Model-led Tips Stage A+B** on **Official1-live** `live/feat/reminder-recurrence` — committed **`3bd6874`**; offline **69/69**; **not pushed / not deployed**; Live DB tip row + Lucy prompt sync **outstanding**; tip-unit-only push **BLOCKED** — branch ahead with 12 prior commits + PIE/familiarity deps); **F5b cross-domain compensate COMMITTED local** — soft-delete eligible same-ACTION creates on later reminders/directory fail; retry → 1 shopping + 1 reminder; offline **6/6** · eval-db **4/4**; **not pushed**); Comprehensive Validation Gate **NOT COMPLETE**; Hapoel/UWM `18529c6` narrow-committed / not pushed; CP1–CP3 `c9dcd51`; Soft Try/Tip Share closed with limitations; EI fault T1–T6 accepted local; H1b Tip-Contract `6aadcb6` on origin; **WA-Templates-P0** deferred until cloud + template-capable WA account)
**יעד:** Lucy תהיה מוכנה לפיילוט מבוקר עד סוף דצמבר 2026, עם שאיפה להגיע לגרסה ראשונה לפיילוט באמצע דצמבר ולהשאיר זמן לתיקונים.

**סמכות:** מסמך זה גובר על מסמכי מוצר/תכנון ישנים יותר בכל מקרה של התנגשות (כולל היקף פיילוט, סדר שלבים, ועקרונות יוזמה/זיכרון/External Intelligence/Natural Intelligence / **Unified Personal Intelligence** / **Unified Personalized Interaction Intelligence** / **Bounded Intelligence Architecture**). מסמכים תחת `docs/product/` ו-`.cursor/plans/` נשארים כרקע היסטורי ותכנון ממוקד — לא מקור אמת מקביל.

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

**ארכיטקטורה קנונית vs רשימת אבחון:** המודל הקנוני הוא **שש** האחריויות לעיל (§1.1), עקרונות §2, ו־`.cursor/rules/product-roles.mdc` (Model / Orchestration Runtime / PIE / Backend / Tips). רשימת **שבע שכבות אבחון** (User understanding · Memory capture/persistence/learning · Memory retrieval/freshness/conflict · Context composition/injection · Model judgment · PIE arbitration · Backend enforcement/execution/response/learning) היא **checklist ל־audit/כיסוי בדיקות בלבד** — **לא** ארכיטקטורת מוצר ולא מחסנית מקבילה. אין להמציא, לשנות שם, או לקדם אותה לארכיטקטורה. פני Audit מערכתי (להלן) עשויים לפרט/להרחיב facets לבדיקה; **External Intelligence** נשאר מסלול Audit/בדיקות מרכזי ועצמאי (§4, §7 EI-Audit / EI-P0) כולל דרישות אינטגרציה חוצה־שכבות.

Conversational Intelligence, Natural Intelligence, Memory Evolution, Soft Try, Tips, Discovery, PIE ו-External Intelligence הם **פנים של אותה מטרה** — לא תוכניות מקבילות שמתחרות זו בזו.

**אינטליגנציה אחת + מנועי יכולת (לא מוחות מתחרים):** אינטליגנציה הקשרית אחת (המודל) מבינה את הדובר, מעריכה הקשר רלוונטי, ומחליטה איך לוסי תעזור — Act / Soft Try / Tip / יכולת אחרת / שאלה / הסבר / **שתיקה** — כולל **תכנון דקלרטיבי של מספר יכולות ב־ACTION אחד**. מנועים מתמחים מספקים קטלוג/מצב/אילוץ/ביצוע דומיין — **לא** מפרשים את המשתמש ולא מחליטים המלצות. **Orchestration Runtime** (סדר apply דטרמיניסטי ב־`sendChatMessage`) מתאם ביצוע — **לא** אינטליגנציה הקשרית שנייה. **שתיקה תקפה** — אין fallback recommendation. PIE = תזמון/משבצת יוזמה (לא orchestration כללי); Backend = עובדות/הרשאות/אכיפה. ראה §1.2 / §2 / §7 Alignment + Multi-Capability Orchestration.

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

### 1.2 Unified Personalized Interaction Intelligence (עקרון רוחבי תחת §1.1)

**מיקום:** עקרון מוצר **חוצה־יכולות** תחת **Unified Personal Intelligence** — לא פרויקט נפרד, לא מנוע חדש, לא בעלות של Tips בלבד. Tips הוא **יישום אחד** של העקרון (לצד Soft Try, Memory, Act, EI, Voice…).

Lucy מתאימה ברציפות **איך** היא מבינה, מתקשרת, מסייעת ופועלת לכל משתמש. שש אחריויות משותפות — **לא** חובה כסדר קשיח בכל תור:

| # | אחריות | שאלה |
|---|--------|------|
| 1 | **Relevance — Whether** | האם פעולה / הצעה / הסבר / שאלה / יוזמה באמת מועילה? **שתיקה מותרת.** |
| 2 | **Timing — When** | האם זה הרגע הנכון (הקשר, דחיפות, עומס, cadence קיים)? |
| 3 | **Personalization — What fits** | מה מתאים למשתמש זה (ידע מצטבר, העדפות, שגרות, קשיים, מטרות, נסיבות משתנות)? |
| 4 | **Level — At what depth** | באיזו רמת מורכבות / הדרכה / יוזמה — לפי **היכרות ביכולת/נושא הספציפי**, לא תווית גלובלית קבועה. |
| 5 | **Interaction — How** | לבצע / להסביר / להדגים / להציע / לברר / לשאול שאלה ממוקדת? |
| 6 | **Learning — What to learn** | מתיקונים, בחירות, קבלה, שימוש בפועל, דחייה, התעלמות ושינוי נסיבות — לשיפור תורות הבאים. |

**פרסונליזציה דינמית וספציפית־ליכולת:** אין beginner/intermediate/advanced גלובלי קבוע. משתמש יכול להיות מנוסה בתזכורות וחדש בשיתוף רשימות. להבחין בין: ידע/העדפות עמידים · הקשר זמני · familiarity ליכולת · היסטוריית אינטראקציה · הוראות והרשאה מפורשות · מצב מערכת וראיות ביצוע. אין להפוך אינטראקציה בודדת להעדפה עמידה בלי ראיה מספקת.

**חל על:** Conversational Intelligence · Memory/ESD/Filing · Tips & Continuous Onboarding · Soft Try / Proactive · Tasks/workflows · Reminders · Shopping/Lists · External Intelligence · וכל יכולת קיימת/עתידית רלוונטית.

**ארכיטקטורה (שימור — לא מנוע חדש):** Model = הבנה / תכנון דקלרטיבי רב־יכולות / רלוונטיות / רמה / איך / בחירת ערוץ (Act · Soft Try · Tip · ask · silence) / פרשנות תוצאות **בתור הבא** מ־ESD; Memory/context = ידע והיכרות; **Orchestration Runtime** = סדר apply דטרמיניסטי + קישורי FK/nested + gates — **לא** planner/recommendation; PIE = תזמון / cadence / משבצת יוזמה **בלבד**; Capability engines = דומיין; Backend = עובדות / הרשאות / אכיפה. **שתיקה = החלטה** — אין complementary fallback. **Reuse before build.** DDA / G6 privacy נשארים.

#### מיפוי ליכולות שכבר הושלמו (alignment — לא redesign)

| אחריות §1.2 | סיווג | מה כבר קיים (ראיה / מנגנון) | פער אמיתי (אם יש) |
|-------------|--------|------------------------------|-------------------|
| **Relevance** | **Partial** | Soft Try: model `opportunity` + engine validate; PIE חוסם כפילות; NI «מתי להקשיב»; H1b tip keys + silence (`6aadcb6`) | Complementary tip auto-pick **סגור** ב־H1b (`6aadcb6` + silence Live). פער Relevance שנותר: שיפוט Soft Try / מתי להציע — לא tip fallback |
| **Timing** | **Implemented** | G5-P0a משבצת אחת; cadence; Quiet; reminder≻tip; Soft Try preference peer | הרחבות Discovery/EI ל־slot — מוצע בלבד |
| **Personalization** | **Partial** | G4 Soft Try מ־ESD; G1/G2; NI-B4; HELP_MEMORY; H1a CK; H1b tip-key selection | H1b tip-key selection **סגור** (`6aadcb6`). Tips-P0b engine = **NO-GO**; NI-B4 #1 PARTIAL |
| **Level** | **Partial** | Familiarity tried/using מדכא soft-try/action tips; tier ladder קיים אך חלש | אין רמת הצעה דינמית לפי familiarity ביכולת; אין תווית גלובלית (נכון לשמר) |
| **Interaction** | **Partial** | Soft Try model-led; Act model-led; channel split Soft Try∉response; NI-P0 Voice; Tip **keys** model-led (H1b) | Tip **keys** model-led (H1b סגור). נשאר: post-save reminder offer engine-authored (פער נפרד; לא H1b) |
| **Learning** | **Partial** | TipProgress; IO tip:/soft: suppress; familiarity; G1 soft signals | למידת tip-accept צרה (פער נשאר; H1b כבר סגור) |

**לא נפתחים מחדש בלי ראיה סותרת:** G1/G2 · G4 · G5 · NI-P0 · EI-P0 · NI-B4-P0 · G6 · Act-first · Tips-P0a (`a95a54c`) · Tips-P0b-Audit · Soft Try SoT · Track A · **H1b Tip-Contract** (`6aadcb6`) · **H1b genuine-silence Live** · DDA / הרשאות.

**רצף מוצע תחת העקרון (לא אישור יישום):** … Soft Try SoT / UPI Resume / **Unified Intelligence Alignment** + **H1b Tip-Contract / silence** (**סגורים**, `6aadcb6`) → **Unified System-Wide Audit** (חובה; **accepted as baseline**) → controlled gap closure → … → TQ (תורם ראיות) → **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** (חובה; **NOT COMPLETE**) → Pilot approval. Tips-P0b engine picker = **NO-GO**. ראה §5 / §7.

### 1.3 Bounded Intelligence Architecture (עקרון ארכיטקטורה מחייב חוצה־יכולות)

**מיקום:** עקרון ארכיטקטורה **מחייב** תחת §1 — לצד §1.1 / §1.2. לא פרויקט נפרד, לא מנוע חדש, לא «רק אופטימיזציית עלות».

**עיקרון הליבה:** Lucy חייבת לגדול באינטליגנציה וביכולות **בלי** צמיחה בלתי־מוגבלת של ה־prompt המרכזי / הקשר הקבוע לכל תור.

| רכיב | דרישה |
|------|--------|
| **Core Instructions** | קטנות ויציבות — חוזה מוצר, זהות, Model→ACTION→Engine, אבטחה/הרשאות, כללי ליבה שלא משתנים בכל יכולת חדשה |
| **Context by relevance** | ESD / HELP_MEMORY / CK / יוזמה / עובדות חיות נטענים **לפי רלוונטיות לתור** — לא «הכל תמיד». **פער מאומת (Alignment Audit):** ESD/Contacts/TEAM_SCHEDULES כיום **full dump תמיד** ב־`composeTurnContext`; HELP_MEMORY/CK/AVAILABLE_TIPS/OPEN_JOBS מותנים בתוכן — לא retrieval לפי נושא |
| **Modular Capability Knowledge** | ידע יכולות מודולרי (כמו H1a CK) — לא קטלוג טיפים שלם ולא העתקת כללי דומיין לתוך הליבה |
| **Specialized instructions on demand** | הוראות דומיין/EI/חיבורים נטענות **רק כשנדרשות** לתור או ליכולת הפעילה |
| **One authoritative source per rule** | מקור סמכות אחד לכל כלל — בלי שכפול בין LLM.config / extras / CK / Tips / prompts שמייצרים התנגשויות |
| **Measurable budgets** | תקציבי prompt/context מדידים + מדדי token (input / cached / uncached / output) ועלות בפועל |
| **Quality & non-regression** | אופטימיזציה **אסורה** אם היא מחלישה אינטליגנציה, פרטיות (G6), הרשאות, אמינות, או התנהגות Act (§2.1 / §6.3) |

**Caching ≠ פתרון מורכבות:** שיפור cache / economics **משפר עלות חוזרת** אך **אינו** פותר מורכבות prompt, צריכת context-window, או תחזוקתיות. אין להסתמך על «הרוב ב־cache» כהצדקה לליבה מתנפחת.

**חל על:** כל עבודת prompts, context composition, Hybrid/H1*, Tips, Soft Try, EI, Voice, ומימושים עתידיים.

**שער הביצוע הבא אחרי Audit (מוצע / לא מאושר):** ראה §7 «Prompt Architecture Audit» — המלצת יחידה ראשונה = **Track A / Slice A dedupe** (לא מנוע prompt חדש).

---

## 2. עקרונות ארכיטקטורה מחייבים

1. **המודל (אינטליגנציה הקשרית האחת):** אחראי להבנת ההקשר, זיהוי הצורך, **תכנון דקלרטיבי של יכולת אחת או כמה** ב־ACTION/metadata, השיפוט האישי, וההחלטה **אם ואיך** לעזור — Act / Soft Try / Tip / יכולת אחרת / שאלה / הסבר / **שתיקה**; ופרשנות תוצאות בתורות הבאים מ־facts. אין מנוע שני שמחליף החלטה זו.
2. **Orchestration Runtime (דטרמיניסטי):** מתאם ביצוע מכני בתוך `sendChatMessage` — סדר apply קבוע, קישורי nested/FK, consult/handoff hops, gates. **אינו** מפרש צורך, לא מתכנן מחדש הקשרית, ולא ממציא המלצות. אין Planner/Workflow engine כללי מעבר לכך (Missions = מסלול async נפרד לתוכניות ארוכות).
3. **PIE:** תזמון, תדירות, Quiet Hours, תיאום בין יוזמות ומשבצת אחת. **אינו** orchestration כללי של משימות רב־שלבים ואינו ממציא המלצה.
4. **Backend:** עובדות מקור, הרשאות, הסכמות, זכאות, אכיפת חסימות, תזמון, ביצוע ושליחה. אכיפה דטרמיניסטית ≠ אינטליגנציה מתחרה.
5. **Memory / Capability Evidence:** תמונה מצטברת כ־facts למודל — לא מנוע המלצות.
6. **מנועי יכולת (Tips / Tasks / Reminders / Soft Try-IO / EI…):** קטלוג, מצב, אילוצים טכניים וביצוע lifecycle. **אינם** מפרשים את המשתמש ולא בוחרים המלצה כשהמודל שתק.
7. **שתיקה תקפה / אין fallback intelligence:** אין complementary auto-pick / recommendation engine כשהמודל שתק. בחירה לא־זמינה → fail-safe; PIE/Backend שומרים אכיפה.
8. **External Intelligence:** ליבת מוצר מחייבת — APIs מחוברים ומודיעין רשת. **UWM מקור אחד**. בחירת lookup = מודל; ביצוע = engine.
9. **אין כפילות:** אין מנגנונים מקבילים (כולל לא Planner/Orchestrator כללי חדש, לא Lookup/Compose חלופי, לא recommendation engine).
10. **Reuse before build:** EmployeeFiling/ESD, HELP_MEMORY, IO, InitiativePreference, PIE, Prompt, live ACTION / Lookup / Compose / Cache / UWM, וסדר apply + ApplyResult הקיימים.
11. **Generic by design:** אין לוגיקה לפרסונות. תרחישי בדיקה בלבד.
12. **Evidence before architecture:** אין טבלאות / מנועי זיכרון / המלצה / Retrieval / Workflow engine חדשים בלי Audit והוכחת פער.
13. **Provenance & confirmation:** עובדה מאומתת vs לא ודאי; הרשאות/הסכמה; לא לטעון ביצוע חיצוני בלי Backend.
14. **Unified Personal Intelligence (§1.1):** Understand→Remember→Know state→Act→Proactive→Learn — לא שכבות מקבילות.
15. **Unified Personalized Interaction Intelligence (§1.2):** Relevance / Timing / Personalization / Level / Interaction / Learning — Tips אינו הבעלים.
16. **Bounded Intelligence Architecture (§1.3):** גידול אינטליגנציה בלי צמיחת prompt בלתי־מוגבלת; הקשר לפי רלוונטיות; מקור סמכות אחד.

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

**סטטוס:** עמוד ליבה מחייב תחת **§1.1 / §1.2**. Audits + Tips-P0a + H1a + Soft Try SoT + **Unified Intelligence Alignment** הושלמו (2026-11-28). **Tips-P0b יישום = NO-GO**. **H1b Tip-Contract** (`6aadcb6`) + genuine-silence Live **סגורים** (ראה §7). EI-Pilot / G5 הרחבות **לא מאושרים**. ממצאים ב־§7.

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

Tips הם כלי בתוך Continuous Onboarding **ויישום של §1.2**, לא מערכת המלצות נפרדת ולא בעלי עקרון הפרסונליזציה.

**סטטוס:** Tips-Audit + Tips-Discovery סגורים · **Tips-P0a committed** `a95a54c` · **Tips-P0b-Audit סגור** · **Tips-P0b יישום = NO-GO** · **H1b Tip-Contract** (`6aadcb6`) + genuine-silence Live **סגורים** (ראה §7) · Hybrid direction adopted for H1a; complementary tip auto-pick פורק ב־H1b.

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

### שלב — Unified System-Wide Audit & Verification (חובה; **דוח התקבל כ־baseline**; gap closure מבוקר)

**עיקרון:** אבן־דרך מחייבת לאימות Lucy כמערכת **Unified Personal Intelligence** שלמה — לא אוסף יכולות שעובדות בנפרד. **ה־Audit עצמו READ-ONLY.** יישום פערים רק אחרי סקירת דוח + עדיפויות. **אין** לסמן מנגנון כמאומת רק כי קיים קוד או שעבר Offline. **אין** לדרוש Live לכל התנהגות דטרמיניסטית; **כן** לדרוש Live (עם שלושת ה־checkpoints) כשנבדקים שיפוט מודל או התנהגות משולבת. **אין** לכפות ניסוח/ערוץ יחיד כשיש כמה תוצאות תקפות. **Reuse** תשתיות הבדיקה וה־recorder הקיימים — **אין** framework בדיקות חדש ואין recommendation engine.

**מיקום ברצף (חובה):** אחרי סגירת יחידת **Soft Try / Tip Share** הנוכחית, **ולפני** יישום פערים רחב, הרחבת יכולות נוספת, ו־שער **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** / **Pilot Readiness**. נפרד מ־**שלב TQ** ומה־**Comprehensive Validation Gate** (להלן): Audit מערכתי זה בא **קודם** לסגירת פערים מתועדפת ומזין את מטריצת הכיסוי; TQ תורם ראיות מאוחר יותר; **Comprehensive Validation Gate** הוא שער הסגירה לפני Pilot — suite PASS אינו מספיק.

**סטטוס:** **Audit report accepted as baseline (2026-11-29).** Gap closure = one authorized unit at a time. Audits קודמים הם **רקע** — **אינם** לבדם ממלאים אבן־דרך זו.

**Gap unit 1 — CP1–CP3 Live evidence standardization (CLOSED gap-fix, 2026-11-30 `c9dcd51`):** Shared harness helpers on existing LLM recorder (`captureLiveTurnCheckpoints` / `captureMainLiveTurnCheckpoints`) — **committed** (`a4a4a25`). First-suite wirings: soft-try (`ea48734`) + shopping-intent-persist · g2-p0-filing-lifecycle · ei-p0-use-what-we-have (**`c9dcd51`**). **CP1 remains PARTIAL**. Existing local Live reports + gitignored `.tmp-*-cp-*` — **not newly re-run**. EI fault T1–T6 does **not** replace this unit.

**Gap evidence (accepted; local; not committed) — EI fault-injection T1–T6:** Offline + eval-db stub-LLM fault suites (T3/T4 cache/quota; weather fail; T1/F3 shopping+weather; T2/F5 partial apply — F5b compensate **committed locally**; T5 sequential live domains; T6 v1 test-only honesty scorer). **Not** broad Live model-in-loop. See §7 «EI fault-injection T1–T6».

**היקף חובה:**

1. מלאי כל יכולת/מנגנון production אמיתי ב־Lucy — לא רק מה שכבר נסקר ב־audits קודמים.
2. הבחנה: production מול prototype / deprecated / test-only / planned.
3. Audit לכל יכולת בשכבות רלוונטיות: persistence · retrieval · freshness · context composition · injection בפועל · model judgment · PIE · Backend enforcement · execution · delivery · learning מתגובות. (**facets לאבחון/כיסוי** — לא מחליפים את שש אחריויות §1.1; ראו גם שבע שכבות האבחון ב־§1.1.)
4. Audit חוצה־יכולות ואינטליגנציה משולבת — לא רק רכיבים בודדים (כולל **External Intelligence** כמסלול מרכזי ועצמאי + אינטגרציה עם זיכרון/פרופיל/משימות/שיפוט מודל — §4 / §7 EI).
5. שילוב offline/eval-db דטרמיניסטי · Live model-in-the-loop · E2E לפי מה שההתנהגות דורשת.
6. ב־Live רלוונטי — שלושה checkpoints פרטיות־בטוחים: **CP1** context מדויק שהוזרק · **CP2** raw model לפני PIE/Backend · **CP3** תשובה סופית + פעולה/ביצוע בפועל.
7. מטריצת כיסוי מאוחדת: strong / partial / missing / stale|conflicting / execution-only / context-only / model-judgment / end-to-end.
8. זיהוי: כיסוי חסר · כשלים · כפילויות · מורכבות מיותרת · מועמדים ל־retirement.
9. תוכנית סגירת פערים מתועדפת עם תלויות וחומרה — ליישום רק אחרי אישור סקירה.
10. Reuse harness/recorder קיים; אסור framework בדיקות חדש או recommendation engine.

**Deliverables:** inventory · coverage matrix · gaps/risks · prioritized gap-closure plan · overall confidence verdict. **אין** לסמן אבן־דרך זו כהושלמה בלי דוח + סקירה מפורשים.

### שלב TQ — Lucy Testing & Quality Hardening (מתוכנן; לא מאושר עכשיו)

**עיקרון:** ממשיכים בקצב הפיתוח המתוכנן (NI-P0 / G5 / Tips / EI וכו׳ לפי אישור מוצר). במקביל נשמרת משמעת **§6.3** — בדיקות ממוקדות לפי סיכון בכל יחידת מימוש. **אין** לעכב מסלולי מימוש בגלל אבן־דרך זו; **אין** להרחיב יחידות מימוש (כולל G4 שכבר נסגר) «למען» Testing & Quality. **אינו מחליף** את **Unified System-Wide Audit & Verification** (לעיל) — TQ בא אחרי מסלולי מימוש לפיילוט; ה־Audit המערכתי בא לפני יישום פערים רחב.

**מיקום ברצף:** אחרי השלמת מסלולי המימוש המתוכננים הרלוונטיים לפיילוט (ובכלל זה אחרי סגירת פערים שאושרו מתוך ה־Unified System-Wide Audit), **ולפני** סגירת שער **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** ולפני **Pilot Readiness (§שלב 6)**. לא המשימה הפעילה הבאה. **TQ תורם ראיות** לשער האימות המקיף — **אינו** סוגר אותו לבדו ואינו מחליף את קריטריוני היציאה שלו.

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

### שלב — Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate (חובה; **NOT COMPLETE**)

**Status:** **NOT COMPLETE.** Mandatory **release gate before any Pilot approval**. Passing existing suites alone does **not** close this gate. Do **not** mark Lucy **Pilot Ready** until this gate has been explicitly reviewed and approved.

**Principle:** Prove Lucy as **Unified Personal Intelligence** (§1.1) across the full production capability inventory — individual layers **and** cross-layer integration — with honest Strong / Partial / Missing / Inconclusive evidence. Prefer **sufficient** evidence over a large hard-to-maintain suite. Preserve partial and inconclusive results; never upgrade to PASS without required evidence.

**Placement in sequence (mandatory):** After **Unified System-Wide Audit** baseline + controlled critical gap closure, and after **TQ** may contribute hardening/evidence, **and before** closing **Pilot Readiness (§שלב 6)** / Pilot approval. Distinct from:

| Milestone | Role vs this gate |
|-----------|-------------------|
| **Unified System-Wide Audit** | READ-ONLY inventory / baseline / prioritized gaps — **feeds** this gate; **does not** equal validation complete |
| **שלב TQ** | Quality hardening session — **contributes** evidence; **does not** alone satisfy exit criteria |
| **Individual suite PASS** | Local evidence only — **never** sufficient to mark this gate or Pilot Ready |
| **שלב 6 — Pilot Readiness** | **Product / operational checklist** that **consumes** this gate’s result — **does not** own validation evidence, sufficiency, or validation exit criteria; **cannot override** a failed or incomplete gate |
| **WA-Templates-P0 / cloud** | Separate infra/product prerequisite still mandatory before pilot messaging outside 24h window — **orthogonal** to this validation gate’s inventory work |

**Do not start** broad test expansion or mark Pilot Ready from this docs unit. First execution steps remain: inventory → coverage matrix → map existing tests → gaps → sufficient-proof definitions → prioritize → then focused tests.

#### 1. Required validation scope (minimum inventory)

Cover the complete production capability inventory, including at minimum:

- **Understand:** intent, context, ambiguity, conversation interpretation.
- **Remember:** persistence, retrieval, updates, conflicts, freshness, application.
- **ESD / Context:** completeness, relevance, freshness, precedence, truncation, exact model injection.
- **External Intelligence:** source discovery/selection, provenance, reliability, retrieval, freshness, expiry, cache, force-refresh, conflicting sources, uncertainty, hallucination prevention, personal relevance — **standalone track** (see §4 below); UWM success ≠ EI complete.
- **Tasks, Reminders, Lists:** lifecycle, recurrence, synchronization, authorization, execution.
- **Proactive Intelligence:** Soft Try, Tips, relevance, cadence, suppression, learning, consent.
- **PIE:** initiative arbitration, slot ownership, cooldowns, suppression.
- **Backend:** authorization, validation, persistence, idempotency, scheduling, enforcement.
- **Delivery:** sending, retries, failures, delivery status, observability.
- **Cross-capability orchestration** and **multi-user / timezone** behavior.

This is a **minimum**, not a ceiling — discover and include other production mechanisms during the audit.

#### 2. Two mandatory coverage levels

**Level 1 — Individual capability/layer validation**  
For every production capability, prove independently: input/context integrity; persistence/retrieval where applicable; freshness/conflict handling; model interpretation where applicable; authorization and deterministic enforcement; execution and observable outcome.

**Level 2 — Cross-layer Unified Intelligence validation**  
Realistic multi-capability scenarios, including at least: Memory + EI + Profile/Tasks; conversation understanding + Memory + future-turn application; Model judgment + PIE + Backend enforcement; multi-action and linked task/reminder flows; proactive suggestions / refusals / later explicit requests; external retrieval then authorized action; contradictory, stale, incomplete, and changing information.

Do **not** treat individual component success as proof of integrated intelligence.

#### 3. External Intelligence — standalone mandatory test track

Do **not** bury EI under UWM or treat successful UWM infrastructure tests as complete EI coverage.

Cover multiple external-data domains and validate: source discovery/selection; provenance and reliability; freshness, expiry, changed/cancelled information; retrieval quality; cache TTL, singleflight, force-refresh; conflicting sources and uncertainty; model interpretation and hallucination prevention; relevance to Memory, Profile, Tasks, and family context; consent/authorization before actions; monitoring, change detection, notifications; end-to-end outcomes across domains.

**Distinguish** deterministic infrastructure tests from Live model-judgment tests.

#### 4. Mandatory test types (A–D)

For each relevant capability, classify evidence under:

| Type | Proves |
|------|--------|
| **A. Context Integrity** | What was stored, retrieved, and injected |
| **B. Model Judgment** | Whether the actual model interpreted context and decided appropriately |
| **C. End-to-End** | Full persistence/retrieval → model → PIE/Backend → final response/action |
| **D. Deterministic Execution** | Authorization, validation, persistence, scheduling, idempotency, delivery |

Live is **mandatory** where actual model judgment or cross-layer model integration must be proven. Do **not** force deterministic infrastructure tests Live unnecessarily.

For every relevant Live model-in-the-loop test, capture three privacy-safe checkpoints:

1. **CP1** — Exact Context actually injected into the model  
2. **CP2** — Raw Model output before PIE/Backend processing or enforcement  
3. **CP3** — Final response and/or actual action performed  

#### 5. Test design and evidence quality

- Use **controlled contrastive** scenarios (change one meaningful context input; verify decision changes when appropriate).
- Do **not** require one exact wording/channel when multiple outcomes are valid; **silence may be correct**; do not force a proactive offer after every ordinary action.
- Preference/suppression claims need a **positive baseline** without the suppressing context.
- Classify each capability/dimension: **Strong** · **Partial** · **Missing** · **Inconclusive**.
- Also distinguish: context-only · model-judgment · execution-only · end-to-end · permissive/over-constrained · missing baseline · stale/contradictory context · candidate improvement/retirement.

#### 6. Execution sequence (mandatory order)

1. Audit the complete production capability inventory.  
2. Build the unified coverage matrix.  
3. Map existing tests and artifacts to each required responsibility.  
4. Identify genuine evidence gaps and duplicate/low-value tests.  
5. Define sufficient proof for each capability and integration boundary.  
6. Prioritize missing and critical gaps.  
7. Only then implement focused tests and run validation.  
8. Fix meaningful defects at the responsible layer and add focused regression coverage.  
9. Produce the final evidence-based readiness report.  

#### 7. Final exit criteria

The gate can close **only** when:

- production capability inventory is complete;  
- every **critical** capability has sufficient individual-layer evidence;  
- critical cross-layer scenarios have sufficient integration evidence;  
- External Intelligence has **independent** and **integrated** coverage;  
- required Live model-judgment evidence exists;  
- deterministic execution and E2E evidence is sufficient;  
- critical defects are fixed and regression-tested;  
- remaining limitations and accepted risks are explicitly documented;  
- a final readiness report provides evidence and an **explicit recommendation**.  

Any unresolved **critical** gap **blocks Pilot approval**.

#### 8. How existing evidence maps into this gate (inputs — not closure)

| Existing evidence | Maps into | Status vs gate |
|-------------------|-----------|----------------|
| **Unified System-Wide Audit** (accepted baseline) | Inventory / matrix seed; gap prioritization | **Partial** input — not validation complete |
| **CP1–CP3** harness + first suite wirings (`a4a4a25`, `ea48734`, `c9dcd51`) | Type A/B/C Live checkpoint standard; Act / Soft Try / Memory / EI-P0 suites | **Partial** — CP1 still PARTIAL; not all Live suites wired; Live re-runs not universal |
| **EI-P0** + **EI fault-injection T1–T6** (local) | EI deterministic infra + honesty/fault facets | **Partial** EI track — **not** multi-domain Live EI complete; UWM ≠ full EI |
| **UWM / Hapoel** Live 4/4 (`18529c6` local; not pushed) | One EI domain (web_monitor) + model extract/validate | **Partial** domain evidence inside EI track |
| **UPI / NI-B4-P0**, G1/G2, Memory filing Live | Remember / understand / personalization facets | **Partial** — significant integration proof ≠ full §1.1 complete |
| **Soft Try / Tips / H1b / G4 / G5 / PIE** Live+offline | Proactive + PIE Level 1/2 slices | **Partial** — Soft Try Share theme limitations; Tips-P0b NO-GO; silence valid |
| **Act shopping-intent-persist**, Task–Reminder A+B / Keep-Clock | Lists/tasks/reminders lifecycle + sync | **Partial** — standing-move / some atomicity not claimed |
| **Orch-Outcome-P0**, WA-Invite-P0 | Orchestration outcomes; delivery markers | **Partial** — Templates / full WA E2E still open |
| **docs/qa** tracks (ENGINE / MODEL_APPLY / LIVE_*) | Deterministic + Live corpora infrastructure | **Partial** — corpus PASS ≠ this gate; WhatsApp Graph often stubbed |

#### 9. Scope discipline for this milestone entry

Documenting this gate **does not** authorize implementation, broad test execution, production changes, or Pilot approval. Reuse existing harness/recorder; **no** new test framework or recommendation engine without proven need (§6.3 / System-Wide Audit reuse rule).

### שלב 6 — Pilot Readiness (product / operational checklist)

**Role:** Product and **operational** readiness checklist for launching a controlled pilot. This stage **consumes** the result of **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** — it does **not** own validation evidence, evidence sufficiency, or validation exit criteria.

**Hard rule:** Stage 6 **cannot override** a failed or incomplete Comprehensive Validation Gate. No Pilot approval while the gate is **NOT COMPLETE** or has unresolved critical validation gaps — regardless of operational checklist progress.

**שערי קדם (חובה):**

1. **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** — explicit review + approval with readiness recommendation (sole owner of validation evidence / sufficiency / exit criteria).  
2. Supporting inputs that **feed** the gate (not substitutes): System-Wide Audit baseline + approved critical gap closure; TQ evidence contribution when run.  
3. Separate infra / messaging prerequisites when required for the pilot channel: **cloud Lucy** + **WA-Templates-P0** (template-capable WhatsApp business account) before business-initiated WhatsApp outside an open 24h window — see Templates lock; push/deploy remain separately authorized.

**Product / operational checklist (after a closed Gate — not a second validation suite):**

- Pilot cohort and commercial shape: up to ~100 users; free trial without credit card; registered trial users get full Lucy capabilities; sharing/invites require recipient registration.  
- Launch channel readiness: production deploy target, secrets/env, outbound WhatsApp policy, reminder fire policy, kill switches.  
- **WA-Templates-P0 / 24h window** operational readiness when the pilot sends business-initiated messages outside the customer-care window (known and acquisition).  
- Privacy / authz / multi-user isolation operational controls (including Mashov/SmartSchool secrets handling and External Lookup quotas in production config).  
- Support / incident posture: how delivery failures, partial outages, and external-source empty/fail states are handled operationally (on-call, logging) — **not** a re-run of Gate Level 1/2 evidence.  
- Success metrics to **observe in pilot** (not Gate PASS criteria): Activation · First Real Saved Value · retention · Discovery/Tips value · personalization quality · initiative relevance/decline · actual send success vs backend-only success.

Validation of Understand / Remember / ESD / EI / Act / Soft Try / Tips / PIE / Backend / Delivery / cross-layer UPI remains **exclusively** under the Comprehensive Validation Gate.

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

**שער פעיל:** System-Wide Audit **accepted as baseline**; controlled gap closure **one unit at a time**. **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** = **mandatory before Pilot** · status **NOT COMPLETE** (docs entry + review corrections — **do not** mark Pilot Ready; **do not** expand suites for this gate yet; Stage 6 **cannot override** an incomplete gate). **M7** send-time media grouping — Official1-live flag **on**; **Live backend behavioral L1–L3 PASS** (2026-12-08; Graph uploads + HMAC-signed Live webhook; **not** WhatsApp Desktop; hard batch-open cap **15s**) — see §7 «M7». **File/Photo Intent P0+P1** — **COMPLETED locally** (P1 `0711ae787dfb699ea982f09ae89a77217d28e9e0` · P0 harness `358f72a1a7e5cb50a9faddf13b9bf07c78388f08`); **not pushed / not deployed**; `lucy:sync-prompt` **not** run — see §7 «File/Photo Intent». **F19** household shared-list delete — local commit `a790601` (**not** pushed). **Hapoel/UWM** `18529c6` + **F5b** `2319e15` + **P0c** `48c2101` + **P2** `ae8d461` + **SEM** `370896d` + **P-Out** `b4a3fea` **on origin** (**not deployed**). **CP1–CP3 gap-fix CLOSED** (`c9dcd51` — harness + four suite wirings; local Live CP evidence retained / not re-run; CP1 PARTIAL) — **separate** from EI fault. **EI fault-injection T1–T6** evidence **accepted** (local offline + eval-db stub-LLM; not committed) — see §7 «EI fault-injection T1–T6». Soft Try / Tip Share Live unit **closed with limitations** (owner-only familiarity `23c83f6`; S1 PASS; S2 PASS; S3 `pass_model_avoided` — not Backend `soft_try_suppressed` Live proof; Soft Try settlement spies/Live scoring SoT committed `ca7a96c`/`ea48734`; S2 loss fingerprint offline test **uncommitted WIP**). H1b Tip-Contract `6aadcb6` + genuine-silence Live **closed**. **Model-led Tips Stage A+B** — **`3bd6874`** on **Official1-live** `live/feat/reminder-recurrence` (offline **69/69**); **not pushed / not deployed**; Live Tip DB + Lucy prompt sync **outstanding**; tip-unit-only push **BLOCKED**. A+B `b63991e` + Keep-Clock `0775a8a` + WA-Invite `9d66e15` + Orch `04c62b1` **on origin**. **Task–Reminder Synchronization Policy** locked. Product lock: **any** business WhatsApp outside open 24h window → Meta-approved **Template** (known **and** unknown/acquisition). **WA-Templates-P0 = mandatory before pilot** but **deferred** until cloud + template-capable WhatsApp business account. Planner / Tips-P0b = **NO-GO**. Do **not** start multiple gaps in parallel. **Deferred local WIP:** Soft Try stale-show · F1 DeliveryAttempt sourceKey · Prospect cold first-value · Soft Try hunks in `chat.service.ts` / `show-button-dump.ts`. **Active next:** **Pending explicit approval.**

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
- **NI-B4 Audit (סגור, 2026-11-28)** — ראה §7 «NI-B4 Audit».
- **NI-B4-P0 Unified Personal Intelligence coverage (סגור, 2026-11-28)** — ראה §7 «NI-B4-P0».
- **Tips & Continuous Onboarding Audit (סגור read-only, 2026-11-28)** — ראה §7 «Tips-Audit». **לא מאשר יישום**.
- **Tips-Discovery (סגור read-only, 2026-11-28)** — ראה §7 «Tips-Discovery».
- **Tips-P0a (סגור, committed `a95a54c`, 2026-11-28)** — ראה §7 «Tips-P0a».
- **Tips-P0b Deep Architecture & Gap Mapping (סגור read-only, 2026-11-28)** — ראה §7 «Tips-P0b-Audit». **לא מאשר יישום P0b**.
- **H1 Feasibility Audit (סגור read-only, 2026-11-28)** — Model-led Hybrid feasible; Soft Try already hybrid channel.
- **H1a Compact Capability Knowledge inject (סגור, committed `9858c80`, 2026-11-28)** — ראה §7 «H1a».
- **§1.3 Bounded Intelligence Architecture (מתועד docs-only, 2026-11-28)** — עקרון מחייב; ראה §1.3.
- **Prompt Architecture & Token Efficiency Audit (סגור read-only, 2026-11-28)** — ראה §7 «Prompt Architecture Audit». **לא מאשר יישום.**
- **M7 — WhatsApp send-time media grouping Live backend behavioral L1–L3 (PASS, 2026-12-08)** — ראה §7 «M7».
- **File/Photo Intent P0+P1 (COMPLETED locally, 2026-12-08)** — P1 `0711ae7` · P0 harness `358f72a`; **not pushed / not deployed**; ראה §7 «File/Photo Intent».
- **Generic Monitoring & Notification Architecture (closure pass, uncommitted, 2026-12-10)** — S5 engine path retained (prior Live **17/17** not re-run this pass); Mashov grades use existing `expr` on `StructuredEvalFact`; three decisions locked in `docs/ONGOING.md` (composite hold-once, same-poll one notification / first-event action only, fixed-title one task per watch); **not committed / not pushed / not deployed**; prod watches untouched — §7 «Generic Monitoring & Notification Architecture».

### Generic Monitoring & Notification Architecture (IMPLEMENTED & LIVE-VALIDATED locally — uncommitted, 2026-12-10)

**סטטוס:** **IMPLEMENTED & LIVE-VALIDATED locally (uncommitted)** on `feat/reminder-recurrence`. **Not committed. Not pushed. Not deployed.** Production DB and active production watches (including Hapoel Petah Tikva `ddc2de5f`, daily weather alerts, Mashov watches) **untouched**. Comprehensive Validation Gate remains **NOT COMPLETE**.

**עקרון Reuse-First (0 טבלאות חדשות, 0 מנועים מקבילים):**
- **Time Zones & DST:** Generic IANA helpers promoted into `shared/src/jerusalem-time.ts` + threaded through `shared/src/recurrence.ts`, `shared/src/reminder-interval.ts`, `reminder.service.ts` (`Reminder.scheduleTimeZone` / `wallClockIntent` + first-fire calculation in `resolveReminderFireAt` / `resolveRecurringFireAt`), `reminder-fire.ts`, and `semantic-web-monitor.service.ts` (`formatUwmEventWallForBody` showing both event TZ and recipient TZ when different).
- **Independent Dimensions (`WatchMonitoringMeta`):** `lifecycle: { mode: "one_time" | "continuous" | "bounded", until?, maxNotifications? }`, `triggerMode: "poll" | "event" | "hybrid"`, `notifyMode: "edge" | "level"`, `leadTimeMinutes`, `catchUpGraceMinutes` across all `compose_condition` variants (check cadence decoupled from notification count via `monitorState.notificationsSent` + `ignoreCount: hasCondition`).
- **All Source Categories, Multi-Source Composite & Relative Date Grounding:** External web (`web_monitor`), external APIs (`weather`, `market`, `flights`, `routes`, `sports`), internal integrations (`mashov`, `smartschool`, `git_log`), Lucy internal data (`internal_data`: `tasks` / `shopping` / `custom_list` / `filings` / `reminders` + `internal.*` expr fields), and multi-source `composite` (`and`/`or` across 2..4 child conditions) via `monitoring-adapters.ts`. Every nested child preserves its own independent fields (`dayOffset` including explicit `0` for today / `1` tomorrow / `2` day after tomorrow up to `6`, `place`, `symbol`, `child`, `aspects`, `domain`, `itemId`, `matchKey`, `check`, `op`, `value`); `compose-facts.ts` and `watch-expr.ts` compute and pass `date: targetDateYmd` (`now + dayOffset` in `timeZone`) to `fetchWeatherFacts` so fire-time evaluation, Hebrew body, and `weather_changed` fingerprint ground on the exact target day; `loadChildConditionFacts` passes exact `loadComposeFacts` params per child; `normalizeMarketPriceForLiveQuote` preserves `symbol` + `WatchMonitoringMeta`.
- **Event-Driven Execution:** `applyReminders` parks `fireAt` (post-`until` or `+365d`) for pure `triggerMode: "event"` watches so they save cleanly without polling; `incompleteComposeClocks` in `chat.service.ts` excludes `triggerMode === "event"` so Lucy's confirmation reply is preserved; `fireDueReminders` skips periodic polling for pure `triggerMode: "event"` watches (unless past `until`); `triggerMonitoringEvent` wired fire-and-forget at the end of `applyEmployeeRecords`; `triggerExternalMonitoringEvent` pushes external webhook facts through the exact shared lifecycle/dedupe/`DeliveryAttempt` pipeline.
- **Runtime Prompt & Schema Path:** Updated `LLM.action.json` (`compose_condition.description`) and `buildLucyInstructions` (`WEB MONITOR` + `GENERIC MONITORING DIMENSIONS` in `backend/src/services/chat.service.ts`) so the live model maps all 10 monitoring dimensions (including explicit `day_offset` and per-child composite fields) onto the shared `reminders` schema without SAY≠DO and asks clarifying questions when ambiguous.
- **Stable Identity, Bounded Overdue & Grounded Content (Hapoel root causes fixed generically):** Cross-source phrasing/URL-independent alias merging + rolling same-poll batch dedupe + bound-page `web_page && !eventAt` non-fork fix in `uwm-normalize.ts`; bounded catch-up ceiling (`computeCatchUpWindowMs` max 6h for long leads) + `isObjectivePastCatchUp` + cross-item `canonicalEventPhaseKey` (`notifiedEventKeys`) in `uwm-schedule.ts` / `semantic-web-monitor.service.ts`; grounded bodies skip redundant ungrounded `composeScheduledOutbound`.
- **Delivery Safety & Backward Compat:** Meta Graph `wamid` captured into `DeliveryAttempts.provider_message_id`; `claimDeliverySend` fail-closed outside test missing-table mocks; reusable boolean-state tokens (`weather:wet`, `market:below`, `internal:holding`, `composite:holding`, `expr:holding`) scoped by durable `notificationsSent` so consecutive rainy days (`weather_rain` level) and repeated edge crossings after recovery are never falsely suppressed by `DeliveryAttempt` while preserving crash-recovery and `unknown` fail-closed.

**Evidence (2026-12-10):**
- **Live model-in-the-loop `sendChatMessage` (`workee_test` :5436, `WORKEE_DISABLE_WHATSAPP_OUTBOUND=1`, CP1–CP3 captured):** `tests/generic-monitoring-live.live-sendchat.eval-db.test.ts` **17/17 PASS** across all 10 required Hebrew & English categories: S1a/S1b (one-time/bounded), S2 (independent 6h check + 24h lead + 2026-12-31 end), S3 (indefinite successive events), S4 (internal Lucy tasks by real `itemId`), **S5/S5b/S5c/S5d** (composite with persisted nested `dayOffset: 1` tomorrow HE, `dayOffset: 0` today EN, `dayOffset: 2` day-after-tomorrow Haifa + `market_price(symbol:"TSLA")` HE, `dayOffset: 1` tomorrow London + `market_price(symbol:"TSLA")` EN), S6/S6b (`event` & `hybrid`), S7a/S7b (`edge` vs `level`, S7b also persisted `dayOffset: 1`), S8/S8b (`America/New_York` `scheduleTimeZone` with exact EST `fireAt` + `dayOffset: 0`, NY user watching IL event), S9 (ordinary info via `webLookup`, 0 watches), S10 (ambiguous request → clarifying question, 0 watches).
- **Offline/Unit (post-fix):** **292/292 PASS** across 17 suites (`generic-monitoring-engine.offline.test.ts` 18 + `compose-condition` 49 + `delivery-attempt-f1-o11` 23 + `quiet-poll-false-send` 4 + `watch-once-semantics` 7 + `lucy-dual-incident` 11 + `uwm-wave1-reliability` 10 + `uwm-event-candidate-extract` 12 + `reminders` 53 + `reminder-fire` 21 + `overdue-stale-lifecycle` 21 + `reminder-occurrence-change` 6 + `reminder-recurrence-apply` 9 + `task-move-clock-shift` 9 + `keep-reminder-time` 3 + `llm-config` 22 + `source-encoding` 4).
- **Isolated `eval-db` (post-fix, `workee_test` :5436, WA outbound disabled):** `generic-monitoring-engine.eval-db.test.ts` **12/12 PASS** (incl. #11 composite `dayOffset` routing; **#12** Mashov `mashov_new` + `on_trigger_actions` task execution + per-fingerprint ledger + static-title dedupe on later grade). `watch-trigger-p0-e2e.eval-db.test.ts` **2/2**; `hybrid-ab-delivery-ledger.eval-db.test.ts` **6/6** earlier (pre-existing flakiness on #7 when run in parallel).
- **Live Mashov deferred action (2026-12-10):** `generic-monitoring-mashov-trigger.live-sendchat.eval-db.test.ts` **1/1 PASS** on `workee_test` :5436. Hebrew NL persisted `mashov_new` + owner `on_trigger_actions` task. Fixture fingerprints: first created **1** task; second notified and skipped a second task (`skipped_duplicate_title`). Prior S5 **17/17** not re-run.
- **Mashov structured facts → expr (2026-12-10, uncommitted):** `MashovFacts.grades` copied to `StructuredEvalFact` before Hebrew flatten. Field `mashov.grade` uses the existing `expr` comparator. Event id is per grade slot (child + subject + date + type + grade text) in `Reminders.monitorState.satisfiedEventIds`. Live Hebrew setup **1/1** (`expr` / `mashov.grade` / יואב / מתמטיקה / `gt` 84). **Locked:** (1) composite edge stays `composite:hold` — a new child grade does not notify again; (2) one poll with several qualifying grades is one notification, and `shaAfterSend` (first fresh event id) is the only action fingerprint — other fresh ids are marked seen and never executed; (3) a fixed deferred title stays one task per watch (`skipped_duplicate_title`); no per-grade titles and no new binds. Not pushed, not deployed. S5 Live 17/17 not re-run this closure.
- **Closure regression:** focused suites re-run after the lock; results in `docs/ONGOING.md` «Closure pass». Historical eval-db **12/12** and offline **292/292** lines above are the earlier S5/gap evidence, not this closure’s re-run.
- **Pre-existing unrelated failures observed (not regressions):** `uwm-phase4-identity-schedule.offline.test.ts` (4 cases predating Wave 1 `eventExtractImpl`); `uwm-wave1-send-path.eval-db.test.ts` (2 cases missing offline `eventExtractImpl` stub); `prompt-sources-consistency` / `web-monitor-commitment-wave0` (pre-existing `LLM.config.json` / `LLM.action.json` WIP drift).

**Limitations / Unverified:**
- **`LLM.config.json` / DB Lucy prompt sync (`lucy:sync-prompt`):** Runtime `GENERIC MONITORING DIMENSIONS` + `WEB MONITOR` rules were updated in `buildLucyInstructions` (`chat.service.ts`), which is injected at runtime for protected Lucy and matching workers; `LLM.config.json` / DB `Employees.instructions` sync was not run.
- **Live DST transition firing & real WhatsApp Graph E2E:** Named-TZ DST spring-forward/fall-back arithmetic (`America/New_York`, `Asia/Jerusalem`) is verified deterministically offline (`generic-monitoring-engine.offline.test.ts`), and `S8` Live verified `scheduleTimeZone: "America/New_York"` persisting exact EST `fireAt` (`14:00Z`), but live wall-clock firing across an actual DST boundary and live WhatsApp Graph delivery were not executed (WA outbound disabled).
- Real inbound external webhook HTTP route for third-party push sources is **not implemented** (server primitive `triggerExternalMonitoringEvent` is implemented and `eval-db`-validated; public HTTP route/auth intentionally not added speculatively).
- Existing production Hapoel watch (`ddc2de5f`) and all other production watches remain untouched pending explicit user authorization.

**תיעוד ביצוע:** `docs/ONGOING.md` «Generic Monitoring & Notification Architecture».

### File/Photo Intent — P0 Live Coverage Matrix + P1 SAME-TURN CREATE+FILE (COMPLETED locally, 2026-12-08)

**סטטוס:** **COMPLETED locally** on `feat/reminder-recurrence`. **Not pushed. Not deployed.** `lucy:sync-prompt` **was not run**. Comprehensive Validation Gate remains **NOT COMPLETE**.

| Unit | Commit | Scope |
|------|--------|--------|
| **P1** | `0711ae787dfb699ea982f09ae89a77217d28e9e0` | Same-turn create-and-file prompt/runtime fix (`LLM.config.json` + `LLM.action.json` + `ATTACHMENTS_RULE` in `chat.service.ts`) |
| **P0** | `358f72a1a7e5cb50a9faddf13b9bf07c78388f08` | Five-arm Live Coverage Matrix harness (`attachment-intent-regressions.live-sendchat.eval-db.test.ts`) |

**Production instruction path (critical):**
- Runtime **`ATTACHMENTS_RULE`** (appended for Lucy engine turns) is **required** for production-path SAME-TURN CREATE+FILE behavior — JSON-only prompt edits are **not** sufficient alone.
- `LLM.config.json` / related prompt JSON remain **SoT / seed alignment** (new Lucy / after explicit sync).
- `LLM.action.json` **`systemMessage` prose is not** the runtime instruction path (response_format / schema only for that surface).
- **`lucy:sync-prompt` was not performed** in this unit stream — Live/prod Lucy DB instructions may still lag local SoT until an authorized sync.

**Evidence previously obtained (not re-run during Unit 3 docs):**
- P0 five-arm matrix **5/5** (includes post-P1 **P0-3** SAME-TURN create+file).
- Full attachment-intent Live suite **13/13**.
- Destination-ladder offline **4/4**.

**Known limitation (P0-1):** contact/attachment **DB link can succeed** while spoken verification may still **report failure** — UX quirk retained; not claimed fixed.

**Not claimed:** push; deploy; prompt sync; closing Comprehensive Validation Gate; WhatsApp Desktop / album E2E.

**תיעוד ביצוע:** `docs/ONGOING.md` «File/Photo Intent».

### M7 — WhatsApp send-time media grouping (Live backend behavioral L1–L3 PASS, 2026-12-08)

**מה זה:** אופציונלי `WHATSAPP_MEDIA_GROUP_BY_SENT_AT` — קיבוץ לפי `sentAt` + חלון (ברירת מחדל 10s) מעבר ל־idle 3s, בלי לעבור את תקרת **15s** מפתיחת ה־batch (`MEDIA_BATCH_MAX_MS`).

**סטטוס:** Official1-live רץ עם הדגל **on** (`.env` חי בלבד — **לא** ב־git). Offline + eval-db (harness flag-on) התקבלו קודם. **Live backend behavioral validation L1–L3 = PASS** (2026-12-08).

**שיטת Live:** Graph media uploads + בקשות webhook חתומות HMAC (`X-Hub-Signature-256`) ל־Live API (`/api/whatsapp/webhook`) — אותו נתיב webhook → batcher → download → `sendChatMessage`. **לא** בוצעה בדיקה דרך WhatsApp Desktop.

| Arm | תוצאה | ראיות מספריות |
|-----|--------|----------------|
| **L1** | **PASS** | שלוש תמונות אותו `sentAt`, הגעה ~5s זו מזו; `pending=1→2→3→4`; `chat_start … files=3`; **3** Attachments + **3** links → **1** filing (`67415f8d` / `M7L1-…`); בלי כפילויות |
| **L2** | **PASS** | קובץ אחרי חלון הקיבוץ; `files=1`; filing נפרד (`8c6036d2`); L1 נשאר עם **3** links |
| **L3** | **PASS** | קובץ יחיד; `files=1`; **1** Attachment + **1** link → filing (`07162ae8`) |

**לא נטען:** album-ID parser; WhatsApp Desktop / consumer multi-select E2E; File/Photo **intent** product bugs; deploy של commit חדש ל־M7.

**תיעוד מוצר:** `docs/features.md` §16 · `docs/ONGOING.md` «M7».

### Prompt Architecture & Token Efficiency Audit — (**CLOSED read-only, 2026-11-28**)

**משימה מאושרת:** Audit בלבד. אין שינוי קוד/Prompt/Schema/DB; אין Commit/Push/Deploy/restart/migration; Tips-P0b לא התחיל; WIP לא נגע.

**ורדיקט מנהלים:** ~97K הוא **full-turn provider `input_tokens`** על `gpt-6-luna` (instructions + JSON schema + liveFacts + history + message) — **לא** «prompt של Lucy בלבד» ולא H1a. הארכיטקטורה **יכולה** לצמוח בלי prompt בלתי־מוגבל **אם** ממשיכים את כיוון Oct (Kernel / packs / thin schema / per-turn facts) דרך **פישוט מנגנונים קיימים** — במיוחד dedupe של runtime join. **אין** צורך במנוע prompt חדש. Cache משפר economics (עד ~98% cached ב־warm turn) אך **אינו** פותר מורכבות/תחזוקה (~276k chars instructions + ~62k schema).

#### 0. Cumulative prior work (Oct 20–24) — not greenfield

| Intended (audit/plans Oct) | Status today |
|----------------------------|--------------|
| **Kernel** (short stable core) | **Not implemented as a separate short kernel** — `LLM.config.json` `systemMessage` remains a large encyclopedia array (~131k chars now; ~72k at `04cfb2e`) |
| **Composable Capability Packs** (attach by flags) | **Not implemented** as loadable packs — domain rules still baked into file + `workerTargetingInstructions` / Lucy extras. QA “packs” = eval suites, not runtime packs |
| **Thin Schema Companion** | **Partial** — schema is `LLM.action.json` → `text.format` only (no `tools[]` on main chat); schema still thick (~62k chars; ~35k at `04cfb2e`) with long Hebrew scenario prose |
| **Per-turn Facts** | **Implemented** — `liveFacts` via `composeTurnContext`; excluded from stored OpenAI conversation (`createLiveFactsResponse` / `store:false`) so history prefix stays cacheable (`llm-client.ts`) |
| **Hierarchy Kernel > Capability > Examples > Personality** | **Not enforced** — no explicit priority layer; last/loudest rule wins |
| **Slice A / Track A join dedupe** | **Slice A done** (`f5c5642`); **Slice B done** (`4d68fc9`; VD §6→registry; on origin); Soft Try SoT done; further Track A stop-gated |
| **Stage 2 FACTS_RULES in instructions** | **Implemented** — rules ride in instructions; fact blocks data-only (`rulesInInstructions`) |
| **`buildLucyInstructions` single path** | **Implemented** — shared by production + evals (`chat.service.ts`) |
| **`04cfb2e` DECISION & FOCUS / live domains** | **Landed** — then catalog continued to grow (Soft Try, EI, Voice, missions, …) |

**Commit anchor:** `04cfb2e55ff0686d9be9eec3526aebee353c5779` (2026-10-24) — decision prompts + Places/Routes + offline QA; **not** the Kernel/Packs refactor itself (that was the audit/plan direction in the same window).

#### 1. Actual production request path

```text
sendChatMessage (chat.service.ts)
  → llmConfigForDigital + getOrCreateConversation
  → composeTurnContext → liveFacts
  → buildLucyInstructions → instructions
  → client.createResponse (llm-client.ts)
       liveFacts present (always in chat) → createLiveFactsResponse
         → conversations.items.list (history)
         → toStatelessResponsesBody
         → OpenAI responses.create  { model, instructions, input:[…history, facts+message], store:false, text.format, reasoning? }
         → append only plain message + reply to conversation (facts NOT stored)
  → recordLlmUsage → LlmUsages
```

**Wire components:** `model` / `instructions` / `input` (history + this-turn liveFacts+message) / `text.format` (JSON schema from `LLM.action.json`) / `reasoning.effort` (gpt-6) / optional images. **No `tools[]`** on main chat.

**Debug caveat:** `buildOpenAiRequest` / `workeeOpenAiRequest` approximates conversation-bound body — **≠** live-facts wire shape.

#### 2. Token breakdown

| Component | Evidence kind | Size / tokens |
|-----------|---------------|---------------|
| File `systemMessage` (Lucy encyclopedia) | Measured chars (loadLlmConfig) | **130,983** chars ≈ **~33k** tok/4 heuristic |
| Runtime Lucy extras (`buildLucyInstructions` beyond file) | Measured chars (offline assemble 2026-11-28) | **145,266** chars ≈ **~36k** tok/4 |
| **Assembled instructions** | Measured | **276,249** chars ≈ **~69k** tok/4 |
| JSON schema (`text.format`) | Measured | **62,441** chars ≈ **~16k** tok/4 |
| Heuristic instr+schema (no facts/history) | Derived | ≈ **~85k** tok/4 |
| liveFacts typical / empty | Heuristic dump `.tmp-tokens` (2026-11-18; stale vs Soft Try/CK) | ~15.5k / ~8.1k chars |
| H1a CK (`SPEAKER_CAPABILITY_KNOWLEDGE`) | Heuristic `estimateFactBlockTokens` | **~120–134** (≤200 budget); **not** in instructions |
| HELP_MEMORY / ESD / tips / clock | liveFacts (variable) | Small vs instructions; turn-suffix |
| Conversation history | Provider + replay | Grows; plain messages only (facts excluded) |
| **Full-turn input** | **Provider** H1a Live | **97,060** / **97,521** (`gpt-6-luna`) |
| Cached / uncached | **Provider** | Turn1: **94,887** cached / **2,173** uncached; Turn2: **0** cached / **97,521** uncached |
| Output | **Provider** | **387** / **449** |

**Why ~97K:** Dominated by **always-on assembled instructions + schema** (~85k heuristic) plus liveFacts + history + message; tokenizer ≠ chars/4 so provider lands ~97k. **H1a adds ~120 heuristic tokens** — negligible. **Do not** treat 97k as Lucy-authored prose alone (schema + history + facts included).

**Stable vs variable vs repeated:**
- **Stable (cache prefix):** instructions + schema + prior history messages (when conversation id / prefix unchanged)
- **Variable each turn (uncached suffix):** liveFacts (SESSION_CLOCK, ESD, HELP_MEMORY, CK, tips, …) + current user message
- **Repeated across layers (cost + conflict risk):** LIVE DATA ONLY (4×), BY LINE NUMBER (9×), DECISION & FOCUS (7×), RETRIEVAL CONTRACT (9×), APPLY FEEDBACK (8×), CAPABILITIES ASK (2× — registry block in both `buildLucyInstructions` and `workerTargetingInstructions`)

#### 3. Prompt architecture findings

- **Always-loaded:** full file encyclopedia + nearly all Lucy runtime extras + full JSON schema + member capability catalog rules + OPEN_JOBS + MISSIONS + Soft Try/OPPORTUNITY prose + live-domain targeting.
- **Conditional:** consult envelope; thin custom-worker path (no Lucy engine); attachments/images; prospect/invite blocks; guest branches exist but `guestSpeaker` forced `false` in assembly (dead on this path — real guest UX is separate `לוסי-אורח` / `GUEST_LUCY_INSTRUCTIONS`, not those ternaries).
- **Coupling:** new capabilities (Soft Try, EI `web_lookup`, missions, Voice, …) extend **central** `LLM.config.json` and/or Lucy extras — not modular packs. H1a correctly put **familiarity** in liveFacts (CK), but **policy** for Soft Try still lives in central extras. **Two capability id spaces:** `capabilities.registry.ts` (prompt catalog) vs Soft Try/H1a/tips familiarity catalog (`lists` vs `custom_list`, etc.) — coupling hazard.
- **Duplication / drift risk:** triple teaching (file + runtime extras + fact-reading rules); capability registry appended twice; Soft Try / CHANNEL SPLIT / VALUE DISCOVERY restated across LLM §4–§6 + ~7k runtime `OPPORTUNITY` + registry rule; Oct “one source per rule” **not achieved**.
- **Dominant always-on mass (source/heuristic, continuation pass):** LLM §4 Core semantics ~85k; `workerTargetingInstructions` ~67k emitted (incl. EI/live-domain recipes ~32k always-on); `OPEN_JOBS_RULES` ~15k; `OPPORTUNITY` Soft Try ~7k; ATTACHMENTS mirrored file+runtime.
- **Growth since `04cfb2e`:** systemMessage **~72k → ~131k** chars; schema **~35k → ~62k** chars (`response_format` stringify; full `LLM.action.json` file larger) — catalog grew with product, without Kernel shrink.
- **Stale dump caveat:** `.tmp-tokens/instructions.txt` (2026-11-18) lacks Soft Try/OPPORTUNITY/`web_lookup`/H1a — ballpark only; current assemble measure + H1a provider usage are authoritative for this audit.

#### 4. Caching & economics

- **Model (config):** `gpt-6-luna`, `temperature: 0`, `reasoningEffort: "medium"` (`LLM.config.json`; employee DB may override).
- **Usage extract:** `usage.input_tokens` includes `cached_tokens`; `extractUsage` ← `input_tokens_details.cached_tokens` (`llm-client.ts`).
- **Cost formula:** `(uncached×inputPer1m + cached×cachedInputPer1m + output×outputPer1m) / 1e6` (`llm-usage.service.ts`). `cacheWritePer1m` seeded but **unused**.
- **Seeded prices** (`prisma/migrations/20260930130000_llm_model_prices`): luna **$0.10 / $0.01 / $0.50** per 1M (input / cached / output).
- **Derived cost (not recorded in H1a dump `costUsd`):** Turn1 ≈ **$0.00136**; Turn2 (cold) ≈ **$0.00998**. Actual DB `LlmUsages.costUsd` for that run **not proven** in this audit.
- **Cache stability factors:** stable instructions+schema; deterministic history replay; liveFacts excluded from storage; conversation rotate → cold cache; schema/instruction churn → prefix break. Warm hit can be excellent; cold turn pays full input rate.

#### 5. Scalability vs Bounded Intelligence (§1.3)

| §1.3 requirement | Achievable by simplifying existing mechanisms? |
|------------------|-----------------------------------------------|
| Small stable Core | **Yes** — shrink/split `systemMessage` + stop growing extras; **no new engine** |
| Relevance-loaded personal context | **Mostly yes** — liveFacts path exists; ESD/HELP_MEMORY/CK already turn-scoped |
| Modular Capability Knowledge | **Partial** — H1a CK good; capability **policy** still monolithic |
| Specialized instructions on demand | **Not yet** — domains always in central prompt; packs not wired |
| One authoritative source per rule | **No today** — Track A dedupe is the cumulative next step |
| Measurable budgets | **Yes** — provider usage + char/heuristic assemble metrics already available |
| Cache ≠ complexity fix | **Confirmed** — warm economics good; maintainability still poor |

#### 6. Ranked recommendations (not approved)

| Rank | Finding / action | Impact | Risk | Effort |
|------|------------------|--------|------|--------|
| 1 | **Track A / Slice A:** Lucy runtime join dedupe — start with **single capability-registry emission** (~2.6k×2 waste), then remove near-copy LIVE DATA / BY LINE / DECISION / Soft Try SoT mirrors | High (tokens + conflict surface) | Low→Medium | Low→Medium |
| 2 | Soft Try **one authoritative copy** (LLM §4 vs runtime `OPPORTUNITY`) — after/within Track A; Live Soft Try + Act non-reg | High maintainability | Medium | Medium |
| 3 | Stop adding new product rules to both file **and** extras; one authoring surface for each rule | High (maintainability) | Low if discipline only | Low |
| 4 | Thin schema companion — move scenario trees out of `LLM.action.json` descriptions into policy file once | Medium–High | Medium (schema eval fingerprints) | Medium–High |
| 5 | On-demand EI / OPEN_JOBS packs — **after** Track A + budgets (high regression surface) | High long-term | High | High |
| 6 | H1b / Tips-P0b — only if still needed after Bounded Intelligence slices; **not** the first prompt unit | — | — | — |

**Smallest safe first implementation unit (proposed only):** **Track A / Slice A — Lucy runtime join dedupe** (Oct plan Phase 3), with **registry single-emission as the lowest-risk first cut**, then Soft Try SoT / other near-dupes; preserving DELETE WHEN CLEAR / Act / G6 / Soft Try channel split; measure before/after assembled chars + provider input/cached; regression per §6.3 (offline constraints + Act persist + tips-phase1 as warranted). **Not** a new prompt engine. **Not** Tips-P0b.

**Proposed measurable budgets (for a future impl unit):** assembled instructions chars/heuristic tokens; schema chars; liveFacts typical chars; provider `input` / `cached` / `uncached` / `output` / `costUsd`; CK ≤200 heuristic retained; Act shopping-intent-persist + tips non-reg gates.

**Preserve:** privacy G6, authz/owner scoping, DDA/Model→ACTION→Engine, Act reliability, H1a CK inject, liveFacts cache design, thin custom-worker envelope.

#### Unresolved questions

1. Exact **provider** token split by component (instructions vs schema vs facts vs history) — no wire-body tokenizer dump in this audit.
2. Whether production **DB** `Employees.instructions` for Lucy equals current file (Inherit drift).
3. Root cause of H1a Live **turn2 cached=0** (new conversation / rotate / prefix break / suite isolation).
4. Actual **`costUsd`** rows written for H1a vs derived seed prices.
5. Whether `llm-config.test.ts` substring freezes still block Track A (Oct finding).

**סטטוס:** Audit **סגור**. יישום Track A / Bounded Intelligence slices / H1b / Tips-P0b — **לא מאושרים** עד אישור מוצר מפורש.

### Prompt Architecture Consolidation Plan — (**CLOSED read-only, 2026-11-28**)

**משימה מאושרת:** תוכנית מצטברת בלבד (לא יישום). Guardrails: אין greenfield rewrite; Evidence Before Change; Smallest Useful Change; Incremental Delivery; Stop When Good Enough.

**ורדיקט:** אחרי Slice A/B, **אין** לפתוח תוכנית Kernel/Packs/thin-schema/collapse-extras. היחידה הבאה המוצדקת היחידה = **Soft Try SoT** (כפילות מוכחת: `LLM.config` Soft Try/CHANNEL ~12 אזכורים + runtime `OPPORTUNITY` ~7.3k chars) בסגנון Slice B — ואז **עצירה ומדידה מחדש**. Cache ≠ פתרון ארכיטקטורה.

**מידות post-A/B (vitest assemble):** systemMessage **130,262**; assembled **273,370** (~−2.9k vs pre-A/B ~276k); registry **1× / 3,025**; schema **62,457**; heuristic instr+schema ~**84k** tok/4; provider full-turn עדיין ~**97k** (H1a Live, לא נמדד מחדש ביחידה זו).

**GO (אז):** Soft Try SoT כיחידה יחידה. **NO-GO:** Kernel extract, Capability Packs loader, thin-schema mega-cut, `prompt_behavior_refactor` full collapse, reopen A/B, TQ.

**Artifact:** canvas `prompt-architecture-consolidation.canvas.tsx`.

### Soft Try SoT — (**COMPLETED, 2026-11-28, committed; on origin**)

**היקף:** `export const SOFT_TRY_OPPORTUNITY_RULE` = SoT ל־CHANNEL SPLIT / G4 / decline-suppress-lift; `LLM.config` Stage D + STRUCTURED LIST HOW + soft-signal → pointers; STRUCTURED LIST BAR/ON APPROVAL/illustration נשמרו. אין PIE/engine/schema/Tips/EI/Act/DB sync.

**מידות:** assembled **273,370 → 273,346** (−24); systemMessage **130,262 → 130,238**.

**ראיות:** offline Soft Try SoT + complementary + registry **17/17**; Live G4 Soft Try **6/6**; Act shopping-intent-persist **10/10**. Tips-phase1 / provider ~97k **לא** הורצו מחדש.

**Stop gate:** **אין** יחידת Track A נוספת עכשיו — החיסכון בטוקנים זניח; הערך היה SoT/conflict. דורש ראיה חדשה לפני near-copy / Kernel / packs.

### Tips-Audit — Tips & Continuous Onboarding (read-only, 2026-11-28)

**משימה מאושרת:** Audit בלבד. אין שינוי קוד/Prompt/Schema/DB; אין Commit/Push/Deploy של יישום.

**ורדיקט מוצר:** מנגנון Tips **קיים ומחובר לנתיב `sendChatMessage`**, אך **אינו מספק במלואו** את חזון Continuous Onboarding תחת Unified Personal Intelligence. הוא **מספיק-עם-שיפורים ממוקדים** כערוץ complementary post-act + fallback discovery — **לא** כמנוע גילוי צרכים לאורך חיי המשתמש. Soft Try (G4) נושא יותר פרסונליזציה הקשרית; Tips והם **משלימים**, לא זהים. **אין** להמליץ על מנוע המלצות / טבלת פרופיל חדשה לפני מיצוי הקטלוג+gates+PIE הקיימים.

#### 1. Architecture Map

```text
Catalog (tip-catalog SYSTEM_TIP_SEEDS)
  → Tip rows per user (ensureDefaultTips)
Model turn: AVAILABLE_TIPS + ESD + HELP_MEMORY
  → optional metadata.tips[] / Soft Try opportunity.preview
Apply mutations → buildTipTurnGates + appliedOps
pickTipCandidateForTurn (eligibility / familiarity / suppress / next-step)
  → tipCandidateAvailable = peek && !valid Soft Try
decidePieArbitration (quiet / cadence / consent / FI / Soft Try / reminder / tip)
  → allowTipResolve?
resolveAndRecordTipsForTurn → compose/static text
recordOpportunityOffered(tip:key) → TipProgress if created
  → append tip bubble to user reply
```

| Layer | Owns Tips |
|-------|-----------|
| **Model** | Soft Try complementary; optional `metadata.tips` keys; does **not** write tip body into Soft Try channel |
| **PIE** | One initiative/turn; Soft Try ≻ reminder (preference peer G5); Tips **last** among discovery; Quiet blocks tip |
| **Backend** | Catalog, gates, TipProgress, familiarity suppress, tip↔soft suppress bridge, delivery record-before-emit |
| **Tips catalog** | Seeded ladder + general EI ads + prospect onboard + guest_terms |

מקורות: `tip-catalog.ts`, `tips.service.ts`, `tip-compose.ts`, `pie-arbitration.ts`, `chat.service.ts` (~6830–7170), `opportunity.service.ts` (`tipBlockedBySoftTrySuppress`), `capability-evidence.ts`, Prisma `Tip` / `TipProgress` / `InteractionOpportunity`.

#### 2. Capability Matrix (קיים → מחובר → מופעל → הוכח)

| Capability / theme | In catalog | Wired to chat | Effectively emitable under PIE `requireNextStep:true` | Proven Live delivery |
|--------------------|------------|---------------|------------------------------------------------------|----------------------|
| Shopping complementary share (`shopping_basic_add`) | yes | yes | **yes** (peer gate) | phase1 L2 **failed** channel/expectation; L1 gated OK |
| Tasks undated (`tasks_mid_when`) | yes | yes | **yes** | phase1 L3 **pass** |
| Reminder repeat (`reminders_adv_repeat`) | yes | yes | yes (gate) | not strongly scored Live in phase1 |
| Directory send (`directory_mid_send`) | yes | yes | yes (phone gate) | partial |
| Educational ladder (רוב basic/mid/adv «לידיעתך/דרך אגב») | **large** | seeded | **mostly NO** — fail `tipTextHasNextStep` | not Live as CO |
| `general_*` weather/market/places/… | yes | listed in AVAILABLE_TIPS | **NO** — `tipKeyExcludedAsCapabilityAd` | not proven |
| `prospect_onboard_*` | yes | code path exists | **NO** under chat (`requireNextStep` blocks auto + key) | Wave1 harness ≠ Member CO |
| Soft Try lists/share (not Tips) | n/a | yes | PIE prefers over Tips | G4 Live 6/6 |
| EI web_lookup follow-up tip | dynamic | special pick | next-step on composed ask | EI-P0 separate; tip not EI-P0 gate |

#### 3. Content Quality Assessment

- **היקף:** ~70+ seeds — shopping/tasks/meetings/custom/filing/reminders/directory ladders + general live domains + prospect + guest.
- **איכות:** עברית טבעית יחסית; הרבה «לידיעתך / דרך אגב / אפשר גם» — **שידור יכולת**, לא הזמנה לפעולה מיידית. PIE דורש next-step (`?` + רוצה/…) → רוב הסולם **לא שמיש בנתיב הייצור**.
- **פרסונליזציה:** בעיקר `{item_label}` / gates (peer, undated, phone) — **לא** ESD/צרכים מתמשכים. Soft Try נושא personalization; Tips לא.
- **כפילויות / ערך נמוך:** share מופיע כ-Tip וגם כ-Soft Try (`shopping_basic_add` ↔ soft:share) — phase1 L2 נכשל על ציפיית ערוץ; general_* חופפים ל-EI capabilities בלי חיבור צורך.
- **פער כיסוי מול יכולות Lucy:** Soft Try custom lists / recurring need / silence — מכוסה ב-G4 לא ב-Tips; memory correction / UPI chain — NI-B4 לא Tips; Calendar/sports — אין tip איכותי מוכח.
- **תחזוקה:** מבנה seed מסודר לפי order bands; `unlockAfterKey` כמעט תמיד `null` — «סולם» חלש בפועל (tier unlock לפי topic בסיסי).

#### 4. Activation & Delivery Findings

**מי מחליט:** Backend pick + PIE slot; Model Soft Try גובר כש־valid. Tip מוצג רק אם `allowTipResolve` ואז `recordOpportunityOffered` מצליח (`created:true`).

**חוסמים מדורגים (starvation risk גבוה ל־CO):**
1. `requireNextStep: true` תמיד ב־`tipPickInput` (`chat.service`) — פוסל `general_*` / `prospect_onboard_*` ורוב טקסטים חינוכיים.
2. Soft Try valid → `tipCandidateAvailable=false`.
3. Post-save reminder (balanced/quiet) לפני tip.
4. Quiet preference / session quiet; cadence 1/3; consent/FI/invite/progress engagement.
5. Familiarity `using` מדכא tip; Soft Try suppress חוסם tip מקושר; TipProgress `maxShows` לרוב 1.
6. Contextual gates (אין peer → אין share tip).

**הפרדת שכבות:** קיים בקוד ≠ מופעל ≠ נמסר. רוב הקטלוג בשלב «קיים/מחובר»; **מיעוט complementary** בשלב «נבחר/נמסר» עם ראיות Live חלקיות.

#### 5. Personalization & Learning Assessment

| Signal | Mechanism | Affects next Tips? |
|--------|-----------|--------------------|
| Tip shown | TipProgress showCount/lastShownAt | yes (quota/cooldown) |
| Tip/Soft decline-suppress | InteractionOpportunity `tip:` / `soft:` | yes |
| Capability using/tried | capability-evidence → HELP_MEMORY | tip suppress when using; Soft Try when tried\|using |
| ESD filings / recurring needs | ESD inject | **Soft Try** primarily; Tips **לא** בוחרים לפי ESD |
| Ignore vs temporary decline | offered→ignored cooldown | yes for IO keys; לא «צרכים משתנים» עשיר |
| Correction / circumstance change | G2/NI-B4 filings | לא מניע מחדש tip catalog |

**חדש vs ותיק:** familiarity + TipProgress מצמצמים חזרות לותיק; **אין** Live gate שמוכיח מסלול onboarding שונה איכותית (NI-B4 #1 עדיין PARTIAL). Prospect auto-onboard **חסום** בנתיב Member chat ע״י next-step.

#### 6. Product Sufficiency Verdict

| Question | Answer |
|----------|--------|
| האם Tips תומך Continuous Onboarding לאורך חיי המשתמש כחזון §שלב 4? | **לא במלואו** — בפועל complementary post-act + fallback צר |
| האם Soft Try מחליף Tips? | **לא** — Soft Try = הזדמנות יכולת מותאמת; Tips = סולם/השלמה מקוטלגת |
| מספיק / עם שיפורים / לא מספיק? | **מספיק עם שיפורים ממוקדים (P0)** — לא scrap; לא recommendation engine |

#### 7. Gap Classification

| ID | Gap | Proven? |
|----|-----|---------|
| T-P0-1 | רוב הקטלוג לא emitable תחת `requireNextStep` + capability-ad exclude | **proven** (source) |
| T-P0-2 | Soft Try / tip share channel collision (phase1 L2 fail) | **proven** Live report |
| T-P0-3 | Tips לא מונעים מ-ESD needs; CO lifelong חלש | **proven** architecture |
| T-P0-4 | Prospect onboard path dead when requireNextStep | **proven** (source) |
| T-P1-1 | unlockAfterKey unused → ladder weak | proven source; impact suspected |
| T-P1-2 | general_* EI tips never win PIE slot | proven source; Live under-tested |
| T-P1-3 | Starvation vs reminder+Soft Try in busy Act turns | partial (phase1 L4 reminder wins — by design) |
| T-P2-1 | Catalog tone/quality rewrite for natural CO | suspected / content audit |
| T-Sus-1 | Production WhatsApp tip delivery frequency | **needs measurement** |

#### 8. Prioritized Roadmap (מועמד — **לא מאושר**)

| Priority | Unit | Intent |
|----------|------|--------|
| **P0a** | Tips emitability vs Soft Try channel | Decide product: which complementary offers are Tip vs Soft Try; fix L2-class collisions; ensure next-step tips that should show can show |
| **P0b** | Continuous Onboarding Live gate | ≥3 Live scenarios: new-ish user first valuable tip; veteran no re-tip of using capability; silence when no value — **without** new engine |
| **P1** | Catalog prune/rewrite | Remove/rewrite non-next-step ads; wire `unlockAfterKey` or drop fake ladder; ESD-aware **model** selection of tip keys only |
| **P1** | Fair slot when Soft Try null | Keep Soft Try priority; measure tip share of discovery turns |
| **P2** | Prospect/guest CO path | Revisit requireNextStep exception for prospect_onboard **only if** product still wants it |
| **Out** | Recommendation engine / profile table / parallel CO memory | Forbidden without new evidence current stack exhausted |

#### 9. Acceptance Criteria (ליחידות עתידיות)

- Offline: tip next-step / suppress / Soft Try peer gates.
- Live `sendChatMessage`: tip **appears in spoken bubbles** + TipProgress/IO row; separate Soft Try preview channel.
- Non-reg §6.3: shopping Act 10/10 class; G4 Soft Try; G5 PIE offline; no tip without consent on Act.
- Honesty: offline ≠ Live; tip candidate peek ≠ user-visible delivery.

#### 10. Clear Recommendation

1. **סגור Audit** — ממצאים לעיל.
2. **היסטורי (בוצע מאז):** Tips-P0a committed `a95a54c` (2026-11-28); Tips-P0b-Audit סגור — ראה §7.
3. **מועמד נוכחי:** **Hybrid Intelligence Architecture Decision** (חקירה) ו/או **Tips-P0b יישום** תחת §1.2 — **לא מאושרים**; או EI-Pilot / G5 לפי אישור מוצר.
4. **לא לפתח:** מנוע המלצות, scrap של Tips, הרחבת TQ «בשביל Tips».

**Audit עצמו לא מאשר יישום** — נשמר כרקע.

### Tips-P0a — Emitability + Channel + Entity Qty (2026-11-28)

**COMPLETED — committed** `a95a54c` (`feat(tips): complete P0a emitability and contextual tips`). Do **not** reopen without new evidence. Push/Deploy still require separate approval.

**Baseline:** shipped at HEAD `a95a54c`. Unrelated dirty WIP elsewhere in the tree is preserved and not part of this milestone.

| Scope | Done |
|-------|------|
| **A Emitability** | `tipMayEmitUnderNextStepMode` (next-step **או** quoted how-to); complementary seeds = Hebrew `?`+verb; `requireNextStep` מיושר |
| **B Tip↔Soft Try** | complementary share = `shopping_adv_share`; `shopping_basic_add` → `shopping_list` how-to; Soft Try `share` XOR tip share |
| **C Entity qty** | `shopping_mid_qty` → `רוצה לציין גם כמות ל«{item_label}»?` (לא ממציא כמות/יחידה; לא «עגבניות») |
| **D Content** | נקודתי על complementary + qty + capability map בלבד — לא ריפקטור 65 |
| **Out** | ESD/P0b; prospect/guest enable; recommendation engine; G4/G5 |

**Evidence**
- **Offline:** tips-p0a-seeds + tips + pie-arbitration + soft-try-tip-suppress-p16 + capability-catalog + soft-try-pie + opportunity + soft-try-preference — P0a cases green (2 WhatsApp preview env fails unrelated).
- **Live tips-phase1-ab:** **7/7** (`scripts/.tmp-tips-phase1-ab-live.json`) — L2 tip=`shopping_adv_share` XOR Soft Try; L1 qty grounded «חלב»; L7 silence (maxShows after L1 — offline proves יוגורט≠חלב).
- **Live Act non-reg:** shopping-intent-persist **10/10**.
- **Not run:** full WhatsApp tip E2E; Tips-P0b CO gate.

#### Tips-P0a follow-ups (classified — not auto-merged into P0b)

| Item | Class | Notes |
|------|--------|------|
| ESD/context-aware tip selection + capability-specific tip level | **Tips-P0b core (proposed)** | §1.2 Personalization/Level in Tips domain |
| New vs established user differentiation (evidence-based) | **Tips-P0b core (proposed)** | Aligns NI-B4 #1 PARTIAL; not a global beginner label |
| Learn from accept / use / reject / ignore + suppression progression | **Tips-P0b core (proposed)** | §1.2 Learning; reuse TipProgress + IO |
| L7 qty Live after maxShows (harness hygiene) | **P0a evidence follow-up / test** | Not product feature; optional harness hygiene |
| Unit-aware qty only from mutation evidence (never invent) | **Deferred / evidence-gated** | Needs `יחידת מידה` (or equiv.) on tip facts; not invent |
| Catalog bare-ads prune / order `808` collision | **Catalog P1 (proposed)** | Distinct from P0b personalization |
| `directory_mid_send` UNMAPPED in capability-catalog | **Catalog/map P1 (proposed)** | Familiarity bind; distinct from P0b |

### Tips-P0b-Audit — Deep Architecture & Gap Mapping (read-only, 2026-11-28)

**משימה מאושרת וסגורה:** Audit בלבד על HEAD `a95a54c`. אין שינוי קוד/בדיקות ביחידת ה-Audit; אין יישום P0b.

**ורדיקט:** אחרי P0a, Tips **emitable ומפוצל ערוצים** — אך **רחוק** מ־§1.2 Personalized Tips / Continuous Onboarding. בחירת טיפ היא engine-gated (TipProgress + familiarity suppress + TipTurnGates + IO) — **לא** ESD-aware. Soft Try כבר model+ESD; Tips לא. Learning: show≠accept≠use. Catalog: 65 seeds; ~44 PASS under `requireNextStep`; 8 bare-blocked; `unlockAfterKey` unused; `directory_mid_send` UNMAPPED.

**שש אחריויות §1.2 (Tips):** Timing Implemented (PIE) · Relevance Partial · Personalization Not for tip pick · Level Partial · Interaction Partial/channel-OK · Learning Mostly not.

**פערים מדורגים (סיכום):** (1) ESD not in tip selection (2) thin tip learning (3) level=show ladder not familiarity rank (4) `directory_mid_send` unmapped (5) overlapping suppress (6) catalog dead weight → Catalog P1.

**יחידות P0b מוצעות ב-Audit (לא מאושרות):** P0b-1 familiarity rank · P0b-2 ESD-lite gates · P0b-3 learn from use · P0b-4 narrow tip decline · P0b-5 map `directory_mid_send`. **אין** מנוע המלצות / טבלת פרופיל.

**Additive notes:** AVAILABLE_TIPS אינו מיישם suppressKeys/gates; Soft Try↔Tip suppress דו-כיווני; «אל תציעי…» יכול לקשור `tip:`; meetings tips על tasks add.

### Tips-P0b — Personalized Tips & Continuous Onboarding (**superseded as engine-picker plan — see H1b**)

**כוונה היסטורית:** יישום ממוקד של **§1.2** בתחום Tips/CO — לא מנוע המלצות / טבלת פרופיל / מסלול CO נפרד.

**Reassessment (UPI Resume + Alignment Audit, 2026-11-28, read-only):** **Tips-P0b-Audit P0b-1..5 כשיפור picker בצד ה־engine = NO-GO**. סיבות: (1) ESD-lite/familiarity-rank על השרת = אינטליגנציה מתחרה; (2) Soft Try כבר Hybrid; (3) H1a CK כבר למודל; (4) complementary auto-pick הקיים **גם הוא** אינטליגנציה מתחרה (Alignment) — יש לפרק אותו ב־**H1b no-fallback**, לא להעמיק picker. Tip engine = קטלוג/lifecycle — **לא** fallback intelligence.

**מה נשמר מכוונת P0b:** יעדי Personalization/Level/Learning של §1.2 לטיפים — תחת **H1b revised**, לא תחת P0b-1..5.

**סטטוס:** Audit נשאר סגור כמפת פערים. **יישום P0b כמתוכנן = לא מומלץ / לא מאושר.** P0a committed.

### Hybrid Intelligence Architecture Decision — (direction adopted for H1a; further phases not approved)

**ורדיקט H1 (מעודכן אחרי Alignment Audit):** Model-led Hybrid **feasible**. Soft Try = ערוץ Hybrid מוכח (model preview + engine validate + PIE). **Tip engine = ספק קטלוג/lifecycle/compose — לא «fallback intelligence».** ניסוח ישן «tip engine נשאר fallback» **מבוטל** כהצדקה ל־complementary auto-pick. אין מנוע המלצות חדש.

### H1b — Model-led tip key selection / Hybrid Tips (**COMPLETED — on origin**)

**מקור:** Alignment + Engine-Authored Classification. Commit `dcadccc`. Verification `88a51ad` + gap-closure.

**דחייה מפורשת (נשמרת):** Tips-P0b engine · H1b-with-complementary-fallback = **NO-GO**.

**מה יושם (committed locally):**
1. `tips.service.ts` `pickTipCandidateForTurn` — action tips דורשים `modelTipKeys`; אין complementary auto-pick; הוסר `web_lookup_followup` auto בלי key; `preferComplementary` רק בין מפתחות שהמודל בחר.
2. `formatAvailableTipsContext` — כולל action+model+general זכאים תחת next-step; חוזה «sole tip selector / silence / never invents».
3. `SOFT_TRY_OPPORTUNITY_RULE` — Tip ladder (H1b) model-selected; לא system fallback.
4. Soft Try XOR / PIE / TipProgress / suppress / Act-first / authz — ללא שינוי ארכיטקטוני (tip peek יורש model keys).

**Verification tests (test-only; committed in `88a51ad` + gap-closure):**
- `h1b-tips-model-led.offline.test.ts` — +unavailable maxShows → no substitute
- `h1b-tips-chat-path.sendchat.eval-db.test.ts` — stub sendChat **5/5**
- `h1b-tip-emit.live-sendchat.eval-db.test.ts` — fail-closed Live tip-emit proof
- `scripts/_h1b-lucy-sync-eval-db.ts` — eval-DB-only Lucy file-prompt sync

#### Soft Try / Tip Share Live unit — (**CLOSED with limitations**, 2026-11-29; owner-only familiarity fix + re-verified Live)

**סטטוס:** Product-aligned S1/S2/S3 Live on eval-db **re-verified** after owner-only ≠ peer-sharing familiarity fix (`sharedFromScopeVisible` + `ownerId` threading). **Not** full Soft Try Share theme closure.

**Committed on HEAD (do not describe as pending):**
- Owner-only ≠ peer sharing: **`23c83f6`** (`fix(familiarity): owner-only visibleTo is not peer sharing`) + `capability-share-visibility.offline.test.ts`.
- Soft Try settlement observability helpers + offline classifiers: **`ca7a96c`**.
- Soft Try Live suite production Backend scoring SoT + spy/CP wiring: **`ea48734`** (with CP1–CP3 suite wirings also via `c9dcd51` / `a4a4a25`).

**S2 loss observability (evidence vs WIP):**
- **Finding (already established):** proven S2 `none(hide)` first loss = Backend `capability_using` (`list_share`) from owner-only false peer-share; hide branch `pie_denied_slot` / PIE `quiet_no_qualified_candidate` were downstream — spies + in-arm DB on the instrumented Live run.
- **Committed:** spy/Live scoring SoT wiring above (`ca7a96c` / `ea48734`).
- **Uncommitted WIP only:** extra offline **S2 loss fingerprint** case in `soft-try-settlement-observability.offline.test.ts` (working tree; not on HEAD).

| Arm | Outcome |
|-----|---------|
| S1 ordinary household shopping | **PASS** — Act persisted; silence when no warranted complementary offer; no Soft Try share / no `shopping_adv_share` |
| S2 coordination filing | **PASS** — personal owner-only seed no longer false-positive `list_share` using; production Backend `ok` (SoT=`production`, `usingCapabilityIds=[]`); model selected Soft Try share preview; preview **delivered** |
| S3 soft:share suppress | **`pass_model_avoided`** — HELP_MEMORY had `soft:share: suppressed`; model did **not** emit Soft Try share (**model avoidance**). **Not** proof of Backend `soft_try_suppressed` when the model still emits an offer |

**Evidence (this verification):**
- Offline (approved suite set): **88/88** — includes owner-only, co-share, assign/delegation, whole-list, duplicate-owner ids, directory owner-only / assign-shaped / book cases; `filing_store` / `shopping_list` / `directory_contacts` non-reg.
- Live: **one** run of `soft-try-vs-tip-share.live-sendchat.eval-db.test.ts` → **3/3** (no retries). Report `backend/scripts/.tmp-soft-try-vs-tip-share-live.json` (`at` 2026-11-29T15:34:50Z).
- All three arms: production evaluate/PIE/settle spies observed; CP1 (injected context) · CP2 (raw model) · CP3 (final reply/action) **captured**. Scoring SoT = production Backend; reconstructed = diagnostic only.

**Remaining limitations:**
- Backend `soft_try_suppressed` under a model-emitted Soft Try share — **unverified in Live**.
- Co-share / assign familiarity — **offline** regressions only; **not** independently re-seeded in this Live run.
- Soft Try-instead-of-Tip; S4 (p16); full Soft Try Share capability/theme — **not** claimed closed.

#### H1b Tip-Contract Live Closure — (**COMMITTED and PUSHED** `6aadcb6`, 2026-11-29)

**משימה מאושרת:** יישור חוזה Tip עם H1b + Live tip-fit (לא engine חדש; לא PostSave→SoftTry).

**Product lock (Tal):** אחרי פעולה רגילה → silence / Soft Try / Tip כולם תקפים לפי הקשר; **אין** חובת הצעה אחרי כל act. Live מוכיח Tip כש־Tip הוא הערוץ המתאים — **לא** דורש `shopping_adv_share` אחרי shopping add רגיל.

**שינויים מינימליים:**
1. `LLM.config.json` §5 — sole tip selector; אין engine auto-pick / complementary fallback; silence/Soft Try/Tip תקפים; דוגמת fit ל־`shopping_mid_qty`.
2. `LLM.action.json` — הסרת «Action/general tips are automatic (engine-only)»; תיאור tips H1b.
3. `SOFT_TRY_OPPORTUNITY_RULE` Tip ladder — הבהרה: silence אינו חובה כשטיפ next-step מתאים (קונפליקט חוזה קונקרטי).
4. `formatAvailableTipsContext` — אותה הבהרה ב־AVAILABLE_TIPS header.
5. Live `h1b-tip-emit` — solo + יוגורט בלי כמות → `shopping_mid_qty` select→emit+ground; tips-phase1 L2 מקבל qty tip כערוץ תקף.

**Evidence (יחידה זו):**

| Layer | Result | Notes |
|-------|--------|--------|
| Offline tip/H1b/complementary/suppress/p0a-seeds | **35/35** | focused suite |
| Stub chat-path | **5/5** | silence / emit / invalid / suppress / Soft Try XOR |
| Live tip-emit (tip-fit) | **1/1 PASS** | solo `shopping_mid_qty`; report `.tmp-h1b-tip-emit-live.json` → `tipEmit` |
| Live tip-emit (genuine silence) | **1/1 PASS** (this closure) | solo `תוסיפי 2 יוגורטים לקניות` — tips=[] · no tip emit · no Soft Try · no offer prose; report → `silence` |
| Live tips-phase1-ab | **7/7** | L2 accepts share XOR **or** qty tip **or** silence |
| Live Act shopping-intent-persist | **10/10** | Act-first non-reg |

**Evidence by layer (historical engine unit + Tip-Contract):**

| Layer | Result | Notes |
|-------|--------|--------|
| **Offline** | **84/84** (engine) + **35/35** (Tip-Contract focused) | prior engine suite retained |
| **DB / stub chat-path** | **5/5** | silence; valid emit; invalid; suppressed; Soft Try XOR |
| **Live tips-phase1-ab** | **7/7** | re-verified after Tip-Contract |
| **Live Act shopping-intent-persist** | **10/10** | Act-first intact |
| **Live tip-emit (targeted)** | **PASS** (Tip-Contract) | tip-fit qty scenario — prior share-forced FAIL closed |
| **Live tip-emit (genuine silence)** | **PASS** (this closure) | qty-already-stated shopping add — fail-closed no Tip / no Soft Try |
| **WhatsApp tip E2E** | **Not run** | not broadened |

**Acceptance map:** engine path proven; **Live voluntary tip selection→emit proven** on tip-fit qty scenario; **Live genuine silence proven** when qty already stated (solo). Soft Try-instead-of-Tip Live fail-closed still open. Silence/Soft Try/Tip remain valid product outcomes by context.

**מחוץ ל־H1b / Tip-Contract:** Orch-Outcome-P0 `04c62b1` (on origin) · PostSave→SoftTry / catalog prune / TQ / Track A נוסף / NI-B4 #1 = **מוצע / לא מאושר**. Soft Try stale-show / F1 sourceKey / Prospect first-value = **deferred local WIP**.

**סטטוס:** Engine + Tip-Contract `6aadcb6` **on origin**; genuine-silence Live **closed this closure**.

### Model-led Tips Stage A+B — Live Semantic Port (**COMMITTED local `3bd6874`**, 2026-12-05 — **not pushed**)

**משימה:** פורט סמנטי ליחידת H1b silence על **Official1-live** `live/feat/reminder-recurrence` — Engine Gate (Stage A) + AVAILABLE_TIPS/LLM.config (Stage B) + קטלוג `shopping_mid_qty` (A+B). אין מנגנון רמות/פרופיל חדש.

**Product locks:**
- המודל הוא **הבוחר היחיד** לטיפים; **אין** auto-pick של Action tips מ־`appliedOps` ואין auto-pick ל־`web_lookup_followup` בלי model key.
- `AVAILABLE_TIPS` כולל גם `action` tips, עם סינון **TipProgress / cooldown / unlock / Capability familiarity** הקיים.
- `shopping_mid_qty`: `tier: "basic"`; text `רוצה לציין גם כמות ל«{item_label}»?` (גילוי כמויות למשתמש שלא מכיר — לא חובה אחרי כל add).
- Silence תקינה; לא יעד בפני עצמו. אין חובת טיפ כמות רק כי לא צוינה כמות.

**Commit:** `3bd6874c6b46a8446abcfd18dc2ff9ae6a069aa1` — 7 files only (`tips.service.ts`, `tip-catalog.ts`, `LLM.config.json`, `tips.test.ts`, + three offline suites).

**Evidence (offline only):** **69/69 PASS** — `h1b-engine-gate` 5 · `h1b-stage-b-available-tips` 6 · `shopping-mid-qty-catalog` 8 · `tips.test` 28 · `capability-catalog` 22.

**Not done / blockers:**
- **Not pushed** to `origin/live/feat/reminder-recurrence` (Push Scope: branch **ahead 13**; tip-unit-only push **BLOCKED** — 12 prior commits outside tip unit).
- **Transfer** of `3bd6874` alone onto remote tip **BLOCKED** (needs PIE/familiarity preimage, esp. `4027e78`).
- **Not deployed**; **Live Tip DB row** for `shopping_mid_qty` still old text until separate update/reseed (`ensureDefaultTips` does not overwrite).
- **Lucy `Employees.instructions` sync** from `LLM.config` **not** run.
- No Live smoke this unit. Pre-existing `tip-catalog-general.offline.test.ts` failures unrelated (not fixed).

**Do not reopen** H1b Tip-Contract / genuine-silence / Tips-P0b engine picker without new evidence. Next ops (separate approvals): tip-unit push strategy · Live DB tip update · prompt sync · optional Live smoke.
### UPI Resume Gate — Next-unit selection (CLOSED read-only, 2026-11-28)

**משימה:** אחרי Soft Try SoT — יחידה הבאה תחת UPI; reassessment Tips-P0b.

**עדכון Alignment:** המלצת Resume נשארת **H1b**, אך **בלי** complementary fallback (ראה H1b revised + Alignment Audit). Tips-P0b engine = NO-GO.

| מועמד | ורדיקט (אחרי Alignment) |
|--------|-------------------------|
| **H1b no-fallback** | **מומלץ** (לא מאושר) |
| H1b-with-complementary-fallback | **NO-GO** (superseded) |
| Tips-P0b engine P0b-1..5 | **NO-GO** |
| Catalog P1 / EI-Pilot / G5 / G2 P1 / TQ / Track A / H1c | דחה / נפרד / חסום כמפורט קודם |
| Push `9e323cf`/A/B | ops נפרד |

### Unified Intelligence Architecture Alignment — (CLOSED read-only, 2026-11-28)

**משימה:** Audit קוד production מול חזון §1.1/§1.2 — אינטליגנציה אחת; מנועים ≠ מוחות; שתיקה תקפה. Docs-only. אין יישום H1b.

**ורדיקט מנהלים:** המערכת **קרובה חלקית**. Soft Try + Act + PIE + Backend authz מיושרים לכיוון. **Tips complementary auto-pick** (ועוד יוזמות engine-authored) הם **אינטליגנציה מתחרה מוכחת** — הפער המרכזי ליישור הארכיטקטורה. לא מנוע חדש; יישור H1b no-fallback.

**סטטוס שכבות (verified vs docs):**

| רכיב | סטטוס |
|------|--------|
| Act Model→ACTION→Engine | **Implemented + Live** (shopping-intent-persist 10/10) |
| Soft Try model-led + G4 ESD | **Implemented + Live** (G4 6/6); SoT `9e323cf` |
| PIE single slot G5 | **Implemented + offline/Live smoke** |
| H1a CK inject | **Implemented + Live smoke** |
| Tips complementary / action auto-pick | **Implemented — misaligned** (engine decides) |
| Tips model `metadata.tips` ל־action | **Documented path inert** ל־members (רק model/general; seed model≈guest_terms) |
| H1b | **Proposed revised** — not approved |
| Tips-P0b engine | **Rejected** |
| ESD relevance-loaded (§1.3) | **Aspired; not implemented** (full dump) |
| Post-save reminder offer engine text | **Implemented — competing initiative** (מחוץ ל־H1b) |
| ProspectWriteGate / G6 filings | **Implemented** (deterministic authz) |

**Decision-maker map (production `sendChatMessage`):** WhatsApp `runWhatsAppTurn` → `sendChatMessage` → `composeTurnContext` (ESD/HELP_MEMORY/CK/AVAILABLE_TIPS) → LLM → apply ACTION → Soft Try validate → `decidePieArbitration` → `resolveAndRecordTipsForTurn` / `settleMemberOpportunity`.

**Competing intelligence (proven):**  
1. `pickTipCandidateForTurn` action tips ללא `modelTipKeys` + `preferComplementary`.  
2. `web_lookup_followup` auto ללא model key.  
3. `shouldInjectPostSaveReminderOffer` + fixed copy (PIE reminder peer).  
*(NL regex leakage נוספים — InitiativePreference / HighRisk lexicon / כן-לא — מתועדים כ־responsibility leakage; לא כולם «recommendation engines»; ראה דוח Audit.)*

**H1b:** ראה סעיף H1b revised לעיל. **Next:** ראה גם «Multi-Capability Orchestration Audit» — בחירת יחידה הבאה עדיין לאישור מוצר.

### Multi-Capability Orchestration Audit — (CLOSED read-only, 2026-11-28)

**משימה:** המשך Alignment — האם Unified Intelligence יכולה לתאם **מספר יכולות** כתהליך קוהרנטי אחד? Docs-only. **לא** יישום H1b. **לא** Planner חדש.

**ורדיקט מנהלים:** תיאום רב־יכולות **קיים חלקית ומספיק כבסיס** — המודל פולט תוכנית דקלרטיבית ב־metadata אחד; Orchestration Runtime מריץ סדר apply קבוע. **אין** לבנות מנוע orchestration/workflow כללי. פערים אמיתיים = **נראות כישלון חלקי ותשובה קוהרנטית**, לא היעדר תכנון רב־יכולות. H1b (Tips competing intelligence) **נשאר בלתי־תלוי** ולא חסום ע״י orchestration.

#### אחריויות (שימור Alignment)

| שכבה | אחריות orchestration |
|------|----------------------|
| **Model** | מבין בקשה רב־יכולתית; בוחר יכולות; פולט ACTION רב־תחומי; מפרש תוצאות **בתור הבא** מ־ESD/OPEN_JOBS/ACTIVE_MISSIONS; מחליט להמשיך / לשאול / לעצור |
| **Orchestration Runtime** | סדר apply דטרמיניסטי, nested remind txn, FK links, consult/handoff hops, HighRisk/Prospect gates — **לא** מוח |
| **Capability engines** | ביצוע דומיין + אילוצים טכניים |
| **PIE** | משבצת יוזמה / cadence — **לא** orchestration משימות |
| **Backend** | הרשאות, consent, persistence, שליחה |

#### מה קיים (verified בקוד — לא Live מלא ליחידה זו)

| יכולת | סטטוס | ראיה |
|--------|--------|------|
| תוכנית רב־יכולות בתור אחד | **Implemented** | metadata אחד: lists/filing/reminders/directory/messages/jobs/missions + live domains + opportunity/tips |
| סדר ביצוע | **Implemented (sequential fixed)** | `sendChatMessage`: listOps → lists/filing → nested remind → reminders → directory → link → jobs → missions → relays/consult → reply decide → live domains → PIE/tips → attachments → handoff |
| Parallel apply בטוח | **Not implemented** ב־apply path (אין `Promise.all` על domains); live domains גם sequential |
| תלות תוצאה→החלטת מודל באותו תור | **By design: No** — קריאה אחת ל־`createResponse`; תוצאות למודל רק בתור הבא (ESD) או consult נפרד |
| תלות engine באותו תור | **Implemented** | listMutations → nested/link/jobs; live domains קוראים snapshot אחרי apply |
| Nested task+reminder atomic | **Implemented** | `createItemWithNestedRemindersAtomic` / compensate on nested update fail |
| Self-nudge רב־ACTION | **Implemented (partial atomicity)** | speaker item + worker task + clock; קישור post-apply / FK — לא txn אחד לכל השלושה |
| Consult worker | **Implemented (depth 1)** | recursive `sendChatMessage` + job open/close |
| Missions multi-step | **Implemented (async)** | plan/approve/wake/`runMissionTurn` מחוץ לתור הצ׳אט |
| Jobs | **Implemented as state machine** | לא planner; התקדמות רב־תורית דרך OPEN_JOBS |
| Partial failure → reply | **Partial** | `ApplyResult` + `decideReplyFromApplyResult` ל־lists/filing/reminders/directory/list_ops בלבד |
| Consent / high-risk mixed | **Partial** | strip לפי שורה + PendingConfirm; reply שלם מוחלף ב־offer (שורות safe שכבר נשמרו עלולות לא להיות מדווחות) |
| Retries | **Outside chat apply** | reminder delivery / WhatsApp ledger / watch→action / mission wake — לא retry של domain apply בתור |

#### פערים מדורגים (לא «חסר orchestrator»)

| # | פער | חומרה | הערה |
|---|-----|--------|------|
| O1 | jobs/missions refusals מחוץ ל־`ApplyResult`; `void missionApply` / `withoutFailingTurn` → הצלחת מודל מדומה אפשרית | Medium | reuse ApplyResult |
| O2 | High-risk strip מחליף את כל ה־reply — לא מדווח safe rows שכבר applied | Medium | prepend applied lines |
| O3 | אין structured outcome למודל בתור הבא מעבר ל־DB live rows; engine-replaced reply לא נשמר בשיחת המודל | Low–Medium | by design חלקי; לא דורש planner |
| O4 | throw ב־core apply אחרי lists → writes קודמים בלי txn חוצה־דומיין | Medium | **F5b COMMITTED (local 2026-12-04; not pushed)** — same-ACTION compensate soft-deletes eligible creates; retry → **1** shopping + **1** reminder (offline 6/6 · eval-db 4/4). Full cross-domain txn / general idempotency **not** claimed |
| O5 | יוזמות engine — **סווגו** ב־«Engine-Authored Initiatives Classification» להלן | — | לא חוסם orchestration |

#### NO-GO

- Planner / Workflow / Orchestrator engine חדש
- Same-turn model re-loop אחרי כל engine
- לפתוח מחדש Soft Try / G4 / G5 / Tips-P0a / Track A / Alignment decisions
- ליישם H1b / Orch-Outcome בלי אישור מפורש

### Engine-Authored Initiatives Classification — (CLOSED read-only, 2026-11-28)

**משימה:** סיווג יוזמות engine שזוהו ב־Alignment + Orchestration — לפני אישור H1b. Docs-only.

**מבחן:** Deterministic lifecycle / invariant **מול** contextual decision (whether/when/what to offer or do for the user). האם Unified Intelligence ו/או PIE שולטים? Competing intelligence או Backend לגיטימי?

| Initiative | Evidence | Deterministic vs contextual | Independent whether/when/what? | Governed by Model / PIE? | Classification | Smallest safe alignment |
|------------|----------|------------------------------|--------------------------------|---------------------------|----------------|-------------------------|
| **Watch rewrites** (`retargetLucyWatchTaskLists`, `ensureLucyWatchWorkerLinks`; `softDeleteProvenSameTurnWatchOrphans` = stub `[]`) | `reminder.service.ts` + `chat.service` pre/post apply | **Deterministic lifecycle** — structured `compose_condition` / Lucy-owned watch ⇒ worker ownership + FK link | No product offer; rewrites ACTION rows to satisfy watch invariant | N/A (execution integrity) | **Legitimate Backend / Orchestration Runtime** | **None** — keep; do not treat as competing intelligence |
| **Mission tracking invent** (`ensureOrchestratorTrackingTask`) | After `missions.create` if model omitted Lucy tasks add | **Deterministic lifecycle** — completes mission↔tracking invariant from model-created mission | Invents tracking **row** only after model already chose mission; not a user-facing offer | Model chose mission; engine fills structural gap | **Legitimate Backend lifecycle** | **None urgent** — prefer model emit tracking (already preferred path); invent stays safety net |
| **Overdue / stale job seed** (`ensureOverdueTasksJob` / `ensureStaleUndatedTasksJob` on `needsContext`) | `chat.service` ~2807; `jobs.service` | **Mixed:** engine seeds **structured OPEN_JOBS fact** from calendar DB; **raise wording** is model (prompt: «mandatory when raisable») | Engine decides **that a job exists**; model decides raise text (prompt pressures against silence) | Facts→Model; PIE holds tips when raisable jobs; **not** Soft Try/Tips channel | **Legitimate jobs/state machinery + prompt tension** with «silence valid» | **Defer** — optional later soften «mandatory raise» → model may silence under Quiet; **not** H1b / Orch-Outcome scope |
| **Delete celebration** (`runDeleteCelebration`) | After task removes + profile image; appends tip bubble + image | **UX flourish** — structural trigger (remove + avatar); copy via side LLM | Independently injects proactive bubble; **bypasses PIE slot** | **Not** Model-led; **not** PIE-gated | **Mild PIE-bypass / non-capability initiative** — not Tips/Soft Try competing brain | **Defer low** — optional later PIE awareness or model-emitted celebration; do not block H1b |
| **Post-save reminder offer** (`shouldInjectPostSaveReminderOffer` + fixed copy) | Timed tasks add applied, no reminder; PIE `injectReminderOffer` | **Contextual complementary offer** — engine decides user may want a clock | **Yes** — whether + what (fixed text); **when** via PIE peer vs Soft Try/tips | Timing/slot: **PIE**; whether/what: **engine** — not Unified Intelligence | **Genuine competing intelligence** (same class as Tips complementary; Soft Try channel would own this) | **After H1b:** migrate to model Soft Try (`opportunity` reminders) or require model emit — proposed **PostSave→SoftTry** (not approved); do **not** deepen engine offer |

**סיכום סיווג:**  
- **Lifecycle OK (no change):** Watch rewrites · Mission tracking invent.  
- **Competing proactive offer:** Post-save reminder offer (+ Tips complementary already under H1b).  
- **Borderline / defer:** Overdue job seed (facts OK; mandatory-raise prompt later) · Delete celebration (UX PIE-bypass).

#### רצף יישום מומלץ סופי (לא מאושר — ממתינים לאישור מפורש)

1. **H1b revised no-fallback** — **done locally** (`dcadccc`+verification).  
2. **Orch-Outcome-P0** — Audit **סגור**; יישום **IMPLEMENTED locally** (awaiting commit) — ראה Implementation להלן.  
3. **PostSave→SoftTry** (later) — move post-save reminder offer to model Soft Try / opportunity; PIE keeps slot.  
4. **Optional later:** overdue/stale raise silence under Quiet; delete-celebration PIE hygiene.  
5. **Ops parallel anytime:** Push H1b stack / Soft Try SoT / Track A / Orch-Outcome after commit.  
6. **TQ** — after implementation units; not now.

**NO-GO נשמר:** Planner · Tips-P0b engine · H1b-with-fallback · inventing new recommendation engines · reopening closed gates without evidence.

**GO/NO-GO לסיווג:** **GO לסגור Classification.** H1b יושם. **Orch-Outcome-P0** — code complete locally; **commit** requires explicit approval.

### Orch-Outcome-P0 Audit — (CLOSED read-only, 2026-11-28)

**משימה:** Evidence-first audit של נראות תוצאה חלקית / סירוב / high-risk מעורב ב־`sendChatMessage`. Docs-only. **לא** יישום. **לא** Planner. **לא** שינוי H1b.

**ורדיקט מנהלים:** Orchestration Runtime כבר מריץ ACTION רב־תחומי בסדר קבוע. הפער האמיתי הוא **outcome visibility** — לא היעדר תיאום. ApplyResult + `decideReplyFromApplyResult` עובדים היטב ל־lists/filing/reminders/directory/list_ops (כולל partial). Jobs/missions ו־high-risk mixed reply הם הפערים הקונקרטיים ל־P0.

#### Trace (production path)

| שלב | קובץ / פונקציה | מה קורה |
|-----|----------------|---------|
| Capture requested | `captureRequestedFromMetadata` (`apply-result.ts`) | lists/filing/reminders/directory/list_ops בלבד — **אין** jobs/missions/messages |
| High-risk gate | `applyHighRiskActionGate` → strip לפני apply (`chat.service` ~3710–3795) | שורות מסוכנות → `high_risk_gated` intent misses; safe נשארות ב־metadata |
| Apply sequence | `sendChatMessage` | listOps → lists/filing (+nested) → reminders → directory → soft-link → **jobs** → **missions** → relays/consult → reply decide → PIE/tips… |
| Build result | `buildApplyResult` | domains: `lists` \| `filing` \| `reminders` \| `directory` \| `list_ops` בלבד |
| Reply decide | `decideReplyFromApplyResult` (`apply-result-reply.ts`) | `applyResultHasFailure` → keep model draft **או** `formatFromResult` (applied lines + miss lines) / unknown caution |
| High-risk reply | `chat.service` ~5057–5066 | אם `highRiskDidStrip` → **`replaceSpokenForExecutionOverride` wholesale** ל־confirm offer — **מוחק** applied+miss מ־Result-B |
| Missions | `applyMissionActions` → `void missionApply` (~4589) | `createdIds` / `refused` / `notices` **לא** נכנסים ל־ApplyResult ולא ל־reply decide |
| Jobs | `applyJobActions` | תוצאה מקומית; reply רק ל־`askWhich.length > 1`; סירובים/כשלים לא ב־ApplyResult |
| Swallow | `withoutFailingTurn` | catch → `null` + WA event; מודל עלול להישאר עם draft הצלחה |

#### מה מדווח נכון היום

| דומיין | דיוק הצלחה/כישלון | ראיה |
|--------|-------------------|------|
| lists / filing / reminders / directory / list_ops | **Good** (complete/partial/unknown) | `ApplyResult` + offline `apply-result*.offline.test.ts` (partial מחליף draft אופטימי) |
| Share / attach / unshare (side) | **Good-enough** | `sideFailureLines` + `applySideFailureOverrides` אחרי Result-B |
| High-risk strip alone (אין safe applied) | **OK** | confirm offer / `HIGH_RISK_NEEDS_CONFIRM` |
| High-risk + safe already applied | **Gap** | Result-B יכול לבנות applied+confirm; ואז ~5059–5063 **מחליף הכל** ב־offer בלבד |
| jobs | **Weak** | apply רץ; אין domain ב־ApplyResult; כמעט אין reporting סירוב |
| missions | **Weak** | `refused[]` קיים ב־`applyMissionActions` אך `void missionApply` |
| messages / live domains / tips / Soft Try | **Out of ApplyResult** (ערוצים אחרים) | לא Orch-Outcome primary |

#### פערים מדורגים (Orch-Outcome)

| ID | פער | חומרה | Evidence |
|----|-----|--------|----------|
| **OO1** | High-risk mixed: safe rows applied + strip → reply = confirm only (אין ack ל־safe) | **High (UX truth)** | `chat.service.ts` 5057–5066 אחרי `decideReplyFromApplyResult`; `formatFromResult` כן יודע applied+miss |
| **OO2** | Missions refusals invisible to reply decide | **Medium** | `void missionApply` 4589; `MissionApplyResult.refused` ב־`mission.service.ts` |
| **OO3** | Jobs outcomes mostly invisible (מלבד askWhich) | **Medium** | `applyJobActions` → `JobApplyResult`; לא ב־`ApplyResultDomain` |
| **OO4** | `withoutFailingTurn` על job/mission apply → כשל שקט מול draft הצלחה | **Medium** | `withoutFailingTurn` 1028–1037 |
| **OO5** | Collab/Prospect join wholesale replace — דפוס דומה ל־OO1 | **Low–Med** (defer) | ~5068–5095; לא חובה ב־P0 |
| **OO6** | Cross-domain throw אחרי lists → 503 עם writes קודמים | **Med (ops)** | אין txn חוצה־דומיין — מחוץ ל־P0 reply |

#### המלצת יישום קטנה ביותר (**היסטורי — אושר ויושם מקומית**; ראה Implementation)

**שם:** Orch-Outcome-P0  
**עקרון:** להרחיב ApplyResult / reply decide הקיימים — **לא** Planner / workflow / orchestration layer חדש.

| Slice | התנהגות | קבצים |
|-------|---------|--------|
| **P0-1 (חובה)** | כש־`highRiskDidStrip` ויש `turnApplyResult` applied safe — **prepend** `formatAppliedLines` (או `formatFromResult` בלי למחוק applied) **לפני** confirm offer; אל תמחק ack ל־safe | `chat.service.ts` (~5057); reuse `apply-result-reply.ts` (`formatAppliedLines` — export אם צריך) |
| **P0-2 (מומלץ באותה יחידה אם קטן)** | Mission/job refusals → `sideFailureLines` (או domain קל ב־ApplyResult) כדי ש־Result-B / side overrides יחליפו draft הצלחה שקרי | `chat.service.ts` (הפסק `void missionApply`); `apply-failure-overrides.ts`; אופציונלי הרחבת `ApplyResultDomain` רק אם side lines לא מספיק |

**מחוץ ל־P0:** Planner; same-turn model re-loop; PostSave→SoftTry; collab/prospect reply merge (OO5); cross-domain txn (OO6); H1b reopen.

#### Test plan (ליישום עתידי)

| ראיה | חובה? | תוכן |
|------|--------|------|
| Offline unit | **כן** | high-risk strip + shopping add applied → spoken כולל ack פריט + confirm; לא confirm בלבד |
| Offline | **כן** אם P0-2 | mission `refused` → keepDraft false / side line; לא «הצלחתי» בלבד |
| Regression | **כן** | `apply-result-reply.offline` + `apply-result.offline` קיימים; high-risk confirm-only כשאין applied |
| Live / DB | **לא חובה ל־P0-1** אם offline מכסה; Live smoke אופציונלי ל־high-risk+shopping mixed |
| WhatsApp E2E | **לא** | |

**Risks:** שינוי סדר/טקסט high-risk offer; כפתורי confirm חייבים להישאר; אל תשכתב NL.  
**DB/Live:** לא נדרש לאישור P0-1 offline-first.

**סטטוס Audit:** **CLOSED**.  

### Orch-Outcome-P0 Implementation — (**IMPLEMENTED locally — not committed**, 2026-11-28)

**Composition principle (reply assembly, not per-engine wipe):** capability engines return structured outcomes; the existing reply-assembly path composes them. Shopping applied + high-risk pending confirm (+ buttons) + mission refuse must all remain visible in one turn.

**Scope done:**
- **P0-1 OO1:** `formatHighRiskOfferWithAppliedAck` — high-risk confirm prepends ApplyResult applied lines; confirm-only when nothing applied. Wired in `chat.service.ts` high-risk reply block.
- **P0-2 OO2 (minimal):** stop `void missionApply`; surface mission refuse.
- **Follow-up (Medium fix):** `mergeMissionRefuseSpoken` **appends** refuse when high-risk / Result-B / side-failure already owns spoken (`preserveCurrentSpoken`); restores confirm buttons after `setEngineResponse` chrome drop. Does **not** rebuild/wipe unrelated outcomes. False-success-only path still replaces via `formatMissionRefuseWithAppliedAck`.

**Deferred (explicit — not solved):**
- **OO3 jobs:** `JobApplyResult` has no `refused[]` — silent skips only. Follow-up: add structured job refuse/miss accounting, then sideFailureLines. **Not in this unit.**
- **OO4** `withoutFailingTurn` swallow → separate bounded follow-up (not redesigned here).
- Collab/Prospect wholesale replace (OO5); cross-domain txn (OO6).
- Full `sendChatMessage` wire integration test — helper + wire-sim only (gap documented).

**Evidence:** Offline apply-result* suites (incl. Orch-Outcome merge / wire-sim cases). Live/DB **not run**.

**קבצים:** `apply-result-reply.ts`, `chat.service.ts`, `apply-result-reply.offline.test.ts` (+ docs/rules).

**סטטוס:** **Committed and pushed** `04c62b1` (`fix(orch): preserve mixed action outcomes in replies`).

### WA Identity / 24h Window / Invitation / Pending Relay — Audit (CLOSED read-only, 2026-11-28)

**משימה:** Evidence-first audit אחרי תצפית ייצור (2026-11-27): קניות הצליחו; הופיעו משימות באיחור + pending למיכאלה + העתקת הזמנה עם placeholder «הודעה». Docs-only. **לא** יישום Templates. **לא** Commit/Push ביחידת ה-Audit.

**ורדיקט:** חלון 24ש׳ Meta CS הוא **lifecycle הודעות צפוי**, לא תנאי זהות/onboarding. הזמנת רכישה (acquisition invite) מופעלת היום גם על נמענים ידועים כש־`no_session` — **בלבול מוצר**. Placeholder `הודעה` = `formatInviteDraftSummary` כש־`askSummary` ריק/`לעדכן אותי`.

#### Target routing model (locked product — 2026-11-28; Templates scope clarified same day)

| Condition | Near-term (WA-Invite-P0) | Pre-pilot delivery (WA-Templates-P0) |
|-----------|--------------------------|-------------------------------------|
| **Open session + known** | Free-form WhatsApp OK | Free-form OK |
| **Closed session + known** | Preserve intent/body as **preservation marker**; honest session-expired copy; **not** acquisition invite | **Template** business send (mandatory) |
| **Closed session + unknown/unlinked** | Acquisition invite UX (`WhatsAppInvite` + asker forward) — **still not Graph free-form** | **Template** must also cover acquisition/invitation outside 24h (shared Template capability; flow remains distinct from known-user messaging) |
| **Open session + unknown** | N/A / rare | Product flow-specific |

**Template principle (locked):** Any **business-initiated** WhatsApp message **outside** an open 24h CS window **must** use an appropriate Meta-approved Template. Applies to **both** existing/known recipients **and** unknown/unlinked acquisition invitations.

**Separations (non-negotiable):** Account existence · Contact/phone linkage · Onboarding/consent · WhatsApp messaging-window eligibility — never collapse window→unknown.

**Deferred to WA-Templates-P0 (explicit — do not decide in Invite-P0):** automatic-send authorization policy · template selection strategy · behavior when no suitable template exists.

#### Audit findings (summary)

| ID | Verdict | Note |
|----|---------|------|
| F1 Identity ≠ window | **PASS** | `WhatsAppInbound` vs Employees/Contacts |
| F2/F5 Closed window → invite for known | **CONFIRMED BUG** vs target model | `buildColdInvitesForNoSession` / `needsColdInvite` |
| F3 Misleading copy | **CONFIRMED BUG** | «עדיין לא פתח/ה שיחה» + `coldProspect: true` always |
| F6 Templates | **Absent** | D6; mandatory pre-pilot (below) |
| F7 `הודעה` placeholder | **CONFIRMED** | `formatInviteDraftSummary` |
| F9 Shopping→Michaela same turn | **NOT PROVEN** | Needs DB/logs |
| F10 Overdue + shopping | **POTENTIAL RISK** | `needsContext` overdue seed |

#### Overdue/Stale A+B — Contextual Raising + Task Lifecycle (**VERIFICATION COMPLETE locally — not committed**, 2026-11-28)

**Status:** Implementation + current verification scope **closed**. Local work awaits **commit** (explicit product approval). Do **not** reopen A+B engine/prompt without new evidence.

**Scope verified:** Option C contextual overdue/stale raise + CLOSE / RESCHEDULE / VIEW / LEAVE_OPEN lifecycle (structured companions only; no bare `jobs.answer` cascade) + independent `reminders.remove` speaker-safe cancel + **atomic RESCHEDULE** + Reminder→Task invariant + digital-kind guards + overdue VIEW prompt precedence.

**Product invariants locked** (see also **Task–Reminder Synchronization Policy** — keep-clock exception is **not** part of A+B):
1. Deleting a reminder never deletes/closes/modifies the underlying speaker task.
2. Closing/deleting a task cancels its linked reminder.
3. Rescheduling a task **by default** syncs join / `linkedReminderId` / `reminderId` clocks (Task → Reminder), preserving the linked reminder’s **original time offset** relative to the task move — automatic sync proven offline/eval-db in A+B.
4. Reminder cancel inside CLOSE/RESCHEDULE tx never soft-deletes speaker task rows.
5. Lucy worker להזכיר cleanup stays separate from the speaker task.
6. **Reminder → Task:** changing a reminder alone must never mutate speaker due date, title/label, recurrence meta, or other speaker task state. `syncLinkedWorkerTaskClock` syncs only an explicit live `workerItemId` (Lucy worker); never resolves by `reminderId`; absent id → no-op.

**Done:**
- `overdue-stale-lifecycle.ts` — classify / strip / VIEW refuse / false-success gate / offered marks / `$transaction` CLOSE+**atomic RESCHEDULE** (task dates + clock shifts + Lucy job + nudge cancel); post-commit shift audits only; no `clockSyncFailed` path.
- `chat.service.ts` — wire before list apply; `skipCloseJobIds` into `applyJobActions`; Option C OVERDUE/STALE prompt + **VIEW PRECEDENCE**; mark offered only when raise shown.
- `reminder.service.ts` — `removeReminderAndLinkedWorkerTask` soft-deletes only `workerItemId`; optional `db?:` on shift helpers; **`syncLinkedWorkerTaskClock` Reminder→Task fix** (no `reminderId` fallback).

**Atomic RESCHEDULE (proven offline + eval-db):** speaker task due-date updates + all linked one-shot reminder shifts (join / `linkedReminderId` / `reminderId`) + Lucy self-job soft-delete + nudge cancel run inside the same `$transaction`. Mid-shift failure → `ok: false` / `tx_failed`; no success audits for rolled-back work. **Standing-move and ordinary employee-records list-update atomicity were not covered** (out of scope).

**Reminder→Task fix (proven offline + eval-db):** callers pass explicit live `workerItemId` from the clock FK; when null, sync no-ops. Task→Reminder via `shiftLinkedClocksForTaskMove` unchanged (default path).

**Verification — consolidated (2026-11-28):**

| Kind | Evidence | Result |
|------|----------|--------|
| Offline / Unit | Reminder↔Task focused suites (link + task-move + occurrence + recurrence-apply) | **55/55** |
| Offline | Lifecycle classifier/atomic suites | **20/20** |
| Offline | VIEW precedence prompt (`overdue-view-precedence.offline.test.ts`) | **3/3** |
| DB / Integration | `overdue-stale-reschedule.eval-db.test.ts` on `workee_test` (atomic RESCHEDULE 3-link; real `$transaction` rollback; CLOSE+authz; VIEW refuse; Option C stamp; Reminder↔Task) | **7/7** |
| Live Stage 0 | Safety preflight (workee_test, WA impossible, fire off, isolation) | **PASS** |
| Live S1–S2 | Option C unrelated Act no raise; task-context raise-or-silence | **PASS** |
| Live S3–S4 | RESCHEDULE + CLOSE full `sendChatMessage`/apply | **PASS** |
| Live S5 | VIEW re-proof after precedence: both overdue IDs in `show_dump_ids`; both titles spoken; tasks unchanged; overdue job open; jobs/lists empty | **PASS** |

**Live artifacts:** `backend/scripts/.tmp-overdue-stale-ab-live.json` (S1–S4 era); `backend/scripts/.tmp-overdue-s5-view-reproof-live.json` + livefacts/instructions/raw-reply (S5 re-proof).

**Overdue VIEW prompt precedence:** competition between generic category SHOW and overdue VIEW resolved in `OPEN_JOBS_RULES` OVERDUE TASKS (`VIEW PRECEDENCE`); Live S5 re-proof confirms model emits `show_dump_ids` covering both seeded overdue ids.

**Explicit limitations (not claimed by A+B verification):**
- Standing-move / ordinary list-update atomicity — **not covered**.
- Lucy’s explicit spoken notice that a linked reminder moved with a task reschedule — product requirement under Task–Reminder Sync Policy; **not** a dedicated Live acceptance gate in A+B.
- Keep-clock exception (reschedule task, preserve reminder time) — **separate future unit; not implemented**.
- Production deploy / commit / push — **not done**.

**קבצים:** `overdue-stale-lifecycle.ts`, `chat.service.ts`, `jobs.service.ts`, `reminder.service.ts`, offline + eval-db + Live harness tests (`overdue-stale-ab.live-sendchat.eval-db.test.ts`, `overdue-s5-view-reproof.live-sendchat.eval-db.test.ts`, `overdue-view-precedence.offline.test.ts`), docs/rules.

#### Task–Reminder Synchronization Policy — (**LOCKED product decision**, docs-only 2026-11-28)

**Status:** Product lock recorded. **Not** mixed into Overdue/Stale A+B implementation scope. No production/code/test change in this docs unit.

**Policy (authoritative):**
1. **Default:** When the user reschedules a task, linked reminder(s) automatically move with the task (**Task → Reminder**), **preserving the original time offset** between task due and reminder fire.
2. **User communication:** Lucy must **explicitly** tell the user that the linked reminder was also rescheduled.
3. **Explicit exception (future):** If the user specifically asks to keep the reminder at its original time, Lucy must preserve that reminder time while still rescheduling the task.
4. **Directionality unchanged:**
   - **Task → Reminder:** allowed by default.
   - **Reminder → Task:** **prohibited** — changing a reminder alone must never modify its linked speaker task.

**Implementation status (honest):**
| Clause | Status |
|--------|--------|
| Default Task → Reminder auto-sync (incl. offset preservation on shift path) | **Implemented** — proven Offline Reminder↔Task **55/55** + eval-db A+B (`shiftLinkedClocksForTaskMove` / RESCHEDULE) |
| Explicit user notice that the reminder moved | **Product requirement locked** — **not** claimed as a dedicated Live/prompt acceptance gate under A+B |
| Keep-clock exception (reschedule task, preserve reminder) | **Committed** `0775a8a` — structured `keep_reminder_time` on `lists.update`; one-off only |
| Reminder → Task forbidden | **Implemented** — Reminder→Task invariant + digital-kind guards proven offline/eval-db under A+B |

#### Task–Reminder Keep-Clock Exception — (**COMMITTED and PUSHED** `0775a8a`, 2026-11-29)

**Status:** Minimal P0 after A+B `b63991e`. Model emits structured `lists.update` field `keep_reminder_time: true` only on explicit keep-reminder asks; engine skips `shiftLinkedClocksForTaskMove` for that task (exact absolute `fireAt` preserved; digital worker להזכיר left put). Absent/false → default offset shift. Standing recurrence **out of scope** (`keep_reminder_time` does not skip `shiftLinkedClocksForStandingMove`). Overdue RESCHEDULE **honors** the same field via `keepReminderTimeById` in `overdue-stale-lifecycle.ts` (no silent bypass). Reminder→Task still prohibited. No new planner/table/engine.

**קבצים:** `LLM.action.json`, `LLM.config.json`, `keep-reminder-time.ts`, `employee-records.service.ts`, `overdue-stale-lifecycle.ts`, `chat.service.ts` (ONE-OFF TASK MOVE prompt), tests `keep-reminder-time.offline|eval-db|live-sendchat`, docs/rules.

#### WA-Invite-P0 — (**COMMITTED and PUSHED** `9d66e15`, 2026-11-28)

**Done (product routing / copy — not Templates):**
1. `buildColdInvitesForNoSession` splits **known** vs **unknown** (`isKnownWhatsAppRecipient`).
2. Known + closed window → `recordSessionExpiredPendingOutbound` + `formatSessionExpiredKnownNotice` — **no** acquisition `WhatsAppInvite` / “never opened” copy.
3. Unknown/unlinked → existing `createWhatsAppInvite` (asker-forward UX until Templates-P0).
4. Body via `resolveOutboundBody` (no `לעדכן אותי`→`הודעה` when real text exists).

**Preservation marker vs pending queue (honest — review 2026-11-28):**
- Current store = **AuditEvent** (`wa_session_expired_pending` / `detail.kind=wa_template_pending` + full body) + **DeliveryAttempt** `purpose=wa_template_pending` ending `status=failed` / `lastError=no_session:awaiting_template`.
- This is a **preservation / observability marker**, **not** a durable Templates claim-queue. No consumer API; `failed` is reclaimable by `decideDeliverySend`; AuditEvent inserts are **not** idempotent (duplicates on repeat). Templates-P0 must own a real pending/claim design (may migrate from these markers).
- **Privacy:** full body in asker-scoped AuditEvent detail; not in speaker HISTORY_ACTIONS; no TTL yet — resolve retention in Templates-P0.
- **Identity coverage:** “known” = phone match on asker’s employees∪externalPartners or contacts; Lucy user not in that pool may still classify unknown (documented gap).

**Verification (bounded, 2026-11-28):** `applyClosedSessionOutboundRouting` wire offline (known→0 invites / unknown→invite / mixed); helper + idempotency (audit not idempotent) + identity/privacy/marker notes above. Live/DB/prod **not** run. No real WhatsApp sends.

**קבצים:** `wa-session-expired-pending.ts` (`applyClosedSessionOutboundRouting`), `chat.service.ts`, `audit.service.ts`, tests, docs/rules.

**Out of unit:** Template Graph send; auto-send auth; template selection; no-template policy; F9/F10.

#### WA-Templates-P0 — **mandatory pre-pilot milestone** (not optional; **not started**; **deferred**)

**Product lock unchanged:** any business-initiated WhatsApp **outside** an open 24h CS window **must** use a Meta-approved Template (known **and** unknown/acquisition) before pilot.

**Infrastructure dependency (locked 2026-11-28) — Templates work must wait until both are true:**
1. Lucy has moved to **cloud infrastructure**.
2. WhatsApp account/business setup is upgraded from the current **free-account** setup to one that supports the required **approved-template** workflow.

Until those prerequisites land: **do not** treat WA-Templates-P0 as the immediate next implementation task; **do not** treat it as a blocker for current product/engineering development (A+B commit, Keep-Clock, other approved units). Templates remain **mandatory before pilot**, not optional.

**Scope (when unblocked):** Shared Template-based **business-initiated** delivery when 24h window is closed — for **both**:
1. Existing/known recipients (replace free-form / session-expired park).
2. Unknown/unlinked **acquisition/invitation** messages (same Template capability; product flow stays distinct from known-user messaging).

Must cover before pilot (once infra+account ready):
- Approved template selection (strategy **undecided** until this unit)
- Parameter mapping from preserved pending payload / invite draft
- Policy / category compatibility
- Delivery status, failures, retries, observability
- Automatic-send authorization policy (**undecided**)
- Behavior when no suitable template exists (**undecided**)

**Depends on:** (a) cloud Lucy + template-capable WhatsApp business account; (b) WA-Invite-P0 known/unknown split + markers. **Do not** ship pilot on acquisition-invite UX or free-form outside window.

**סטטוס Audit:** **CLOSED**. **WA-Invite-P0:** `9d66e15` on origin. **WA-Templates-P0:** not started; **deferred** on infra/account.

### H1a — Compact Capability Knowledge / Familiarity Inject (2026-11-28)

**COMPLETED — committed** `9858c80` (`feat(hybrid): inject compact SPEAKER_CAPABILITY_KNOWLEDGE (H1a)`). Do **not** reopen without new evidence. Push/Deploy still require separate approval. **לא** H1b/H1c / Tips-P0b.

**מה נעשה:** בלוק `SPEAKER_CAPABILITY_KNOWLEDGE` ב־`composeTurnContext` (אחרי HELP_MEMORY): Soft Try–relevant catalog ids בלבד; מצבים `shown` | `unfamiliar` + blurb קצר; **לא** מזריק tried/using/suppress (נשארים ב־HELP_MEMORY); **לא** 65 טיפים; speaker-scoped כ־HELP_MEMORY.

**קבצים:** `opportunity.service.ts` (`formatSpeakerCapabilityKnowledge*`, `estimateFactBlockTokens`); `chat.service.ts` (wire); tests `h1a-capability-knowledge.offline.test.ts` + Live `h1a-capability-knowledge.live-sendchat.eval-db.test.ts`.

**Token budget (acceptance):** preferred 100–150; max average **200** additional input tokens for the **CK block alone**.

**Measurement (keep kinds separate):**
- **Heuristic (CK block only):** `estimateFactBlockTokens` (Latin≈4 chars/token, Hebrew≈2.5) on the `SPEAKER_CAPABILITY_KNOWLEDGE` substring — **not** provider tokenizer.
- **Provider-measured (full turn):** `usage.input_tokens` / `output_tokens` / `total_tokens` / `input_tokens_details.cached_tokens` from the live `createResponse` (`gpt-6-luna` via `LLM.config.json`). Per `llm-usage.service.ts`: **`input_tokens` already includes `cached_tokens`**; uncached ≈ `input_tokens - cached_tokens`. The ~97k figure is **full-turn** input (system instructions + all liveFacts + user message), **not** H1a-only.
- **Provider A/B incremental CK delta:** **not measured** — no CK kill-switch without a code change; identical dual calls also fight prompt-cache / conversation variance. Do **not** treat heuristic CK size as a measured provider delta.
- **Monetary $/1k–100k turns:** **not established** — no in-repo `LlmModelPrice` row proven for `gpt-6-luna` in this validation.

| Scenario | Value | Kind |
|----------|-------|------|
| Full Soft Try–relevant unfamiliar CK | ≤150 | Heuristic (offline assert) |
| Live CK fresh / after list_share using | ~134 / ~120 | Heuristic on CK substring |
| Full-turn input (H1a Live) | ~97,060 / ~97,521 | **Provider-measured** |
| Cached subset (same turns) | 0 or ~94,887 (order/cache-dependent) | **Provider-measured** (`cached_tokens` ⊆ `input_tokens`) |
| Output (same turns) | ~387 / ~449 | **Provider-measured** |

**Evidence (post focused validation 2026-11-28):**
- Offline H1a + opportunity HELP_MEMORY + turn-context-parity + pie-arbitration + soft-try-tip-suppress-p16 + soft-try-pie-arbitration + capability-catalog.
- G6: `filing-ambient-privacy.eval-db` 4/4.
- Live H1a smoke **2/2** (`scripts/.tmp-h1a-capability-knowledge-live.json`).
- **tips-phase1-ab Live: 7/7** (re-run after H1a).
- **shopping-intent-persist Live: 10/10** (re-run after H1a).
- **Not run:** WhatsApp tip E2E; provider CK on/off A/B.

**Out of scope (unchanged):** tip picker/catalog; Soft Try capability enum; PIE; authz; H1b/H1c.

### Tips-Discovery — Deep Catalog & Pipeline Map (read-only, 2026-11-28)

**משימה מאושרת:** Discovery מעמיק לפני Tips-P0a. **אין** שינוי קוד/Prompt/Schema/תוכן בקטלוג ביחידה זו; **אין** Commit/Push/Deploy. Baseline = **committed HEAD** (`tip-catalog` / `tips.service` / `pie-arbitration`). Uncommitted Tips-P0a WIP קיים בעץ (הושהה) — **לא** חלק מממצאי baseline; לא למחוק; לא להמשיך עד אישור אחרי Discovery.

**יחס ל־Tips-Audit:** מרחיב ומדייק — לא פותח מחדש את ורדיקט Soft Try≠Tips / no recommendation engine.

#### D1. Architecture Map (שכבות Tips)

```text
SYSTEM_TIP_SEEDS (tip-catalog)
  → ensureDefaultTips → Tip rows (systemSeed; text/tier synced each turn)
PRE-LLM: formatAvailableTipsContext(requireNextStep:true) → AVAILABLE_TIPS
         + SPEAKER_HELP_MEMORY (familiarity / tip: / soft: suppress)
MODEL: optional metadata.tips[]; Soft Try only in opportunity.preview
POST-APPLY: collectAppliedTipOps + buildTipTurnGates + tipExtraFacts
  → hasEligibleTipCandidateForTurn (peek, no TipProgress)
  → evaluateValidModelComplementaryOffer
  → decidePieArbitration (one initiative: Soft Try ≻ reminder ≻ tip; Quiet/cadence/FI/consent)
  → allowTipResolve? → resolveAndRecordTipsForTurn
       static: renderStaticTipText({tokens})
       dynamic: composeCatalogTip(LLM) from author prompt + FACTS
  → recordOpportunityOffered(tip:key) must created:true → TipProgress → spoken bubble
```

| Layer | Types / mechanisms |
|-------|-------------------|
| **Catalog ladder** | Per topic: basic / intermediate / advanced (+ edit/delete mids). Order bands 1xx–7xx. `unlockAfterKey` **all null** in seeds — unlock is **tier-topic**: mid needs any basic of topic shown; adv needs mid. |
| **Complementary** | `COMPLEMENTARY_TIP_KEYS` prefer after mutate: HEAD = `shopping_basic_add`, `tasks_mid_when`, `reminders_adv_repeat`, `directory_mid_send`. |
| **Contextual gates** | Peer (`shopping_basic_add`), undated task (`tasks_mid_when`), one-shot reminder (`reminders_adv_repeat`), contact name (`directory_mid_send`). |
| **General / EI ads** | `general_*` + `web_lookup_followup` — model pick / special path; excluded as capability ads under next-step. |
| **Prospect** | `prospect_onboard_{tasks,shopping,reminders}` — auto turns 1/3 **only if** `prospectOnboarding.enabled`; chat hard-sets `enabled:false`. |
| **Guest** | `guest_terms` (guestLucy); `guestSpeaker=false` in member chat. |
| **Static vs Dynamic** | Default static token fill; `outputMode:"dynamic"` → tip-compose LLM. |
| **New vs veteran** | TipProgress maxShows/cooldown + familiarity `using` suppress; **no** separate onboarding engine. |

#### D2. Catalog inventory (HEAD — 65 seeds)

| Bucket | Count | Notes |
|--------|------:|-------|
| Total `SYSTEM_TIP_SEEDS` | 65 | |
| `triggerKind: action` | 50 | ladders |
| `triggerKind: general` | 14 | live-domain ads + web_lookup |
| `triggerKind: model` | 1 | |
| `outputMode: dynamic` | **3** | `shopping_basic_add`, `reminders_adv_repeat`, `web_lookup_followup` |
| `outputMode: static` (default) | 62 | |
| `unlockAfterKey` non-null | **0** | fake ladder; tier unlock only |
| Order collision | `808` | `general_smartschool` + `general_watch` |
| Text class (seed surface) | 0 next-step Hebrew; ~45 how-to-quote; ~8 bare-ad; 2 dynamic-prompt; ~10 other (`general_*`) | vs PIE `tipTextHasNextStep` |

**Topics:** shopping 7 · tasks 7 · meetings 8 · custom 7 · filing 7 · reminders 7 · directory 7 · guest 1 · null/general 14.

**Placeholders in seeds:** only the 3 dynamic tips use `{item_label}` / `{list_type}` / `{reminder_title}` / `{search_topic}`. **No** static ladder tip uses `{item_label}` in HEAD.

Full machine inventory: `backend/scripts/.tmp-tips-discovery-inventory.json` (generated read-only parse of HEAD; not product code).

#### D3. Capability → Tips Matrix (engine catalog)

14 `CAPABILITY_CATALOG` ids bind tip keys for familiarity suppress:

| Capability | Tip keys (HEAD) | Soft Try domain |
|------------|-----------------|-----------------|
| `shopping_list` | show/bought/qty/edit/delete + prospect_shopping | *(not in soft lists — soft `lists` = custom_list)* |
| `list_share` | **`shopping_basic_add`**, `shopping_adv_share`, custom_mid_share, filing_adv_share_nav | **share** |
| `tasks_list` / `standing_tasks` / `meetings_calendar` | task + meeting ladders | — |
| `custom_list` | custom ladder | **lists** |
| `filing_store` / `filing_media` | filing ladder + general_filing_media_ask | **filing** |
| `reminder_one_shot` / `reminder_recurring` / `reminder_watch` | reminder ladder; `reminders_adv_repeat`; `general_watch` | **reminders** |
| `directory_contacts` / `directory_share` | directory ladder + adv_share | share (book) |

**UNMAPPED tips** (no capability id): `guest_terms`, `web_lookup_followup`, most `general_*` (except filing_media_ask / watch mapped).

**Lucy Act surface (not all have tips):** lists (shopping/tasks/custom + share/assign), filing (+ media attachments), reminders (one-shot/recurring/watch/compose), directory (+ share_book), messages, confirm, handoff, web_lookup / live domains, UWM — Tips cover ladders for lists/filing/reminders/directory/meetings; **messages/handoff/confirm** have no tip ladder.

#### D4. Dynamic Contextual Tips — assessment

| Mechanism | Reality (HEAD) |
|-----------|----------------|
| Turn facts | `tipTurnFactItems` + `tipExtraFacts` (`item_label`, `reminder_title`, `assignee_name`, `search_topic`, …) |
| Static fill | `renderStaticTipText` — only if template contains `{token}` |
| Dynamic compose | 3 tips; LLM must ground in FACTS |
| **Qty example (`shopping_mid_qty`)** | **Static** fixed copy «עגבניות 2 ק״ג» — **does not** substitute the item just added (milk → still tomatoes). **Not** true action-grounded expansion today. |
| Share complementary | Dynamic `shopping_basic_add` author prompt mentions share; Live (2026-11-24) delivered Hebrew «רוצה לשתף את «לחם»…» via compose — **same channel Soft Try also owns** → L2 fail |
| Stage B offline fixtures | Tests inject Hebrew next-step + `{item_label}` **not** matching HEAD seeds — **fixture/catalog drift** |

#### D5. Activation gates (starvation stack)

1. `requireNextStep:true` always in chat tip pick + AVAILABLE_TIPS.  
2. `tipKeyExcludedAsCapabilityAd` → all `general_*` + `prospect_onboard_*`.  
3. `tipTextHasNextStep(seed text)` — HEAD seeds: **almost none** are Hebrew `?`+verb; dynamic Write-prompts need English offer/ask/רוצה — `shopping_basic_add` / `reminders_adv_repeat` prompts **lack** that → **complementary set misaligned with gate** (Stage B fixtures hide this offline).  
4. Soft Try valid → tip peek false.  
5. Reminder act_followup (balanced/quiet) ≻ tip.  
6. Quiet / cadence 1/3 / consent / FI / invite / progress.  
7. Familiarity `using`; soft↔tip suppress; TipProgress `maxShows` (usually 1); peer/undated/phone gates.  
8. Tier unlock: if no basic ever shows → mid/adv locked.  
9. Delivery: `recordOpportunityOffered` must `created:true` before TipProgress / bubble.

**Hard-off:** `prospectOnboarding.enabled:false`; `guestSpeaker=false`.

#### D6. Personalization & learning

| Signal | Effect on Tips |
|--------|----------------|
| TipProgress | quota / cooldown / ladder unlock |
| IO `tip:` / `soft:` suppress | blocks tip and cross Soft Try |
| Familiarity tried/using | soft-try tips vs action tips (using) |
| ESD / recurring needs | **Soft Try (G4)** — Tips do **not** pick by ESD |
| כן/לא | reminder/FI — **not** tip-accept learning |

#### D7. Content quality & gaps

- Natural Hebrew how-to catalog is large but **production-gated out** by next-step.  
- Duplicate share ownership: tip `shopping_basic_add` (list_share) ↔ Soft Try `share` (L2).  
- Qty/when/repeat expansion tips exist as **education**, not entity-grounded next-step invites (except Live compose accidents / fixtures).  
- `docs/qa/tips-ladder-catalog.md` stale vs seeds.  
- WIP Tips-P0a (uncommitted) already drafts how-to emit + `shopping_adv_share` complementary — **paused**; Discovery does not endorse that design until product approves a plan.

#### D8. Staged refactor plan (proposal only — **not approved**)

| Action | Candidates | Intent |
|--------|------------|--------|
| **KEEP** | Soft Try channel; PIE one-initiative; TipProgress/IO; contextual gates; familiarize suppress; ladder topics structure | Do not rebuild |
| **UPDATE** | Complementary seed texts ↔ `tipTextHasNextStep` (or selective emit rule); share tip key vs Soft Try (`shopping_basic_add` vs `shopping_adv_share`); `shopping_mid_qty` / when / repeat → entity `{item_label}` next-step where product wants Tip channel | Tips-P0a core |
| **MERGE** | Duplicate share copy across tip+Soft Try expectations in Live harness | One owner per turn |
| **DELETE / quiet** | Non-emitable bare ads that only starve ladder; order `808` collision | P1 catalog prune |
| **ADD** | Only if proven gap after UPDATE: entity-grounded qty tip; optional prospect exception — **not** new engine/table | P0b/P1 after evidence |
| **DEFER (P0b)** | ESD-driven tip selection; new↔veteran Live CO gate | T-P0-3 |

#### D9. Acceptance criteria (for future Tips-P0a — pending approval)

- Offline: emitability matrix (which keys pass next-step/how-to rule); complementary prefer; peer/undated/phone gates; Soft Try XOR tip share; suppress/cadence.  
- Live: retest tips-phase1 **L2** (channel); focused new vs veteran if touched.  
- §6.3 non-reg: Soft Try/G4, PIE/G5 offline, shopping/tasks Act persist class.  
- Honesty: HEAD seed text ≠ Stage B fixture ≠ composed Live bubble — tests must bind the real seed path.  
- **No** recommendation engine / new memory table.

#### D10. Clear recommendation (historical at Discovery close)

1. **סגור Tips-Discovery** — ממצאים לעיל.  
2. **בוצע מאז:** Tips-P0a committed `a95a54c` (ראה §7 Tips-P0a) — לא לשכתב Discovery כאילו P0a עדיין ממתין ליישום; שורות WIP היסטוריות למטה הן רקע Discovery בלבד.
3. **מועמד:** Hybrid Intelligence Architecture Decision / Tips-P0b (§1.2) / catalog P1 / prospect — נפרדים; לא מאושרים.
4. Preserve unrelated WIP.

#### D11. Subagent cross-check (same day — read-only; HEAD vs WIP)

Deep-dive agents inventoried **working-tree** files that already contain paused Tips-P0a WIP. Product baseline for Discovery remains **committed HEAD** (D1–D9). Do not treat WIP inventory as shipped behavior.

| Dimension | HEAD (baseline) | WIP on disk (paused Tips-P0a) |
|-----------|-----------------|-------------------------------|
| Next-step gate | `tipTextHasNextStep` + exclude general/prospect | `tipMayEmitUnderNextStepMode` = next-step **or** quoted how-to; prospect opt-in flag only |
| Complementary share key | `shopping_basic_add` | `shopping_adv_share` (+ peer gate); basic_add → static how-to |
| Complementary seed style | mostly educational / dynamic Write-prompts; **0** Hebrew `?`+verb seeds | 4 complementary + `web_lookup_followup` as next-step Hebrew/`{token}` |
| Dynamic seeds | 3 (`shopping_basic_add`, `reminders_adv_repeat`, `web_lookup_followup`) | mostly demoted to static next-step; web_lookup still dynamic |
| Prospect under `requireNextStep` | auto path blocked | path wired if `enabled:true`; chat still `enabled:false` |
| `shopping_mid_qty` | static fixed «עגבניות 2 ק״ג» | **unchanged** — still not entity-grounded |
| Extra gap noted | — | `directory_mid_send` complementary but **UNMAPPED** in capability-catalog (no familiarity bind) |

Full WIP seed table (65 rows, verbatim) lives in the catalog inventory agent transcript — useful for P0a design review after re-approval; **not** a second source of truth over HEAD until committed.

#### Evidence addendum (Tips-Audit subagent deep-dive, same day — still read-only)

- **Catalog size:** 65 `SYSTEM_TIP_SEEDS` (not TipEvent table). Show → `TipProgress`; accept/decline/ignore → `InteractionOpportunity` (`capability_opportunity:tip:{key}`).
- **Emittable complementary set (practical):** primarily `COMPLEMENTARY_TIP_KEYS` = `shopping_basic_add`, `tasks_mid_when`, `reminders_adv_repeat`, `directory_mid_send` under PIE next-step; plus optional model-picked / `web_lookup_followup`.
- **Hard-disabled in `chat.service`:** `prospectOnboarding.enabled: false`; `guestSpeaker = false` (view-only guest tip peek off). Wave1 guest-onboarding tips e2e historically **20/24** with Tip#1/#2 / cold tip failures aligned with this.
- **Delivery surface:** Tips append as **engine spoken bubbles** after model reply (H5 `recordOpportunityOffered` then `recordTipShown`) — not Soft Try metadata.
- **Learning gap:** כן/לא resolves reminder/FI offers, **not** tip-specific accept; tip decline = scoped suppress / TTL / familiarity.
- **Docs drift:** `docs/qa/tips-ladder-catalog.md` stale vs seeds (e.g. `shopping_basic_add` meaning); seed order collision `general_smartschool` / `general_watch` both `order: 808`.
- **Live rates (not re-run this audit):** tips-phase1-ab **5/6** (L2 Soft Try↔tip); p16 soft↔tip suppress **4/4**; WhatsApp tip E2E **not proven**.

### NI-B4-P0 — Proposed Acceptance Matrix + Live coverage (2026-11-28) — **COMPLETED**

**סטטוס יחידה:** **COMPLETED** (סגירה מאושרת מוצר, 2026-11-28).

**משימה מאושרת:** הוכחת **אינטגרציה משמעותית** של יכולות Unified Personal Intelligence שנבדקו (לא רק כיסוי Soft Try/רשימות). קיבוע **NI-B4 Proposed Acceptance Matrix** (משוחזרת — **לא** רשימה קנונית היסטורית) + Live ל־#4/#6 + שרשרת רב־תורית + §6.3 ממוקד. **אין** מנוע/טבלה/אבסטרקציה חדשים.

**היקף הוכחה (חשוב):** NI-B4-P0 **אינו** מוכיח ש־Unified Personal Intelligence (§1.1) הושלם במלואו. הוא מוכיח אינטגרציה משמעותית של היכולות והתרחישים שנבדקו במטריצה (reuse + Live חדש). §1.1 נשאר מטרת־על מצטברת.

**הגדרת המטריצה:** משוחזרת מ־NI-Audit Live-eval outline + §3/§3א + שערי G4/G5/NI-P0/G6 — מקור הקוד: `backend/src/eval/ni-b4-acceptance.ts`.

| # | תרחיש | Evidence layer | סטטוס P0 |
|---|--------|----------------|----------|
| 1 | new_vs_veteran | docs_pointer / partial Live | **PARTIAL / NOT FULLY PROVEN** — נשאר פער פתוח; לא נסגר כשער מאוחד |
| 2 | one_off | **reuse** G4 Live | reuse_prior_live |
| 3 | recurring Soft Try | **reuse** G4 Live | reuse_prior_live |
| 4 | temporary listen («יום עמוס») | **Live חדש** NI-B4-P0 | **live_proven_p0** |
| 5 | existing list | **reuse** G4 Live | reuse_prior_live |
| 6 | multi-list ambiguous | **Live חדש** NI-B4-P0 | **PASS** בריצה הסופית; **Flaky residual** — ריצה מוקדמת באותה יחידה כשלה ב־blind-add (ניחוש רשימה בלי clarify) |
| 7 | Soft Try accept / UPI chain | **Live חדש** multi-turn | **live_proven_p0** |
| 8 | Soft Try suppress | **reuse** G4 Live | reuse_prior_live |
| 9 | Voice A-track | **reuse** NI-P0 Live 15/15 | reuse_prior_live |
| 10 | privacy + silence | **reuse** G6 + G4 silence; Privacy eval-db 4/4 ביחידה | reuse_prior_live |

**פערים פתוחים להמשך (בלי מימוש עכשיו):**
1. **#1 new↔veteran** — PARTIAL / NOT FULLY PROVEN.
2. **#6 multi-list** — Flaky residual (blind-add מוקדם מתועד; PASS סופי לא מוחק את הסיכון).

**Live חדש (suite):** `backend/tests/ni-b4-p0-unified-scenarios.live-sendchat.eval-db.test.ts` → report `backend/scripts/.tmp-ni-b4-p0-unified-scenarios-live.json` — **3/3** בריצה הסופית.

**שרשרת UPI (Live):** Understand→Remember (filing) → correction (ספקים ב־ESD) → Soft Try אישי (`opportunity.preview`) → כן מפורש → Act (רשימה אחת) → Learn (אין Soft Try create / אין כפילות). לפני Soft Try אחרי תיקון: eval hygiene מנקה Soft Try מוקדם מ־Remember (cooldown/`offered`) — לא API מוצר.

**Offline:** `ni-b4-acceptance.offline.test.ts` + G4 opportunity + G5 PIE — **74/74** scorers/non-reg ממוקד.

**§6.3 (ממוקד; לא re-run מלא בלי הצדקה):**

| Capability | Layer | Result |
|------------|-------|--------|
| G4 Soft Try opportunity | offline | 30/30 (reuse run in unit) |
| G5 PIE arbitration | offline | 39/39 (reuse run in unit) |
| G6 Privacy ambient | integration eval-db | **4/4** (re-run) |
| NI-P0 Voice | Live prior | **reuse** 15/15 — לא הורץ מחדש |
| EI-P0 | Live prior | **reuse** 3/3 — לא הורץ מחדש |
| Shopping Act | Live prior | **reuse** 10/10 — לא הורץ מחדש |
| NI-B4 Live #4/#6/chain | Live | **3/3** final |

**לא הורץ / לא הוכח כהצלחה מלאה:** #1 new↔veteran מאוחד; WhatsApp E2E; TQ; יציבות #6 על פני N ריצות; Soft Try channel-split prose leak בשולי Soft Try (ידוע מ־G4); השלמת UPI §1.1 במלואה.

**סגירה:** **COMPLETED** כהוכחת אינטגרציה משמעותית של היכולות שנבדקו — **לא** כהוכחה ש־UPI הושלם. פערים #1/#6 נשמרים ב־Roadmap/ONGOING. אין Tips/EI-Pilot/TQ ביחידה זו.

### NI-B4 Audit — Unified NI Scenarios 1–10 (read-only, 2026-11-28)

**משימה מאושרת:** Audit כיסוי בלבד. אין שינוי קוד/Prompt/Schema; אין Commit/Push/Deploy של יישום.

**ממצא מרכזי:** **אין רשימה ממוספרת קנונית 1–10 ב־`docs/`**. NI-B4 במפת הפערים = «סוויטת NI מאוחדת (תרחישים 1–10) חסרה». המקור הקרוב ביותר הוא קווי מתאר מ־NI-Audit Live-eval (לא נשמר כמפרט ממוספר): new vs veteran; one-off vs recurring; recurring should/should-not list Soft Try; existing / multiple lists; accept / decline / ignore Soft Try; greet/thanks/share/practical/follow-up; unseen fixtures; G6 privacy — בתוספת דוגמאות §3 ו־§3א A/B.

**שחזור תרחישים (לא Acceptance שסומן כעובר):**

| # | תרחיש (reconstructed) | אמור להוכיח | נבדק בפועל | חסר | מינימום להשלמה |
|---|----------------------|-------------|-----------|-----|----------------|
| 1 | New vs veteran | HELP_MEMORY/familiarity משנים הצעה | חלקי: G4 fixtures photo/parent; P1.3/P1.7 | שערי NI מאוחד new↔veteran | Live 2 חשבונות + HELP_MEMORY contrast |
| 2 | One-off | אין Soft Try workflow עמיד | **חלקי חזק:** G4 `one_off`; G1 T4/T5 | איחוד עם Voice/Act באותה סוויטה | Reuse G4 case ב־harness NI-B4 |
| 3 | Recurring → Soft Try OK | דפוס → `opportunity.preview` | **חלקי חזק:** G4 photo/parent Soft Try; G1 file | §3 «לקוחות שלא שילמו» כתרחיש NI | Live recurring → Soft Try + channel split |
| 4 | Recurring/temp → silence / no invent list | שתיקה נכונה | חלקי: G4 silence; אין Live ל־«יום עמוס → listen» | §3 listen scored | Live busy-day → no list Soft Try |
| 5 | Existing list | reuse / לא כפילות | **חלקי:** G4 `existing_list`; shopping respect-existing | — | Reuse ב־harness |
| 6 | Multiple / ambiguous lists | clarify לא לנחש | **חלש** — אין NI Live | שערי clarify | Live ≥2 lists + ask |
| 7 | Soft Try accept → using | follow-through / HELP_MEMORY | חלקי: S4 using Live | multi-turn accept→using ב־NI suite | Live accept path |
| 8 | Soft Try decline/ignore → suppress | לא חוזר | **חלקי חזק:** G4 suppress; P1.6 | — | Reuse ב־harness |
| 9 | Voice A-track | טבעיות/המשכיות | **חזק:** NI-P0 Live 15/15 | לא «מאוחד» עם B | Pointer ל־NI-P0 ב־suite |
| 10 | Unseen + silence + G6 | פרטיות + שתיקה + fixture חדש | חלקי: G6 privacy Live/DB; G4 silence | fixture «unseen» ייעודי ל־NI | Privacy smoke + silence + fixture חדש |

**אינטגרציה בין שכבות:** אין סוויטה אחת שמוכיחה Understand→ESD/HELP_MEMORY→Act→Soft Try→Tips→PIE→EI באותו סיפור multi-turn. הקיום מפוזר: Act (`shopping-intent-persist`), G4, G5, G1/G2, NI-P0, EI-P0, Tips phase1.

**Multi-turn זיכרון/תיקון:** קיים חלקית (G1 T8, G2 lifecycle, NI-P0 continuity×2, S4) — **לא** כשער NI-B4 מאוחד ללמידה מתיקון + שינוי הקשר.

**§6.3 סיכונים ליחידת NI-B4 עתידית:** Act shopping · G4 Soft Try · G5 PIE · G6 privacy · NI-P0 Voice · EI-P0 routing — לא לפתוח מנוע חדש; לא לשבור channel split.

**המלצה (Audit):** NI-B4 הוא **בעיקר השלמת כיסוי בדיקות + קיבוע הגדרת 1–10**, לא מימוש מוצר חדש. → **בוצע ב־NI-B4-P0** (ראה §7 «NI-B4-P0»).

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

### EI fault-injection T1–T6 — (ACCEPTED evidence, local; 2026-11-29)

**סטטוס:** ראיות **התקבלו**. Test/harness בלבד; **לא committed / לא pushed**. נתיבי offline + eval-db test/harness (במקרי eval-db משתמשים ב-stub LLM כשזה רלוונטי) — **לא** כיסוי Live model-in-loop רחב. **לא** מחליף את יחידת **CP1–CP3** (שנסגרה בנפרד ב־gap-fix `c9dcd51`).

| Unit | Files | Result |
|------|-------|--------|
| T3 + T4 | `backend/tests/external-cache-singleflight.offline.test.ts` | external-cache-singleflight suite **10/10**, including T3/T4 additions |
| Weather offline | `backend/tests/ei-fault-injection.offline.test.ts` | Offline **1/1** |
| T1/F3 | `backend/tests/ei-fault-f3-shopping-weather.sendchat.eval-db.test.ts` | Eval-db **1/1** |
| T2/F5 | `backend/tests/ei-fault-f5-partial-apply.sendchat.eval-db.test.ts` | Eval-db **2/2** |
| T5 | `backend/tests/ei-fault-t5-sequential-live.sendchat.eval-db.test.ts` | Eval-db **1/1** |
| T6 v1 | `backend/tests/helpers/ei-fault-honesty.ts` · `ei-fault-honesty.offline.test.ts` (+ wire F3/T5/weather/F5a) | Honesty offline **13/13**; F3/T5 `truthful_partial`; weather `truthful_failure`; F5a `hard_failure_no_reply` only |

**T6 v1:** scorer דטרמיניסטי, **test-only**, cue-based (חמש מחלקות שיחה + תוצאת ביצוע נפרדת). אין LLM judge.

**F5b (COMMITTED local 2026-12-04; not pushed):** `cross-domain-compensate.ts` + chat wire — soft-delete eligible same-ACTION creates when later `reminders`/`directory` throws; retry → **1** shopping + **1** reminder (no duplicate). Offline **6/6** · eval-db **4/4**. Full cross-domain txn / general idempotency **not** claimed.

**O4:** F5b compensate path **fixed locally**; general txn/idempotency **not** claimed.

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
| NI-B4 | ~~סוויטת NI מאוחדת חסרה~~ → **Audit + P0 COMPLETED**; Proposed Matrix משוחזרת; Live #4/#6/UPI chain = אינטגרציה משמעותית (לא UPI מלא) | בינוני→COMPLETED P0 | פערים פתוחים: #1 PARTIAL; #6 Flaky residual |

#### המלצות (סטטוס)

- **NI-P0:** **סגור** (2026-11-28) — Soften VOICE + Live scored gate; בלי מנוע חדש.
- **G4-P0a / G5-P0a:** **סגורים**.
- **NI-B4 Audit + NI-B4-P0:** **סגורים** (2026-11-28).
- **Tips / EI-Pilot:** מועמדים נפרדים — לא מאושרים.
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
7. **שלב TQ — Testing & Quality Hardening** (אחרי מימושים; תחילה Audit תשתיות־בדיקה, אז סשן מקיף מאושר) → **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** (חובה; **NOT COMPLETE**) → **Pilot Readiness** רק אחרי סגירת השער במפורש.

Acceptance לכל שלב: ראיות offline + Live `sendChatMessage`; הבחנת סוג ראיה; §2.1 לא נשבר; אין schema בלי פער מוכח.

#### 6) המלצה לגבי G4

**G4 נשאר מועמד נכון** לממד Soft Try personalization + channel split (NI-B1/B2), **אבל יש להתאים אותו** תחת Unified Personal Intelligence:

- **חובה:** Act-first / shopping non-regression (§2.1) לפני או בתוך אותו unit — לא Soft Try שמחליף ביצוע.
- **להשהות** המשך יישום עד אישור מוצר אחרי Audit זה.
- **WIP שהתחיל** (engine quiet-lists Soft Try, PERSONAL CONTEXT G4, shopping persist test) — לשמור לסקירה; לא commit ביחידה זו; לא להרחיב בלי אישור.
- **G5** נשאר נפרד (תחרות משבצת reminder).
- **NI-P0** נשאר מועמד נפרד לטבעיות — לא מחליף G4.

**החלטה שדורשת אישור מוצר עכשיו:** (א) authorize **Unified System-Wide Audit** (READ-ONLY; not started) — Soft Try/Tip Share unit + silence Live closed this closure; (ב) other approved units — **not** WA-Templates-P0 until cloud + WhatsApp business/template account; **not** broad gap implementation before System-Wide Audit review; **not** Soft Try stale-show / F1 sourceKey / Prospect first-value unless newly approved. **NO-GO:** Planner; Tips-P0b; H1b-with-fallback; TQ בלי אישור; marking System-Wide Audit complete without report+review. **Locked:** Task–Reminder Synchronization Policy (offset + notice + Keep-Clock `0775a8a`). **WA-Templates-P0:** mandatory before pilot; **deferred** on infra/account.

### רצף מוצע הבא (לא מאושר — ממתינים לאישור מפורש)

1. **A+B closure** — done `b63991e` (on origin).
2. **Task→Reminder Keep-Clock Exception** — done `0775a8a` (on origin).
3. **H1b Tip-Contract + genuine-silence Live** — Tip-Contract `6aadcb6` on origin; silence Live **closed this closure**.
4. **Soft Try / Tip Share Live unit** — **closed with limitations** (S1 PASS; S2 PASS — owner-only ≠ `list_share` using + Soft Try delivered; S3 `pass_model_avoided`; Backend `soft_try_suppressed` Live + Live co-share/assign re-seed still open; theme not fully closed).
5. **Unified System-Wide Audit & Verification** — **mandatory**; **accepted as baseline**; controlled gap closure one unit at a time. Feeds — does **not** close — the Comprehensive Validation gate.
5a. **Controlled gap closure (on origin, not deployed)** — CP1–CP3 / Hapoel / F5b / P0c / P2 / SEM+P-Out.
5b. **M7 Live backend behavioral L1–L3** — **PASS** (2026-12-08); docs closed; do **not** reopen without new evidence.
5c. **File/Photo Intent P0+P1** — **COMPLETED locally** (P1 `0711ae787dfb699ea982f09ae89a77217d28e9e0` · P0 `358f72a1a7e5cb50a9faddf13b9bf07c78388f08`); **not pushed / not deployed**; prompt sync **not** run. **Active next:** **Pending explicit approval.**
6. **Cloud migration and WhatsApp account upgrade** (infra prerequisites for Templates) — may proceed when approved; Templates still deferred until ready.
7. **WA-Templates-P0** — still **mandatory before pilot**; **deferred** until step 6 (cloud + template-capable WhatsApp business account) is ready.
8. **WhatsApp E2E**.
9. **TQ** (contributes evidence) → **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** (**mandatory**; **NOT COMPLETE**; suite PASS ≠ gate closed) → **Pilot Readiness / Pilot approval** only after explicit gate review.

**Not default next ahead of this sequence:** PostSave→SoftTry · starting Comprehensive Validation suite expansion before inventory/matrix steps · committing deferred Soft Try stale-show / F1 / Prospect without new approval. **NO-GO:** Planner; Tips-P0b; H1b-with-fallback; Kernel/Packs בלי ראיה; starting Templates before cloud + account upgrade; claiming standing-move / ordinary list-update atomicity covered by A+B; marking Pilot Ready without Comprehensive Validation gate approval; treating UWM or any single suite PASS as EI/UPI complete.

התוכנית מצטברת תחת **Unified Personal Intelligence (§1.1)** + **Unified Personalized Interaction Intelligence (§1.2)** + **Bounded Intelligence Architecture (§1.3)** — Natural Intelligence / Memory / Soft Try / Tips / Slot / EI / Prompt efficiency הם פנים של אותה מטרה, לא תוכניות מתחרות. **TQ** תורם ראיות; **Comprehensive Validation & Pilot Readiness Gate** הוא שער השחרור לפני פיילוט — לא מנוע מקביל ולא תחליף ל־§6.3 השוטף.

**אין להתייחס ל-P1.7 או ל-G6 כתחליף לשלבים הבאים.**

### החלטות קודמות שחייבות להישמר

- **Task–Reminder Synchronization Policy:** default Task→Reminder auto-move on task reschedule **preserving original time offset** + explicit user notice that the reminder moved; Reminder→Task forbidden; keep-clock exception committed `0775a8a` (one-off `keep_reminder_time`). Standing-move / ordinary list-update atomicity **not** claimed by A+B.
- **WA-Templates-P0:** still **mandatory before pilot**, but **deferred** until Lucy is on **cloud infrastructure** and WhatsApp is on a **template-capable business account** (not current free-account). Not the immediate next implementation task; not a blocker for current development.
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
- **Unified Personalized Interaction Intelligence (§1.2):** Relevance/Timing/Personalization/Level/Interaction/Learning — רוחבי תחת §1.1; Tips יישום אחד; אין מנוע מקביל.
- **Bounded Intelligence Architecture (§1.3):** גידול אינטליגנציה בלי prompt בלתי־מוגבל; ליבה יציבה; מודולריות לפי רלוונטיות; מקור סמכות אחד; תקציבים ומדדים; cache ≠ פשטות; אופטימיזציה לא על חשבון Act/privacy/authz.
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
- … + Alignment + Orchestration + Engine-Authored + **WA Identity/24h/Invite Audit** סגורים; **רצף:** Orch `04c62b1` → WA-Invite-P0 → (product continues) → **cloud + WA business/template account** → **WA-Templates-P0 (חובה לפני פיילוט, מושהה עד תלויות)** → PostSave→SoftTry כרלוונטי; Planner / Tips-P0b / H1b-with-fallback = **NO-GO**; TQ לא מתחיל.
- **WhatsApp 24h window** = messaging lifecycle (לא זהות). Outside window → **Template required** for known **and** unknown/acquisition before pilot (WA-Templates-P0). **Deferred** until cloud Lucy + template-capable WhatsApp account — **not** immediate next / **not** current-dev blocker. Invite-P0: known+closed → preservation marker (≠ queue); unknown → acquisition UX until Templates.
- **Unified System-Wide Audit & Verification** — אבן־דרך **חובה**; **accepted as baseline**; gap closure מבוקר; **מזין** את שער האימות המקיף — **אינו** סוגר Pilot Ready.
- **Unified Intelligence — Comprehensive Validation & Pilot Readiness Gate** — שער שחרור **חובה** לפני כל אישור Pilot; סטטוס **NOT COMPLETE**; suite PASS ≠ סגירה; EI מסלול עצמאי; Level 1+2; CP1–CP3 חובה ב־Live רלוונטי; **אין** להרחיב סוויטות לפני inventory/matrix.
- **Testing & Quality Hardening (שלב TQ)** מתוכנן אחרי מסלולי מימוש לפיילוט (ואחרי סגירת פערים שאושרו מה־Audit המערכתי) — תורם ראיות לשער האימות המקיף; עדיין לא Audit תשתיות ולא סשן מקיף; Test Studio לא בבנייה כעת.

---

## 8. כלל על

Lucy צריכה לעבור ממצב שבו היא בעיקר מבצעת בקשות מפורשות, למצב שבו היא מבינה בהדרגה את המשתמש ואת עולמו — כולל מידע מחובר מהעולם החיצוני — מדברת באופן טבעי ואישי, מזהה דפוסים וצרכים אמיתיים, יודעת מתי לפעול ומתי לשתוק, וזוכרת מספיק כדי להיות עוזרת טובה יותר בפעם הבאה — תוך **התאמת אינטראקציה אישית מתמשכת** (§1.2) ו־**אינטליגנציה חסומה־תקציבית** (§1.3) בכל היכולות, לא רק בטיפים.

הצלחה אינה נמדדת בכמות ההודעות, השאלות, הטיפים או גודל ה־prompt ש-Lucy נושאת, אלא בערך המתמשך שהיא יוצרת למשתמש.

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
