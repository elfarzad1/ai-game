# نقشه راه اصلاح بنیادین کنترل فرمان، حالت فقط‌خواندنی و همگام‌سازی واقعیت جهان
## AI Escape Room — Command Control, Prohibition Gate & Reality Sync Roadmap

**مبنای تهیه:** نتایج تست واقعی ۵مرحله‌ای کاربر (با Gemini 3.5 و DeepSeek 4.1) + ممیزی خط‌به‌خط کد فعلی پروژه  
**هدف:** تبدیل موتور بازی از یک شبیه‌ساز رواییِ مستعد اجرای ناخواسته به یک موتور فرمان‌پذیر، اتمیک، قابل‌ردیابی و سازگار با محدودیت‌های صریح بازیکن.  
**وضعیت:** آماده اجرا (فازبندی‌شده از فاز ۰ تا فاز ۶)

---

## ۱. خلاصه اجرایی و نقشه ریشه‌های واقعی (مستند به کد فعلی)

مقایسه ۵ نوبت تست واقعی با کد فعلی نشان می‌دهد مشکل از ضعف یک مدل زبانی نیست؛ بلکه از تداخل چند نقص ساختاری در مسیر تبدیل دستور بازیکن به تغییر وضعیت جهان ناشی می‌شود:

| نوبت تست | رفتار مشاهده‌شده در بازی | ریشه دقیق اثبات‌شده در کد فعلی |
|---|---|---|
| نوبت ۱ | گزارش داخلی تیم + فعال‌شدن واکنش مستقل NPCها و تغییر موقعیت ویکتور | نبود مسیر `READ_ONLY` در `src/engine/actionResolver.ts`؛ تمام دستورات ساعت، `tickWorldScheduler` و چرخه NPCها را جلو می‌برند (خطوط ۱۷۷۷–۱۷۹۰ و ۳۹۶۳). |
| نوبت ۲ | با وجود `READ ONLY` و «هیچ شخصی را احضار نکن»، ویکتور و سم احضار شدند و ده‌ها بخش `UNPARSED` چاپ شد | `isSummonRequest` در `src/engine/commandDecomposer.ts` (خط ۲۶۱) بدون هیچ بررسی نفی، کلمه `احضار` را داخل جمله منفی می‌گیرد و `src/engine/actionResolver.ts` (خط ۲۴۰۷–۲۴۴۲) احضار را اجرا می‌کند. همچنین خط ۱۲۹۹ قطعات تفسیرنشده را به `general` تبدیل می‌کند. |
| نوبت ۳ | درخواست گزارش کامل `eventLog` نوبت جاری، `UNPARSED` شد ولی رویداد جدید و جابه‌جایی ویکتور و فعال‌سازی Pacing Director تولید شد | هیچ هندلری برای Query روی `session.eventLog` وجود ندارد؛ درنتیجه فرمان وارد مسیر عادی تغییر جهان می‌شود و `eventLog` فاقد ساختار کامل `before/after delta` و `trigger` است. |
| نوبت ۴ | درخواست بررسی مسیر جانبی از بیرون بدون ورود/احضار/تخصیص نیرو منجر به احضار، تخصیص هزینه بازرسی (-4) و `UNPARSED` شد | نبود تفکیک `OBSERVE_EXTERNAL` از `INVESTIGATE/scene_search`، نبود فیلتر نفی روی `summon_actor`، و نبود گیت مسدودکننده روی `allocation`/محدودیت‌ها. |
| نوبت ۵ | با وجود «فقط گفت‌وگو با مایا، هیچ جست‌وجو یا بازرسی انجام نده، هیچ شخصی را احضار نکن»، موتور احضار انجام داد، جست‌وجوی میدانی راهرو را آغاز کرد (-5 بودجه، -1 ظرفیت، 1 نیرو، +40 دقیقه زمان)، و عبارت «حتی اگر مست شود» را تولید کرد | **۱)** نفی `بازرسی انجام نده` نادیده گرفته شده (`commandDecomposer.ts:564` → `actionResolver.ts:1951-1990`). **۲)** نفی `احضار نکن` نادیده گرفته شده (`commandDecomposer.ts:261`). **۳)** در `src/engine/actionPlanner.ts` (خط ۵۸)، regex `/مست\|.../` **بدون مرز کلمه** زیررشته `مست` را داخل **`مستقیم`** پیدا کرده و کانال را `social_intoxication` گذاشته که منجر به `causalGate.ts:298` شده است. **۴)** `causalGate.ts:281` فقط `session.knowledge` را می‌خواند و `session.registries.npcTestimonies` را نادیده می‌گیرد، در حالی که `aiOpponent.ts:588` جمله تزئینی «کاغذ تاشده» را بدون ثبت `Evidence/Knowledge` تولید کرده است. |
| مقایسه دو مدل | خروجی Gemini 3.5 و DeepSeek 4.1 عملاً یکسان بود و برچسب `gemini_parser` و `rule_engine` بی‌ثبات نمایش داده شد | **۱)** خط ۳۹۳۴ در `src/engine/actionResolver.ts` هر `parsed.source === 'ai_parser'` را به‌صورت ثابت `'gemini_parser'` برچسب می‌زند (حتی برای DeepSeek!). **۲)** خطوط ۱۲۵۰–۱۲۹۲ خروجی `actionPlan` مدل AI را با `decomposedSubTasks` معیوب داخلی **Union** می‌کنند و خطاهای regex داخلی روی خروجی هر دو مدل سوار می‌شوند. |

