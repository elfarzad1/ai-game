# نقشه اصلاح جامع موتور بازی: یکپارچگی وضعیت، ممیزی واقعی و حسابداری اتمیک

این سند بر اساس **تحلیل مستقیم لاگ بازی واقعی کاربر** و **بازبینی خط‌به‌خط سورس‌کد فعلی** تهیه شده است و هم ایرادهایی را که در تست دیده شد و هم **ایرادهای پنهان در کد** را که در ظاهر گزارش دیده نمی‌شدند، با محل دقیق و برنامه اصلاح فازبندی‌شده مشخص می‌کند.

---

## بخش ۱: ریشه‌یابی دقیق ایرادهای مشاهده‌شده + ایرادهای پنهان کد

### ۱) شکست مرز Read-Only و ممیزی (بحرانی — اولویت ۰)
- **محل کد:** `src/engine/readOnlyQueries.ts` (خطوط ۲۳–۶۱) و `src/engine/constraintGate.ts` (خطوط ۱۰۰–۱۵۶)
- **علت واقعی:**
  - تابع `detectReadOnlyQueryKind` فقط ۳ الگوی محدود می‌شناسد (`WORLD_STATE_REPORT`، `EVENT_LOG_REPORT`، `EXTERNAL_OBSERVATION`) و برای این سه نوع درخواست هیچ مسیری ندارد:
    1. **ممیزی تک‌رویداد با شناسه (`SINGLE_EVENT_AUDIT`)** مثل `فقط Event با شناسه ev_my2sc8v8_w8c را بخوان`
    2. **کوئری فیلدمحور یک شخصیت (`ACTOR_STATE_QUERY`)** مثل خواندن ۶ فیلد مشخص از توماس ویتاکر
    3. **اعتبارسنجی/تطبیق گزارش قبلی (`STATE_VALIDATION_AUDIT`)** مثل `گزارش قبلی را با داده‌های واقعی Session تطبیق بده`
  - در نتیجه، نوبت ۱ (تطبیق گزارش) و نوبت ۳ (ممیزی `ev_my2sc8v8_w8c`) از شورت‌سرکت Read-Only عبور کردند، زمان را `+5` دقیقه جلو بردند، `socialPropagation` و `autonomousNpc` و `pacingDirector` (باز شدن قفل جانبی گاوصندوق!) را اجرا کردند.
  - الگوی `PROHIBITION_PATTERNS` در `constraintGate.ts` عباراتی مثل `بدون تغییر هیچ‌یک از وضعیت‌های جهان`، `صرفاً خواندن وضعیت`، `اعتبارسنجی`، `هیچ داده‌ای تولید نکن` و `READ_ONLY_QUERY` را به‌عنوان `read_only` تشخیص نمی‌داد.
  - **ایراد پنهان:** حتی در `WORLD_STATE_REPORT` (مثل درخواست ۶ فیلدی توماس ویتاکر)، موتور به‌جای برگرداندن فقط همان ۶ فیلد خواسته‌شده، کل گزارش ۶بخشی عمومی را چاپ می‌کرد و در `executeEventLogReport` نیز امکان جست‌وجو با `eventId` وجود نداشت.

### ۲) تناقض ساختاری توماس ویتاکر (بحرانی — ایراد پنهان در داده سناریو!)
- **محل کد:** `src/engine/scenarios.ts` (خطوط ۴۴۷–۴۵۳) در برابر `src/engine/caseRegistries.ts` (خطوط ۸۶–۹۴)
- **علت واقعی:**
  - در `scenarios.ts`: `roleTitle` برابر `'مدیر کل واحد بایگانی (خارج از ساختمان)'` و `backstory` او «در مرخصی شهری خارج از ساختمان و فقط تلفنی» است، و در `caseRegistries.ts` وضعیت کلیددار او `'off_site'` ثبت شده؛ **اما `locationId` او `'loc_hall'` («راهروی بایگانی شرقی») گذاشته شده است!**
  - به همین دلیل در تمام گزارش‌ها عبارت متناقض `«راهروی بایگانی شرقی» [در همین مکان]` در کنار `(خارج از ساختمان)` چاپ می‌شود و در نوبت ۲ حتی به‌عنوان شخصیت داخل صحنه در `mutatedActorIds` ظاهر شد.
  - مدل داده `ActorState` هنوز فیلد مستقل `physicalPresenceStatus` (`on_site` / `off_site` / `unknown`) و `availabilityStatus` (`in_person` / `phone_only` / `unavailable`) و `lastLocationChangeEventId` / `lastLocationChangeTime` ندارد.