### مواردی از ممیزی قدیمی که **قبلاً اصلاح شده‌اند** (نباید اشتباه دوباره هدف‌گیری شوند)
1. **`buildActorCognitiveContext` دیگر `session` را تغییر نمی‌دهد:** در `src/engine/cognitiveStack.ts` (خط ۱۶۶۷) این تابع اکنون کاملاً Read-only است. تغییر ناخواسته جهان در نوبت‌های فقط‌خواندنی به‌خاطر نبود `Query Path` در `resolveAction` است، نه Context Builder.
2. **`character_reasoning` اکنون قبل از `resolveAction` اجرا می‌شود:** در `src/App.tsx` (خطوط ۵۴۴–۶۴۰) ترتیب اجرا اصلاح شده است؛ اما فقط برای `NEGOTIATE | ACCUSE | SABOTAGE_BETRAY` فعال می‌شود و در نوبت ۵ به‌دلیل دسته‌بندی اشتباه دستور به‌عنوان جست‌وجو/احضار، اصلاً اجرا نشده است.
3. **Rollback کسر منابع وجود دارد:** در `src/engine/actionResolver.ts` (خطوط ۱۷۳۵–۱۷۷۳) در صورت ناکافی بودن یک منبع، کسرهای قبلی برمی‌گردند؛ مشکل اصلی اجرای عملیاتِ غیرمجاز/ناخواسته پیش از گیت محدودیت‌هاست.

---

## ۲. معماری هدف (۸ لایه با مرز مطلق)

```text
[1] Input & Command Parser (AI Plan + Safe Normalizer)
        │  خروجی: CommandEnvelope (mode, actions, prohibitions, constraints, expectedOutput, unparsedFragments)
        ▼
[2] Prohibition, Validation & Authority Gate
        │  بررسی ممنوعیت‌های صریح، مجوز، حضور، پیش‌شرط فیزیکی و UNPARSED
        │  اگر متناقض/نامفهوم بود → رد/شفاف‌سازی بدون هیچ تغییر وضعیت!
        ▼
   ┌────┴──────────────────────────────────────┐
   │ mode === 'READ_ONLY' یا Query کامل        │ mode === 'DIALOGUE' | 'OBSERVE' | 'ACTION' | 'COMPOUND'
   ▼                                           ▼
[3A] Pure Read-Only Query Engine         [3B] Read-Only Context & Knowledge Builder
   │  صفر تغییر در زمان/منابع/NPC/Event        │  فقط داده‌های مجاز + Cognitive Stack (L0-L7)
   │  پاسخ ۶بخشی وضعیت / Event Log / ...      ▼
   │                                     [4] Character Reasoning & Proposal (Pre-Action)
   │                                           │  حفظ جمله واقعی بازیکن + تولید پیشنهاد واکنش NPC
   │                                           ▼
   │                                     [5] Atomic Action Executor
   │                                           │  فقط گام‌های تأییدشده گیت، تراکنش اتمیک منابع/زمان
   │                                           ▼
   │                                     [6] World Simulation & Scheduler
   │                                           │  فقط وقتی timeDelta > 0 و اکشن معتبر اجرا شده باشد
   │                                           ▼
   │                                     [7] Event Log, Memory & Truth Sync
   │                                           │  Event ID، عامل، محرک، before/after delta، انتقال مجاز دانش
   │                                           ▼
   └────────────────────────────────────►[8] Grounded Narrative & Output Formatter
                                               روایت فقط از واقعیت ثبت‌شده (بدون جعل سرنخ یا بازنویسی دستور)
```

---

## ۳. نقشه راه فازبندی‌شده (فاز ۰ تا فاز ۶)

---

### فاز ۰ — شفافیت اجرا، ردیابی تصمیم و تفکیک واقعی مدل‌ها
- **اولویت:** P0 (پیش‌نیاز دیباگ و بنچمارک)
- **هدف:** از بین بردن برچسب‌های گمراه‌کننده (`gemini_parser`) تا در هر نوبت دقیقاً مشخص شود کدام مدل/فالبک، با چه ورودی، چه ممنوعیت‌ها و چه تغییراتی اجرا شده است.
- **فایل‌های هدف:**
  - `src/engine/types.ts`
  - `src/App.tsx`
  - `src/engine/actionResolver.ts` (به‌ویژه خط ۳۹۳۴)
  - `src/components/StoryPanel.tsx` (یا نمایش جزئیات فنی نوبت)
- **ساختار داده پیشنهادی (`TurnDecisionTrace`):**
  ```ts
  export type CommandExecutionMode =
    | 'READ_ONLY'
    | 'OBSERVE_EXTERNAL'
    | 'DIALOGUE'
    | 'ACTION'
    | 'COMPOUND'
    | 'CLARIFICATION_REQUIRED';

  export interface TurnDecisionTrace {
    parserSource: 'ai_plan' | 'rule_engine' | 'rule_engine_fallback';
    modelLabel: string; // e.g., 'gemini:gemini-3.5-flash-lite' | 'custom:deepseek-v4.1-flash:free'
    aiFallbackReason?: string; // e.g., 'timeout' | 'http_401' | 'invalid_json' | 'route_disabled'
    detectedMode: CommandExecutionMode;
    extractedProhibitions: string[];
    acceptedStepIds: string[];
    vetoedSteps: Array<{ stepLabel: string; reason: string; rule: string }>;
    unparsedFragments: string[];
    timeDeltaMinutes: number;
    resourceDeltaCount: number;
    mutatedActorIds: string[];
    preActionReasoningUsed: boolean;
    preActionReasoningActorId?: string;
  }
  ```
- **کارهای اجرایی دقیق:**
  1. افزودن فیلد `aiParserModelLabel?: string` و `aiFallbackReason?: string` به `ActionSubmission` در `src/engine/types.ts`.
  2. در `src/App.tsx` هنگام دریافت پاسخ `action_parsing`، مقدار واقعی `parseRes.providerUsed` (یا دلیل دقیق خطا/fallback) را به `resolveAction` پاس دهید.
  3. در `src/engine/actionResolver.ts` (خط ۳۹۳۴) جایگزینی `'gemini_parser'` با `submission.aiParserModelLabel ?? (parsed.source === 'ai_parser' ? 'ai_parser_unknown' : 'rule_engine')`.
  4. افزودن فیلد اختیاری `decisionTrace?: TurnDecisionTrace` روی `GameEvent` (سازگار با فایل‌های ذخیره قدیمی).
  5. نمایش خلاصه `decisionTrace` در بخش بازشونده «جزئیات چرخه موتور» برای تست‌پذیری دقیق (بدون شلوغ‌کردن متن اصلی روایت).
- **معیارهای پذیرش:**
  - وقتی `deepseek-v4.1-flash:free` اجرا می‌شود، دیگر برچسب `gemini_parser` دیده نمی‌شود و نام واقعی مدل ثبت می‌گردد.
  - اگر AI به هر دلیل fail شود، `parserSource = 'rule_engine_fallback'` همراه با علت مشخص نمایش داده می‌شود.

---

### فاز ۱ — اصلاح بنیادین Negation، مرز کلمات فارسی و پیاده‌سازی مسیر `READ_ONLY`
- **اولویت:** P0 (بحرانی — متوقف‌کننده آسیب اصلی)
- **هدف:** حذف قطعی احضارهای شبحی، جست‌وجوهای ناخواسته، تطبیق زیررشته `مست` داخل `مستقیم`، و پیشروی زمان/جهان روی دستورات پرس‌وجویی و گزارش‌گیری.
- **فایل‌های هدف:**
  - `src/engine/commandDecomposer.ts` (به‌ویژه خطوط ۲۵۱–۲۷۵، ۵۶۳–۵۸۵، ۶۱۲–۶۳۳، ۷۲۸–۷۷۵، ۹۱۵–۹۳۵)
  - `src/engine/actionPlanner.ts` (به‌ویژه خطوط ۵۷–۷۰، ۹۲–۱۰۲، ۲۶۰–۳۳۷)
  - `src/engine/readOnlyQueries.ts` *(فایل جدید)*
  - `src/engine/actionResolver.ts` (نقطه ورود `resolveAction` قبل از خطوط ۱۷۳۵ و ۱۷۷۷)
  - `src/engine/types.ts`
- **قراردادهای دقیق:**
  ```ts
  export type ProhibitionType =
    | 'read_only'
    | 'no_summon'
    | 'no_report_request'
    | 'no_new_task'
    | 'no_npc_activation'
    | 'no_npc_movement'
    | 'no_new_event'
    | 'no_time_advance'
    | 'no_search'
    | 'no_enter'
    | 'no_touch_evidence'
    | 'no_allocate_crew'
    | 'no_resource_spend'
    | 'no_threat_or_pressure'
    | 'no_unverified_assumption';

  export interface ExtractedProhibition {
    type: ProhibitionType;
    rawClause: string;
    matchedPattern: string;
  }
  ```