### ۳) کسر پنهان منابع و اجرای سیستم‌های جانبی روی عملیات غیرفیزیکی (بحرانی)
- **محل کد:** `src/engine/actionResolver.ts` (خطوط ۴۲۱۶–۴۲۱۹، ۴۹۲۱، ۴۹۳۹، ۵۰۵۸) و `src/engine/resources.ts` (خطوط ۲۴۰–۲۷۱)
- **علت واقعی:**
  - در نوبت ۳ (ممیزی `ev_my2sc8v8_w8c` که به `profile_lookup` منحرف شد)، چون نوبت به ۳ رسید (`turn % maintenanceIntervalTurns === 0`)، تابع `runResourceMaintenanceTick` بی‌سر‌و‌صدا **۲ + ۱ = ۳ واحد از بودجه** کسر کرد.
  - **ایراد پنهان حسابداری:** کسرهای داخل `runResourceMaintenanceTick` **مستقیماً بودجه را کم می‌کنند بدون اینکه در `actionEvent.resourceChanges` یا `actionEvent.stateDeltas` ثبت شوند!** به همین دلیل همزمان نوشته شد «مرور پرونده بدون مصرف منابع» و «هزینه نگهداری ۲ واحد و ۱ واحد کسر شد».
  - همچنین `runControlledSocialPropagation`، `chooseAutonomousNpcActions` و `evaluateAndApplyPacingDirector` روی دستورات غیرفیزیکی مثل `TEAM_BRIEF` / `profile_lookup` هم اجرا می‌شدند.

### ۴) گسست حسابداری زمان/هزینه برآوردی با واقعی و گزارش نادرست مراحل (بحرانی)
- **محل کد:** `src/engine/actionResolver.ts` (خطوط ۲۰۵۸–۲۱۲۱)
- **علت واقعی:**
  - گام ۶ (`هزینه‌های برآوردی: بودجه 10`) و گام ۷ (`زمان لازم: 25 دقیقه`) از `evaluateDomainRules` خوانده می‌شوند، ولی هنگام اجرای واقعی هیچ پیوندی به `resourceChanges` واقعی (`0`) و `timeDeltaMinutes` واقعی (`+5`) ندارند.
  - **ایراد پنهان گام ۲:** در نوبت ۲ حتی وقتی `parserSource` برابر `ai_plan` (`gemini-3.5-flash-lite`) بوده، در `resolutionSteps` گام ۲ همچنان نوشته می‌شد `منبع: مفسر قوانین داخلی`.
  - **ایراد پنهان گام ۵:** `knownCount` تعداد رکوردهای دانایی **بازیکن** (`actor.id`) را می‌شمارد نه **NPC هدف** (`targetActor.id`) و نه شناسه و نه منبع رکوردها را روی رویداد ثبت می‌کند.

### ۵) دوپارگی انتخاب هدف بین `ai_plan` و `localParsed` (بالا)
- **محل کد:** `src/engine/actionResolver.ts` (خطوط ۳۳۷۹–۳۳۹۹)
- **علت واقعی:**
  - در نوبت ۱، `ai_plan` هدف را **سارا بروکس** نشان داد، اما `coreNarrative` گزارش پرونده **توماس ویتاکر** را برگرداند!
  - در نوبت ۳، `ai_plan` هدف را «بررسی Event» تشخیص داد، اما `localParsed.targetActorId` اولین نامی که در متن آمده بود (**سم میلر**) را برداشت و گزارش پرونده سم میلر را چاپ کرد.
  - دلیل فنی: شاخه `profile_lookup` از `targetActor` (حاصل `localParsed`) استفاده می‌کند نه از `decomposedSubTasks[0].targetActorId`.

### ۶) تجزیه اشتباه جملات لیست‌شده، برچسب‌های داخل گیومه و سوالات ممیزی (بالا)
- **محل کد:** `src/engine/actionPlanner.ts` (خطوط ۷۷۲–۸۲۹)
- **علت واقعی:**
  - در نوبت ۱، موتور **۱۲ گام `UNPARSED` جعلی** مثل `«ثبت‌نشده»` و `«غیرقابل‌بررسی» ارائه کن` ساخت و `قیود نرم: ۱ · ۲ · ۳ · ۴ · ۵ · ۶ · ۷` ثبت کرد.
  - همچنین عبارت `«تأییدشده متناقض ثبت‌نشده غیرقابل‌بررسی»` به‌عنوان `dialogueUtterance` (پیام مستقیم گفت‌وگو!) استخراج شد، چون هر متن داخل `«»` بدون بررسی اینکه برچسب طبقه‌بندی است یا خطاب مستقیم، به `dialogueUtterance` می‌رود.
  - در نوبت ۳ نیز یک پرسش ممیزی (`آیا اطلاعات گفت‌وگو به سم میلر یا توماس ویتاکر منتقل شده است`) به‌عنوان `dialogueUtterance` شناسایی شد.