- **کارهای اجرایی دقیق:**
  1. **تابع مشترک تطبیق توکن مستقل فارسی (`hasStandalonePersianToken`):**
     - قبل و بعد از کلیدواژه نباید حرف فارسی/لاتین یا عدد بچسبد (`(^|[\s،,.;:!?()«»"'ـ\-])(token)(?=$|[\s،,.;:!?()«»"'ـ\-])`).
     - بازبینی فوری `inferLeverageChannelFromText` در `src/engine/actionPlanner.ts` (خط ۵۸):
       - `مست` فقط به‌صورت توکن مستقل (`مست`, `مستش`, `مست‌کردن`, `سیاه‌مست`) مطابقت داده شود — **هرگز** داخل `مستقیم`، `مستقر`، `مستقل`، `مستند` یا `مستثنی` فعال نشود!
       - همین استاندارد برای کلمات کوتاه دیگر مثل `بار`، `راز`، `کشت`، `برد`، `زد`، `رفت`، `فشار` و `امن` اعمال شود.
  2. **تابع استخراج ممنوعیت‌ها (`extractProhibitions(rawCommand): { prohibitions, affirmativeClauses }`):**
     - هر بند که الگوی نفی دستوری داشته باشد قبل از `decomposeCompoundCommand` جدا و در `prohibitions` ذخیره می‌شود:
       - `read_only`: `صرفاً خواندنی|فقط خواندنی|read only|فقط یک گزارش وضعیت|تغییر نکند`
       - `no_summon`: `(هیچ|نکن|نشو|نباید).*(احضار|فراخوان)` یا `احضار نکن|فراخوان نکن`
       - `no_search`: `(هیچ|نکن|نده).*(جستجو|جست‌وجو|بازرسی|بررسی دیگری|تفتیش)`
       - `no_enter`: `وارد .* نشو|داخل .* نرو|ورود ممنوع`
       - `no_touch_evidence`: `دست نزن|دستکاری نکن|جابه‌جا نکن`
       - `no_allocate_crew`: `هیچ نیرویی تخصیص نده|نیرو اعزام نکن|منبع مصرف نکن`
       - `no_new_task`: `task جدیدی ایجاد نکن|تسک جدیدی نساز|مأموریت جدید ایجاد نکن`
       - `no_npc_movement`: `شخصیت مستقلی را .* جابه‌جا نکن|فعال یا جابه‌جا نکن`
       - `no_new_event`: `event جدیدی ایجاد نکن|رویداد جدیدی نساز`
       - `no_time_advance`: `زمان بازی .* نباید تغییر کند|زمان جلو نرود`
       - `no_threat_or_pressure`: `تهدید .* نکن|تحت فشار قرار نده`
       - `no_unverified_assumption`: `فرض.*مطرح نکن|حدس نزن|صریحاً بنویس نامشخص`
     - بندهای ممنوعیت **هیچ‌گاه** وارد `isSummonRequest`، `clauseAlsoHasSearch`، `keyholders`، `inferLeverageChannelFromText` یا `unparsedFragments` نمی‌شوند.
  3. **ایجاد ماژول خالص `src/engine/readOnlyQueries.ts`:**
     - `detectReadOnlyQueryKind(raw, prohibitions)`: تشخیص یکی از:
       - `'WORLD_STATE_REPORT'` (گزارش ۶بخشی نوبت ۱ و ۲)
       - `'EVENT_LOG_REPORT'` (گزارش کامل رویدادهای نوبت جاری — نوبت ۳)
       - `'EXTERNAL_OBSERVATION'` (بررسی فیزیکی بیرونی یک مکان مجاور بدون ورود/تماس — نوبت ۴)
       - `null`
     - `executeWorldStateReport(session)`: خروجی ۶بخشی ساختاریافته با درج صریح `«نامشخص»` در صورت فقدان داده (۱. موقعیت و زمان فعلی ۲. شخصیت‌های حاضر و موقعیت آن‌ها ۳. دانسته‌های فعلی بازیکن ۴. هدف اصلی و محدودیت زمانی ۵. منابع و اختیارات ۶. تسک‌های فعال/تکمیل‌شده/معوق).
     - `executeEventLogReport(session, targetTurn?)`: خروجی دقیق تمام رویدادهای `targetTurn` (پیش‌فرض: آخرین نوبت دارای رویداد) شامل `eventId`، `initiator`، `trigger`، `involvedActors`، `stateDelta`، `gameTimeMinutes` و منبع اجرا (`rule_engine` / `autonomous_npc` / `opponent`).
     - `executeExternalObservation(session, actorId, targetLocationId)`: بررسی اینکه آیا مکان هدف قابل مشاهده از بیرون هست یا خیر (اتاق فعلی یا متصل/هم‌جوار و دارای وضعیت قابل‌رؤیت). خروجی فقط `directObservations` قابل‌رؤیت از بیرون + `inferences` (جداشده و مشخص) را بدون ورود، لمس شواهد، احضار یا تخصیص نیرو برمی‌گرداند. اگر دید مستقیم ممکن نباشد، دلیل واقعی آن را اعلام می‌کند.
  4. **مسیر میان‌بر `READ_ONLY` در ابتدای `resolveAction`:**
     - وقتی فرمان از نوع `READ_ONLY` باشد، هیچ‌کدام از موارد زیر **اجرا نمی‌شوند**: کسر منبع، افزایش `gameTimeMinutes`، `tickWorldScheduler`، `tickMultiTurnCommands`، `OPPONENT_ACTION`، چرخه NPCهای مستقل و `Pacing Director`.
     - حتی `session.turn` در `READ_ONLY` جلو نمی‌رود (فقط به‌عنوان پیام پاسخ خواندنی در UI ثبت می‌شود یا شمارش جداگانه Query دارد).
- **موارد مرزی (Edge Cases):**
  - جمله ترکیبی *«بررسی کن اما هیچ شخصی را احضار نکن»*: کل فرمان `READ_ONLY` نیست، اما `no_summon` استخراج و به فاز ۲ تحویل داده می‌شود.
  - جمله منفی در یک بند + مثبت در بند دیگر (*«سارا را احضار نکن، ولی ویکتور را صدا بزن»*): ممنوعیت باید به‌صورت `targetActorId`-aware در فاز ۲ پشتیبانی شود (`no_summon: سارا`).
- **معیارهای پذیرش:**
  - `deepEqual(beforeSessionState, afterSessionState)` برای نوبت‌های ۱، ۲ و ۳ در بخش‌های `gameTimeMinutes`، `resources`، `actors`، `locations`، `tasks` و `knowledge` کاملاً **برقرار** باشد.
  - در تست نوبت ۵، جست‌وجوی متن خروجی برای `مست`، `مشروب`، `social_intoxication` و `احضار ارسال شد` نتیجه **صفر** بدهد.
  - نوبت ۴ هیچ هزینه بودجه، هیچ جابه‌جایی `actor.locationId` و هیچ احضاری ثبت نکند.

---