### ۷) تناقض درونی پاسخ ساختاریافته NPC و خطای نگارشی پرامپت (بالا — ایراد پنهان!)
- **محل کد:** `src/engine/actionResolver.ts` (خطوط ۱۳۲۸–۱۳۷۸) و `src/server/aiCore.ts` (خط ۱۲۱۹)
- **علت واقعی:**
  - در نوبت ۲، `spokenHint` سارا گفت: `«من نامطمئن است و مشاهده مستقیمی... نداشته‌ام»`، اما بلافاصله زیر `• مشاهدات مستقیم:` متن شهادتنامه ثبت‌شده درباره ویکتور مرسر و تکنسین شیفت شب چاپ شد!
  - دلیل: وقتی مدل `directObservations` را خالی برمی‌گرداند، موتور بدون هماهنگ‌کردن آن با `spokenHint`، شهادتنامه کشف‌نشده (`testimony`) را مستقیم در `directObservations` می‌ریزد؛ ضمن آنکه آن شهادتنامه بیشتر «بازخوانی دفتر دسترسی/گزارش غیرمستقیم» است تا مشاهده عینی.
  - در `aiCore.ts` خط ۱۲۱۹، دستور پرامپت عبارت `نامطمئن است` را دیکته کرده که باعث تولید جمله غلط `من نامطمئن است` توسط مدل شده است (باید به اول‌شخص طبیعی: `مطمئن نیستم / مشاهده مستقیمی نداشته‌ام` اصلاح شود).

### ۸) شفاف‌نبودن «۴ مورد مجهول»، نبود `stateVersion`، ردیابی واقعی گیرندگان و ذخیره نشدن `readOnlyEntries` (متوسط — ایرادهای پنهان!)
- **محل کد:** `src/engine/readOnlyQueries.ts` (خطوط ۱۱۲–۱۱۷)، `src/engine/types.ts`، `src/App.tsx`
- **علت واقعی:**
  - عدد «۴ مورد مجهول قابل پیگیری» در واقع تعداد `session.knowledge`های غیر`SECRET` است که بازیکن هنوز کشف نکرده؛ نه شناسه دارد، نه منشأ و از نظر اسپویل می‌تواند تعداد کل سرنخ‌های باقی‌مانده را لو بدهد.
  - `GameSession` هنوز `stateVersion`، `lastStateChangeEventId` و `lastStateChangeAt` ندارد.
  - در `TEAM_ONLY`، فهرست دقیق **دریافت‌کنندگان واقعی رویداد** (`deliveredToActorIds`) از دسترسی بالقوه (`allowedActorIds`/`allowedFactionIds`) جدا نشده است.
  - `readOnlyEntries` (شامل گزارش‌های فقط‌خواندنی و دستورات متوقف‌شده در گیت) فقط در حافظه React نگه داشته می‌شوند و با رفرش یا Save/Load از بین می‌روند.

---

## بخش ۲: اصول معماری و فازبندی اصلاحات

### فاز ۰ — قفل قطعی Read-Only و افزودن موتور کوئری/ممیزی ساختاریافته (اولویت فوری)
- گسترش `extractProhibitions` برای تشخیص تمام عبارت‌های `READ_ONLY_QUERY`، `بدون تغییر هیچ‌یک از وضعیت‌های جهان`، `صرفاً خواندن`، `اعتبارسنجی`، `تطبیق گزارش` و `داده جدید تولید نکن`.
- گسترش `detectReadOnlyQueryKind` و `readOnlyQueries.ts` به ۶ مسیر خالص (بدون هیچ جهش در `session`، بدون زمان، بدون منبع، بدون `socialPropagation` / `autonomousNpc` / `pacingDirector`):
  1. `WORLD_STATE_REPORT` (حذف شمارش مجهولات کشف‌نشده و یا جایگزینی با رکوردهای ثبت‌شده واقعی و قابل ارجاع بدون اسپویل)
  2. `EVENT_LOG_REPORT` (فهرست تمام Eventها با ID، زمان، عامل، منشأ، `stateDeltas`، `resourceChanges` و `deliveredToActorIds`)
  3. `SINGLE_EVENT_AUDIT` (جست‌وجوی مستقیم `ev_[a-z0-9_]+` در `eventLog` و برگرداندن تمام فیلدهای واقعی + پیامدها + تغییر دانش/حافظه + گیرندگان + برچسب `NOT_REGISTERED` برای فیلدهای ناموجود)
  4. `ACTOR_STATE_QUERY` (خواندن دقیق فیلدهای درخواستی یک شخصیت — از جمله `character_id`, `location_id`, `physical_presence_status`, `availability_status`, `last_location_change_event_id`, `last_location_change_time` — همراه با منبع داده و `NOT_REGISTERED` بدون هیچ پرونده اضافی!)
  5. `STATE_VALIDATION_AUDIT` (مقایسه دقیق گزارش قبلی/اسنپ‌شات با State فعلی و تفکیک `تأییدشده` / `متناقض` / `ثبت‌نشده` / `غیرقابل‌بررسی`)
  6. `EXTERNAL_OBSERVATION` (بدون تغییر)
- جلوگیری قطعی از اجرای `runResourceMaintenanceTick`، `runControlledSocialPropagation`، `chooseAutonomousNpcActions` و `evaluateAndApplyPacingDirector` روی `profile_lookup` و هر کوئری فقط‌خواندنی.

### فاز ۱ — اصلاح مدل داده مکان/حضور، `stateVersion` و پایداری `Event`
- افزودن فیلدهای اختیاری سازگار با ذخیره‌های قدیمی روی `ActorState`:
  - `physicalPresenceStatus?: 'on_site' | 'off_site' | 'unknown'`
  - `availabilityStatus?: 'in_person' | 'phone_only' | 'unavailable'`
  - `lastLocationChangeEventId?: string`
  - `lastLocationChangeTime?: number`
- اصلاح تعریف توماس ویتاکر در `scenarios.ts` (قرار دادن مکان واقعی خارج از ساختمان مثل `loc_offsite` یا `physicalPresenceStatus: 'off_site'` + `availabilityStatus: 'phone_only'`) و جلوگیری از نمایش `[در همین مکان]` برای افراد `off_site`!
- افزودن `stateVersion`، `lastStateChangeEventId`، `lastStateChangeAt` به `GameSession` (افزایش تنها زمانی که واقعاً State تغییر کند).
- ثبت `deliveredToActorIds`، `knowledgeSourceIds`، `actualTimeDeltaMinutes` و `actualResourceChanges` روی هر `GameEvent` واقعی.
- نگهداری `readOnlyEntries` در `session.readOnlyHistory` (یا کلید جدا در `localStorage` متصل به `session.id`) تا با Save/Load و رفرش از بین نروند.

### فاز ۲ — حسابداری اتمیک زمان و منابع + صداقت `resolutionSteps`
- جداسازی شفاف در هر `GameEvent`:
  - **هزینه/زمان برآوردی (`estimatedCost`, `estimatedDurationMinutes`)**
  - **هزینه/زمان واقعی (`actualResourceChanges`, `actualTimeDeltaMinutes`)**
- اصلاح `runResourceMaintenanceTick`:
  - هر کسر نگهداری یا بازیابی به‌صورت یک `ResourceChange` واقعی ثبت و به `event.resourceChanges` و `event.stateDeltas` (یا یک `RESOURCE_MAINTENANCE` Event مستقل با `triggerCommandId`) اضافه شود تا هیچ تغییری خارج از دفترکل رویدادها رخ ندهد!
  - حذف اجرای maintenance روی دستورات سبک بدون هزینه مثل `profile_lookup`.
- اصلاح `resolutionSteps`:
  - گام ۲ منبع واقعی (`ai_plan` + نام مدل واقعی یا `rule_engine`) را گزارش کند، نه همیشه «مفسر قوانین داخلی».
  - گام ۵ رکوردهای دانایی **مرتبط با شخصیت هدف و منبع/شناسه‌شان** را ثبت کند.
  - گام‌های ۶ و ۷ در کنار برآورد، **مقدار واقعی اعمال‌شده** را نشان دهند و گام ۱۲/۱۳ `deliveredToActorIds` واقعی را بنویسند.