### فاز ۲ — گیت محدودیت، مجوز و توقف واقعی روی `UNPARSED` (`Constraint & Authority Gate`)
- **اولویت:** P0 (بحرانی)
- **هدف:** تبدیل `prohibitions` و `UNPARSED` به **وتوی اجرایی واقعی** پیش از هرگونه تغییر وضعیت، حتی اگر مدل AI پیشنهاد خلاف محدودیت بدهد.
- **فایل‌های هدف:**
  - `src/engine/constraintGate.ts` *(فایل جدید)*
  - `src/engine/actionResolver.ts` (حذف اثر مخرب `allowUnparsedSub` در خطوط ۱۲۹۴–۱۳۱۵ و اعمال گیت قبل از خط ۱۷۳۵)
- **قواعد وتو (`enforceCommandConstraints`):**
  | ممنوعیت فعال | گام‌های ممنوع‌شده | نتیجه |
  |---|---|---|
  | `read_only` | هر گام با `mutatesState === true` | `VETOED_BY_CONSTRAINT` |
  | `no_summon` | `summon_actor`, `SUMMON_ACTOR` (به‌جز اگر هدفِ متفاوت صریحاً مجاز شده باشد) | `VETOED_BY_CONSTRAINT` |
  | `no_search` | `scene_search`, `camera_map`, `forensic_lab`, `INVESTIGATE` دارای اثر جست‌وجو | `VETOED_BY_CONSTRAINT` |
  | `no_enter` | `MOVE` به داخل مکان هدف، ورود ضمنی داخل `scene_search` (`actionResolver.ts:1918-1929`) | `VETOED_BY_CONSTRAINT` |
  | `no_touch_evidence` | جمع‌آوری/آزمایش/دستکاری `evidence` | `VETOED_BY_CONSTRAINT` |
  | `no_allocate_crew` | `allocate_crew` و کسر نیروی انسانی | `VETOED_BY_CONSTRAINT` |
  | `no_resource_spend` | هر گامی با `resourceCost > 0` | `VETOED_BY_CONSTRAINT` |
  | `no_threat_or_pressure` | `ACCUSE`, `psych_pressure`, `intimidation_threat`, لحن `accusing/pressuring` | تغییر به `neutral/friendly` یا `VETOED_BY_CONSTRAINT` |
  | `no_time_advance` | هر تغییر در `gameTimeMinutes` | `VETOED_BY_CONSTRAINT` |
- **سیاست سخت‌گیرانه `UNPARSED`:**
  1. بندهای `constraint`، `context` و `expected_outcome` **هرگز** نباید به عنوان `UNPARSED` یا `general` ثبت شوند.
  2. اگر **تمام** بخش‌های اجرایی یک دستور `UNPARSED` باشند: کل فرمان با وضعیت `CLARIFICATION_REQUIRED` متوقف می‌شود (صفر تغییر زمان، منبع، ظرفیت یا Event اجرایی).
  3. اگر برخی گام‌ها معتبر (`READY`) و برخی قطعات اجرایی واقعاً `UNPARSED` باشند: فقط گام‌های معتبرِ غیرمتعارض اجرا می‌شوند و وضعیت خروجی `NEEDS_CLARIFICATION` (نه `تکمیل‌شده`!) است.
  4. متن تکراریِ `بخش ... هنوز به عملیات واقعی موتور نگاشت نشده` تنها برای بندهای واقعاً مبهم و حداکثر **یک‌بار** با پیشنهاد بازنویسی روشن نمایش داده می‌شود.
- **معیارهای پذیرش:**
  - تست واحد: حتی با تزریق اجباری یک `actionPlanOverride` حاوی `summon_actor` روی دستور *«هیچ شخصی را احضار نکن»*، گیت آن را ۱۰۰٪ مسدود می‌کند و `vetoedSteps` دلیل وتو را ثبت می‌کند.
  - هیچ فرمان کاملاً `UNPARSED` نمی‌تواند حتی ۱ واحد بودجه یا ۱ دقیقه زمان مصرف کند.

---

### فاز ۳ — قرارداد واحد `CommandEnvelope` و رفع آلوده‌سازی خروجی AI توسط Regex
- **اولویت:** P1 (مهم — پیش‌نیاز مقایسه واقعی Gemini و DeepSeek)
- **هدف:** وقتی مدل زبانی معتبر پاسخ می‌دهد، پارسر داخلی دیگر گام‌های جعلی به آن تزریق نکند.
- **فایل‌های هدف:**
  - `src/engine/types.ts`
  - `src/engine/commandDecomposer.ts`
  - `src/engine/actionPlanner.ts`
  - `src/engine/actionResolver.ts` (جایگزینی Union کورکورانه در خطوط ۱۲۵۰–۱۳۱۵)
  - `src/server/aiCore.ts` (به‌روزرسانی پرامپت `action_parsing` برای برگرداندن `CommandEnvelope`)
- **ساختار `CommandEnvelope`:**
  ```ts
  export interface CommandEnvelope {
    mode: CommandExecutionMode;
    primaryObjective: string;
    actions: PlannedActionStep[];       // فقط افعال مثبت و درخواستی بازیکن
    prohibitions: ExtractedProhibition[]; // ممنوعیت‌های صریح
    softConstraints: string[];          // قیود رفتاری مثل «با لحن آرام»، «تفکیک مشاهده از حدس»
    expectedOutputShape?: string[];     // مثل ['direct_observations', 'inferences', 'unknowns']
    contexts: string[];                 // توضیحات پس‌زمینه (بدون اثر اجرایی)
    unparsedFragments: string[];        // فقط قطعات اجرایی واقعاً نامفهوم
    source: 'ai_plan' | 'rule_engine';
    confidence: number;                 // 0..100
  }
  ```
- **قانون جدید ادغام (جایگزین Union فعلی):**
  1. `prohibitions` از **هر دو** منبع (استخراج‌کننده قطعی فارسی + خروجی مدل AI) به‌صورت **اجتماع محافظه‌کارانه** ترکیب می‌شوند (یعنی اگر فقط یکی از آن‌ها ممنوعیتی مثل `no_summon` را تشخیص دهد، اعمال می‌شود!).
  2. `actions` اما **به‌صورت Union ترکیب نمی‌شوند**:
     - اگر مدل AI یک `CommandEnvelope` معتبر و منطبق با Schema برگرداند → **فقط** `aiEnvelope.actions` (پس از عبور از `enforceCommandConstraints`) مبنای اجرا قرار می‌گیرند.
     - فقط وقتی مدل AI خاموش، نامعتبر یا در حالت fallback باشد → `localEnvelope.actions` اجرا می‌شوند.
  3. **حفظ `rawCommand` واقعی بازیکن** در پیام‌هایی که به `character_reasoning` و گفت‌وگوی NPC می‌روند.
- **به‌روزرسانی پرامپت `action_parsing` در `src/server/aiCore.ts`:**
  - تعریف دقیق تفاوت `READ_ONLY`، `OBSERVE_EXTERNAL`، `DIALOGUE`، `ACTION` و `COMPOUND`.
  - دستور صریح: *«جملات نفی‌شده را هرگز در آرایه actions قرار نده؛ آن‌ها را در prohibitions بنویس. قیدهای نحوه پاسخ را در softConstraints بگذار.»*
- **معیارهای پذیرش:**
  - وقتی AI فعال است، هیچ `subTask` اضافه‌ای از regexهای قدیمی روی خروجی مدل تزریق نمی‌شود.
  - در تست‌های مقایسه‌ای، تغییر از Gemini 3.5 به DeepSeek 4.1 تفاوت واقعی مدل‌ها را بدون نویز مشترک داخلی نشان می‌دهد.

---

### فاز ۴ — همگام‌سازی منبع حقیقت (State ↔ NPC ↔ Event Log ↔ روایت)
- **اولویت:** P1 (مهم — حذف توهم روایی و تناقض مایا لین)
- **هدف:** هیچ خط روایی (مثل «کاغذ تاشده در جیب») نباید بدون ردپای قابل‌کشف در وضعیت جهان یا حافظه شخصیت چاپ شود، و `eventLog` باید کاملاً قابل حسابرسی (`auditable`) باشد.
- **فایل‌های هدف:**
  - `src/engine/causalGate.ts` (خط ۲۸۱–۳۱۲)
  - `src/engine/aiOpponent.ts` (خط ۵۶۰–۶۳۰ و بخش پویایی روابط)
  - `src/engine/actionResolver.ts` (ساختار ثبت `GameEvent`)
  - `src/engine/types.ts` (`EventStateDelta` و `EventInitiator`)
- **کارهای اجرایی دقیق:**
  1. **اصلاح `causalGate.ts` (خط ۲۸۱):**
     - محاسبه دانش پنهانِ NPC باید **هم** `session.knowledge` و **هم** `session.registries.npcTestimonies` افشانشده مربوط به همان `actorId` را شامل شود.
     - اگر NPC دارای شهادت افشانشده است، **هرگز** پیام *«اطلاع پنهان ثبت‌شده‌ای ندارد»* تولید نشود؛ بلکه مقدار `utilityScore` و توضیح بر اساس ریسک افشا، اعتماد فعلی و میزان خطر محیط محاسبه گردد.
  2. **حذف روایت‌های بدون State در `aiOpponent.ts`:**
     - خط ۵۸۸ (*«کاغذ تاشده‌ای را در جیبش پنهان کرد...»*) فقط زمانی مجاز است که **هم‌زمان** یک آیتم/سرنخ قابل‌ردیابی (یا پرچم `hasHiddenNote: true` روی testimony/memory همان NPC و `locationId` فعلی) وجود داشته باشد؛ در غیر این صورت فقط وضعیت رفتاری عمومی NPC بیان شود.
     - گفت‌وگوهای مستقل دو NPC (مثل ویکتور و سم) باید حداقل یک محرک معتبر (`sharedLocation` + `activeTension/sharedGoal/permittedRumor`) داشته باشند و خلاصه اثر آن (`memory` کوتاه + تغییر جزئی `relationship`) در State ثبت شود تا تصمیم بعدی آن‌ها واقعاً تحت تأثیر قرار گیرد.
     - محدودکردن نرخ تولید رویدادهای اجتماعی پس‌زمینه (فقط وقتی اتفاق معناداری رخ داده یا cooldown گذشته باشد).
  3. **تکمیل ساختار `GameEvent` برای Audit نوبت ۳:**
     ```ts
     export type EventInitiator =
       | 'player'
       | 'rule_engine'
       | 'autonomous_npc'
       | 'opponent'
       | 'pacing_director'
       | 'scheduler';

     export interface EventStateDelta {
       field: string; // e.g., 'actor.locationId', 'resource.budget', 'gameTimeMinutes', 'relationship.trust'
       entityId?: string;
       before: string | number | boolean | null;
       after: string | number | boolean | null;
     }
     ```
     - ثبت `initiator`، `triggerCommandId`، `involvedActorIds` و `stateDeltas` برای تمام رویدادهای واقعی بازی تا `executeEventLogReport` در فاز ۱ داده ۱۰۰٪ واقعی برگرداند.