### فاز ۳ — هم‌ترازی هدف (`targetActor`)، پاک‌سازی تجزیه‌گر لیست‌ها و رفع برچسب‌های جعلی
- یکسان‌سازی `targetActor` در `actionResolver.ts` (اگر `ai_plan` یا `decomposedSubTasks[0]` هدف مشخص داشت، `profile_lookup` نباید سراغ نام تصادفی دیگری در متن برود).
- اصلاح `extractDialogueAndSoftConstraints` در `actionPlanner.ts`:
  - حذف شماره‌های خالی (`۱`, `۲`, ...) از `softConstraints`.
  - فیلتر کردن برچسب‌های داخل گیومه مثل `«تأییدشده»`, `«متناقض»`, `«ثبت‌نشده»`, `«غیرقابل‌بررسی»` و جملات ممیزی از `dialogueUtterance`.
  - جلوگیری از تبدیل بندهای توصیفیِ یک درخواست ممیزی به ۱۲ `UNPARSED` بی‌ربط.

### فاز ۴ — یکپارچگی شناختی NPC، منشأ دانش و رفع تناقض درونی گفت‌وگو
- اصلاح `aiCore.ts`: تغییر دستور `نامطمئن است` به فارسی اول‌شخص طبیعی (`مطمئن نیستم / مشاهده مستقیمی نداشته‌ام`).
- هماهنگ‌سازی `spokenHint` و `directObservations` در `buildStructuredNpcResponse`:
  - اگر `testimony` در همین نوبت افشا شد، نباید `spokenHint` همزمان بگوید «هیچ اطلاعی ندارم»؛ یا `spokenHint` همسو با همان `testimony` بیاید یا اگر اعتماد پایین است و شهادتنامه نگه داشته شده، در `directObservations` نشت نکند و زیر `دلیل احتیاط` بماند!
  - تفکیک برچسب **«مشاهده مستقیم عینی»** از **«بازخوانی سند/شنیده‌های غیرمستقیم»** روی `NpcTestimonyDef`.
- ثبت ردپای انتقال دانش (`KnowledgeTransferRecord`) هر زمان که `socialPropagation` یا گفت‌وگو دانشی را از A به B منتقل کند، تا ممیزی «چه کسی چه چیزی را از چه مسیری فهمید؟» دقیقاً قابل پاسخ باشد.

### فاز ۵ — مجموعه تست رگرسیون دقیق و بنچمارک تأیید
- افزودن تست‌های خودکار مستقل برای تمام سناریوهای شکست واقعی:
  1. بازپخش دقیق نوبت ۰ (گزارش جامع خواندنی با `0` جهش)
  2. بازپخش دقیق نوبت ۱ (تطبیق گزارش قبلی بدون حرکت ویکتور و بدون ۱۲ `UNPARSED` جعلی)
  3. بازپخش دقیق کوئری ۶ فیلدی توماس ویتاکر (برگرداندن فقط همان ۶ فیلد، ثبت درست `off_site` / `phone_only` بدون تناقض `[در همین مکان]`)
  4. بازپخش دقیق ممیزی `SINGLE_EVENT_AUDIT` روی شناسه ساخته‌شده در تست قبلی (برگرداندن exact Event، deltas، `deliveredToActorIds`، صفر واکنش NPC، صفر maintenance، صفر باز شدن مسیر جانبی)
  5. تست حسابداری اتمیک: `actualResourceChanges` + `maintenance` همیشه با اختلاف موجودی قبل/بعد برابر است.
  6. تست هم‌خوانی `spokenHint` با `directObservations` و عدم وجود «من نامطمئن است».
- اجرای کامل تست‌ها، `compile_applet`، `lint_applet` و بررسی زنده در مرورگر.

---

## بخش ۳: معیار پذیرش نهایی
- روی هر درخواست `READ_ONLY` / ممیزی / تطبیق / کوئری فیلدی: `deepEqual(beforeState, afterState)` کاملاً برقرار باشد (صفر تغییر زمان، منبع، مکان NPC، حافظه، رویداد یا محیط).
- هیچ تغییر منبعی (حتی maintenance) خارج از `resourceChanges` و `stateDeltas` رخ ندهد.
- `Event ID` صادرشده همیشه دقیقاً با همان شناسه و فیلدهای ثبت‌شده قابل بازیابی باشد.
- توماس ویتاکر در وضعیت واقعی `off_site` / `phone_only` بماند و در هیچ گزارشی به‌عنوان «در همین مکان» نشان داده نشود.
- پاسخ‌های ممیزی صرفاً فیلدهای واقعی ثبت‌شده را با وضعیت صریح (`تأییدشده` / `متناقض` / `NOT_REGISTERED` / `غیرقابل‌بررسی`) برگردانند.