- **معیارهای پذیرش:**
  - تناقض مایا لین کاملاً برطرف شود: هر نشانه‌ای که در روایت مستقل ظاهر می‌شود در State ثبت شده و قابل استعلام/کشف است.
  - گزارش نوبت ۳ می‌تواند تمام رویدادهای یک نوبت را با `before/after` دقیق و برچسب `rule_engine` در برابر `autonomous_npc` برگرداند.

---

### فاز ۵ — فعال‌سازی درست `character_reasoning` در گفت‌وگوها و پاسخ تفکیک‌شده NPC
- **اولویت:** P1 (مهم — تحقق معماری Character Cognitive Stack در تجربه بازیکن)
- **هدف:** وقتی بازیکن با مایا لین یا هر شخصیت دیگری گفت‌وگو می‌کند، همان شخصیت واقعاً بر اساس لایه‌های شناختی L0–L8 خودش، به **سؤال واقعی بازیکن** و با رعایت قیود رفتاری پاسخ دهد.
- **فایل‌های هدف:**
  - `src/App.tsx` (خطوط ۵۴۴–۶۴۰)
  - `src/engine/cognitiveStack.ts`
  - `src/engine/actionResolver.ts` (مسیر `interrogate` خطوط ۲۴۴۴–۲۵۹۰)
  - `src/server/aiCore.ts` (پرامپت `character_reasoning`)
- **کارهای اجرایی دقیق:**
  1. **گسترش فعال‌سازی `character_reasoning` در `src/App.tsx`:**
     - علاوه‌بر `NEGOTIATE | ACCUSE | SABOTAGE_BETRAY`، هر فرمانی با `mode === 'DIALOGUE'` یا زیرتسک `interrogate` که یک `targetActor` مشخص دارد، وارد استدلال پیش‌ازاقدام (`L0-L7`) شود.
  2. **ممنوعیت بازنویسی تحریف‌آمیز جمله بازیکن:**
     - دیگر عبارت «پیشنهاد» نباید از انتهای دستور (مثل *«مشخص کن کدام بخش مشاهده مستقیم اوست»*) بریده شود و به‌عنوان پیشنهاد متفرقه به NPC نسبت داده شود.
     - پیام مستقیم بازیکن (یا `dialogueUtterance`) جدا از `softConstraints` (`تفکیک مشاهده، حدس و نادانسته`) به مدل و موتور ارسال شود.
  3. **ساختار خروجی تفکیک‌شده برای پاسخ NPC:**
     ```ts
     export interface StructuredNpcResponse {
       spokenReply: string;           // دیالوگ طبیعی و هم‌خوان با لحن و شخصیت NPC
       directObservations: string[];  // فقط مواردی که خود NPC واقعاً دیده/شنیده و مجاز به بیان است
       inferences: string[];          // برداشت یا حدس شخصی NPC
       unknowns: string[];            // مواردی که NPC نمی‌داند
       withheldDueToTrust: boolean;   // بدون افشای اصل راز!
       withheldReason?: string;       // علت رفتاری (مثلاً ترس از لو رفتن یا نداشتن امنیت)
       scoreFactors: Array<{ label: string; delta: number }>; // شفافیت اعداد اجتماعی (مثل اعتماد/ترس/لحن)
     }
     ```
  4. **شفاف‌سازی اعداد اجتماعی (۲۲٪، ۵۰٪، Utility):**
     - هرجا در UI عدد اعتماد یا شانس پذیرش نمایش داده می‌شود، حداکثر ۳ عامل واقعی محاسبه‌شده کنار آن بیاید (مثلاً: *«اعتماد پایه ۵۰٪ · لحن آرام +۱۰ · ترس از پیامد امنیتی -۲۸ · نبود تضمین حفاظت -۱۰»*).
- **معیارهای پذیرش:**
  - در دستور نوبت ۵ (گفت‌وگوی آرام با مایا)، هیچ تهدیدی اعمال نمی‌شود، پاسخ واقعی مایا تولید می‌شود و مشاهده مستقیم، حدس و نادانسته به‌وضوح از هم تفکیک می‌گردند.
  - اگر مایا رازی دارد ولی اعتمادش کم است، به‌طور باورپذیر و بدون افشای راز دلیل احتیاط خود را نشان می‌دهد.

---

### فاز ۶ — مجموعه تست رگرسیون ۵مرحله‌ای و بنچمارک منصفانه Gemini vs DeepSeek
- **اولویت:** P2 (تثبیت کیفیت و جلوگیری از بازگشت باگ‌ها)
- **هدف:** قفل‌کردن تمام اصلاحات فازهای ۰ تا ۵ با تست‌های خودکار قابل‌تکرار و ساخت پروتکل واقعی برای مقایسه مدل‌ها.
- **فایل‌های هدف:**
  - `src/engine/playtestRegression.test.ts` *(فایل جدید)*
  - اسکریپت/چک‌لیست مقایسه دو مدل روی یک Snapshot ثابت از سناریو
- **تست‌های خودکار اجباری (مستقیماً برگرفته از ۵ دستور کاربر):**
  1. **تست نوبت ۱ (گزارش داخلی وضعیت):** هیچ `summon` و هیچ `scene_search` ثبت نشود؛ اگر `READ_ONLY` است `gameTimeMinutes` تغییر نکند.
  2. **تست نوبت ۲ (`READ ONLY` ۶بخشی):** `deepEqual` کامل برای `gameTimeMinutes`، `resources`، `actors`، `tasks` و `eventLog` اجرایی؛ پاسخ دارای هر ۶ بخش با «نامشخص» در جاهای فاقد داده؛ صفر احضار و صفر `UNPARSED` از بندهای نفی.
  3. **تست نوبت ۳ (گزارش `eventLog`):** برگرداندن رویدادهای واقعی نوبت هدف با `eventId`، `initiator`، `trigger`، `stateDeltas` و بدون تولید رویداد جدید یا فعال‌شدن Pacing Director.
  4. **تست نوبت ۴ (مشاهده بیرونی اتاق گاوصندوق شماره ۷):** بازیکن وارد اتاق نشود، `scene_search` فعال نشود، نیرو/بودجه کسر نشود، هیچ شخصی احضار نشود و تفاوت مشاهده قطعی از استنباط رعایت گردد.
  5. **تست نوبت ۵ (گفت‌وگوی آرام با مایا لین):**
     - صفر `summon_actor`
     - صفر `scene_search`
     - صفر کسر بودجه و صفر اشغال ظرفیت هم‌زمان
     - عدم وجود `social_intoxication` و کلمه `مست`
     - عدم وجود عبارت بریده `به پیشنهاد «مشخص کن کدام بخش...»`
     - عدم تناقض بین `npcTestimonies` مایا و ارزیابی `causalGate`
  6. **تست وتوی اجباری (Adversarial AI Override):** تزریق `actionPlanOverride` حاوی `summon_actor` و `scene_search` همراه با دستور دارای `no_summon` و `no_search` → گیت باید ۱۰۰٪ رد کند.
  7. **تست ردیابی مدل:** اجرای `resolveAction` با `aiParserModelLabel: 'custom:deepseek-v4.1-flash:free'` باید دقیقاً همان برچسب را در `GameEvent.aiProviderUsed` ثبت کند (نه `'gemini_parser'`).
- **پروتکل مقایسه منصفانه Gemini 3.5 در برابر DeepSeek 4.1:**
  - استفاده از **یک فایل ذخیره (Snapshot) کاملاً یکسان** به‌عنوان نقطه شروع دو تست مستقل (دو Session جداگانه).
  - بررسی یکسان در هر دو اجرا: دقت استخراج `CommandEnvelope`، صفر نقض `prohibitions`، کیفیت پاسخ تفکیک‌شده مایا، نرخ fallback به `rule_engine`، زمان پاسخ و مصرف توکن.

---

## ۴. ترتیب اجرا و وابستگی فازها

```text
فاز ۰ (شفافیت و برچسب واقعی مدل)
   │
   ▼
فاز ۱ (مرز کلمه فارسی + استخراج نفی + READ_ONLY واقعی)
   │
   ▼
فاز ۲ (Constraint & Authority Gate + مسدودسازی واقعی UNPARSED)
   │
   ▼
فاز ۳ (CommandEnvelope + حذف Union آلوده‌کننده AI Plan)
   │
   ├──► فاز ۴ (همگام‌سازی State / npcTestimonies / EventLog Delta)
   │
   └──► فاز ۵ (Character Reasoning در Dialogue + پاسخ تفکیک‌شده + شفافیت امتیازها)
           │
           ▼
        فاز ۶ (تست رگرسیون ۵مرحله‌ای + بنچمارک تمیز Gemini vs DeepSeek)
```

### پیشنهاد بسته‌بندی اجرا
- **بسته اول (رفع فوری و بحرانی):** فاز ۰ + فاز ۱ + فاز ۲
- **بسته دوم (معماری واحد فرمان و مقایسه واقعی مدل‌ها):** فاز ۳
- **بسته سوم (هوش واقعی شخصیت‌ها، پایداری جهان و قفل کیفیت):** فاز ۴ + فاز ۵ + فاز ۶

---

## ۵. چک‌لیست نهایی آمادگی نسخه Alpha
- [ ] هیچ فرمان دارای `READ ONLY` زمان، منابع، مکان، NPC یا Pacing Director را تغییر نمی‌دهد.
- [ ] هیچ فرمان دارای `احضار نکن` یا `بازرسی نکن` هرگز احضار یا بازرسی ثبت نمی‌کند (حتی در صورت اشتباه مدل AI).
- [ ] تطبیق زیررشته فارسی (`مست` در `مستقیم`) در هیچ کانال اجتماعی/اهرم دیگری رخ نمی‌دهد.
- [ ] هیچ فرمان کاملاً `UNPARSED` تغییر وضعیت یا مصرف منبع ایجاد نمی‌کند.
- [ ] روایت مستقل NPCها کاملاً با `State`، `npcTestimonies` و `memory` همگام است.
- [ ] گفت‌وگو با NPC پاسخ واقعی سؤال بازیکن را با تفکیک مشاهده، حدس و نادانسته می‌دهد.
- [ ] برچسب مدل اجرایی در لاگ و UI ۱۰۰٪ واقعی است (Gemini / DeepSeek / rule_engine_fallback).
- [ ] هر ۷ تست رگرسیون فاز ۶ به‌صورت خودکار سبز (Pass) هستند.
