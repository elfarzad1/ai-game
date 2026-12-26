# نقشه راه جامع معماری شناختی شخصیت (Character Cognitive Stack L0–L10) و اصلاح موتور دستورات ترکیبی

> **هدف این سند:**
> ۱. رفع ریشه‌ای خطای درک و اجرای **دستورات چندبخشی / ترکیبی (Compound Multi-Commands)** که باعث افت منطق خروجی می‌شود (**فاز M0**).
> ۲. ارتقای مدل شخصیت از فیلدهای پراکنده به معماری یکپارچه **Character Cognitive Stack (L0 تا L10)** با چرخه بازخورد واقعی میان جهان، روابط، دانایی، حافظه، پرسشگری NPC و روایت (**فازهای C1 تا C5**).
> ۳. حفظ کامل سازگاری با ذخیره‌های قدیمی (`storage.ts`)، سناریوهای چهارگانه فعلی، قوانین بدون تاس (Zero-Dice)، دیوار آتش ضداسپویلر (`Epistemic Firewall`) و حداقل مصرف توکن LLM.

---

## بخش ۱ — ریشه‌یابی مشکلات فعلی موتور در دستورات چندبخشی (فاز M0)

بررسی دقیق `commandDecomposer.ts`، `actionPlanner.ts` و `actionResolver.ts` نشان داد **۵ باگ ساختاری** دلیل اصلی خروجی‌های غیرمنطقی هنگام ارسال دستورهای چندبخشی هستند:

1. **فروپاشی کل دستور چندبخشی به یک `intent` واحد:**
   - تابع `parseIntentFromCommand` از روی اولین کلیدواژه، کل متن را به یک نوع مثل `MOVE`، `STEALTH_ACT`، `ALLOCATE_RESOURCE` یا `NEGOTIATE` نگاشت می‌کند.
   - در `resolveAction`، شاخه‌های `MOVE`، `STEALTH_ACT`، `ALLOCATE_RESOURCE`، `REST_RECOVER` و `ACCUSE` اصلاً حلقه اجرای `decomposedSubTasks` را صدا نمی‌زنند؛ یعنی بخش‌های دوم و سوم دستور بدون هیچ اخطاری نادیده گرفته می‌شوند.
   - در شاخه `NEGOTIATE` نیز زیرتسک‌های غیراز `general` (مثلاً `scene_search` یا `camera_map`) اجرا نمی‌شوند و متن دیالوگ به‌اشتباه به‌عنوان نتیجه آن‌ها کپی می‌شود.

2. **استخراج سراسری (Global) به جای استخراج بندبه‌بند (Per-Clause):**
   - `findMentionedActorId(raw)` و `findMentionedLocationId(raw)` و `detectInterrogationTone(raw)` روی **کل رشته ورودی** اجرا می‌شوند، نه روی بندِ مستقلِ مربوط به هر زیرعمل.
   - مثال شکست: در دستور *«با سارا دوستانه صحبت کن و سپس ویکتور را در اتاق لاگ بازجویی و متهم کن»*، لحن «اتهام» روی گفت‌وگوی سارا هم اعمال می‌شود و مکان «اتاق لاگ» می‌تواند به بند اشتباه بچسبد.

3. **نبود انواع زیرعمل برای حرکت، اعزام نیرو، مخفی‌کاری، اشتراک دانش و اتهام:**
   - `decomposeCompoundCommand` با وجود داشتن `move` در تایپ‌ها، هیچ زیرعملی برای `move`، `allocate_crew`، `stealth_act`، `share_knowledge`، `request_approval`، `accuse` و `create_task` تولید نمی‌کند.

4. **نبود اجرای علّی مرحله‌به‌مرحله (Sequential Causal State Handoff):**
   - اگر بازیکن بنویسد *«اول به اتاق گاوصندوق برو و بعد گاوصندوق را بررسی کن»*، تغییر مکان گام ۱ باید بلافاصله قبل از ارزیابی دسترسی/ظرفیت گام ۲ اعمال شود.
   - اگر گام ۱ *«سارا را احضار کن»* و گام ۲ *«از سارا بپرس»* باشد، گام ۲ باید اثر هم‌مکانیِ حاصل از گام ۱ را ببیند.

5. **نبود گیت L0 در سطح هر گام (Per-Step Gate):**
   - در دستور ترکیبی، اگر گام اول معتبر و گام دوم غیرمجاز باشد (مثلاً اتاق قفل باشد یا فناوری مربوط به دوره تاریخی نباشد)، باید گام اول انجام شود و گام دوم به‌صورت شفاف `BLOCKED` برگردد؛ نه اینکه یا کل دستور رد شود یا گام غیرمجاز بدون کنترل عبور کند.

---

## بخش ۲ — فاز M0: طراحی اجرایی موتور دستورات چندبخشی و ترکیبی

### فایل‌های درگیر
- `src/engine/types.ts`
- `src/engine/commandDecomposer.ts`
- `src/engine/actionPlanner.ts`
- `src/engine/actionResolver.ts`

### تغییرات دقیق کد
1. **گسترش `SubTaskKind` و متادیتای بندها در `types.ts`:**
   - افزودن انواع: `'allocate_crew' | 'stealth_act' | 'share_knowledge' | 'request_approval' | 'accuse' | 'create_task' | 'sabotage' | 'rest_recover'` به `SubTaskKind`.
   - افزودن فیلدهای اختیاری به `DecomposedSubTask` و `PlannedActionStep`:
     - `clauseTone?: InterrogationTone`
     - `requestedManpower?: number`
     - `stepIntent?: ActionIntent`
     - `sequenceIndex?: number`

2. **تجزیه بندبه‌بند ترتیب‌دار (`decomposeCompoundCommand` در `commandDecomposer.ts`):**
   - تقسیم متن به بندهای مستقل (با حفظ عبارات اسمی فارسی متصل با «و») و نگه‌داشتن ترتیب اصلی کاربر.
   - برای هر بند به‌صورت مجزا:
     - استخراج `clauseActors = findAllMentionedActorIds(clause, ...)`
     - استخراج `clauseLocId = findMentionedLocationId(clause, ...)`
     - استخراج `clauseTone = detectInterrogationTone(clause)` (تنها در صورت نبود لحن در بند، ارث‌بری امن فقط برای لحن دوستانه/خنثی، نه سرایت تصادفی `accusing` به کل جمله)
     - استخراج `clauseManpower` با `extractNumberToken(clause, true)` (اعداد فارسی `۰-۹` و عربی و لاتین)
     - تشخیص قصد محلی بند (`move`، `stealth_act`، `allocate_crew`، `scene_search`، `camera_map`، `keyholders`، `alibi_timeline`، `forensic_lock_fingerprint`، `entry_routes_ducts`، `document_motive`، `psych_pressure`، `summon_actor`، `last_seen_witness`، `psychologist_eval`، `interrogate`، `profile_lookup`، `team_brief`، `share_knowledge`، `request_approval`، `accuse`، `create_task`، `rest_recover`).
   - جلوگیری از تکرار زیرتسک‌های هم‌نوع با هدف متفاوت (مثلاً `move` به دو مکان مختلف یا `interrogate` از دو شخصیت مختلف با لحن متفاوت هر دو حفظ می‌شوند).

3. **اجرای ترتیبی علّی و گیت L0 در سطح گام (`executeCompoundSubTasks` در `actionResolver.ts`):**
   - هرگاه `decomposedSubTasks.length >= 2` باشد (و دستور غیرخودکار و غیربلاک در سطح کل باشد)، صرف‌نظر از اینکه `intent` اصلی `MOVE`، `STEALTH_ACT`، `NEGOTIATE`، `SUMMON_ACTOR`، `ALLOCATE_RESOURCE` یا `INVESTIGATE` است، تمام زیرتسک‌ها **به ترتیب شماره** روی `session` زنده اجرا می‌شوند:
     - پیش از هر گام: اجرای گیت L0 (`evaluateL0ActorGate`) + بررسی دسترسی مکانی/دوره تاریخی همان گام.
     - اگر گام `BLOCKED` شد: ثبت نتیجه مسدود برای همان شماره (`status: 'BLOCKED'`, `progressPercent: 0`) و ادامه سایر گام‌های مستقل بدون توقف کورکل دستور (و بدون پیشرفت جعلی مأموریت).
     - اگر گام معتبر بود: اعمال تغییر مکان/احضار/تخصیص/شواهد/دیالوگ روی `session` تا گام بعدی وضعیت به‌روز را ببیند.
     - تجمیع نتایج شماره‌گذاری‌شده (`۱. ...`، `۲. ...`) و همگام‌سازی دقیق با `LiveMissionBoard` (`subTaskResults`).

### معیار پذیرش فاز M0
- دستور *«اول به اتاق گاوصندوق شماره ۷ برو و بعد اتاق گاوصندوق را جست‌وجو کن»* در همان نوبت، مکان بازیگر را تغییر می‌دهد و سپس بررسی صحنه را روی `loc_vault` ثبت می‌کند (نه مکان قبلی).
- دستور *«با سارا دوستانه صحبت کن و از او کلیددارها را بپرس و بعد ۴ نفر نیرو در راهرو مستقر کن»* هر ۳ گام را با لحن و عدد درست اجرا و در `directives` ثبت می‌کند.
- دستور *«اتاق لاگ را بررسی کن و با اسکله تماس بگیر»* وقتی اسکله قفل است، گام ۱ را اجرا و گام ۲ را شفافاً `BLOCKED` گزارش می‌کند.

---

## بخش ۳ — معماری کامل Character Cognitive Stack (فازهای C1 تا C5)

```
┌──────────────────────────────────────────────────────────────────────┐
│ L10: Narrative & World Chronicle (Character Highlights ≠ World Hist) │
│  ▲ بازخورد پس از رویداد معتبر                                       │
│ L9:  Social Propagation & World Effects (گراف انتقال، کانال، شاهد)   │
│  ▲                                                                   │
│ L8:  Decision & Action (گزینه‌سنجی + عبور اجباری از موتور قوانین)     │
│  ▲                                                                   │
│ L7:  Goals, Questions & Task Planning (هدف + خردکردن تسک + پرسشگری) │
│  ▲                                                                   │
│ L6:  Memory & Personal Highlights (Short-Term / Long-Term / Pinned)  │
│  ▲                                                                   │
│ L5:  Knowledge & Beliefs (5 وضعیت + منبع، اعتبار، زمان، اطمینان)    │
│  ▲                                                                   │
│ L4:  Relationship & Attachment (15 محور + دفترچه رابطه + فداکاری)   │
│  ▲                                                                   │
│ L3:  Emotional & Physical State (Mood عمومی ≠ احساس به فرد + آسیب)   │
│  ▲                                                                   │
│ L2:  Motivation & Personal Interests (منافع، ترس، هزینه، ترکیب با L4)│
│  ▲                                                                   │
│ L1:  Stable Personality (8 گروه خلقی/شناختی/اخلاقی — تغییرناپذیر)    │
│  ▲                                                                   │
│ L0:  World Logic & Authority Gate (فیزیک، مهارت، اختیار، منابع، عصر)  │
└──────────────────────────────────────────────────────────────────────┘
```

---

### نگاشت دقیق لایه‌های L0 تا L10 به ساختار داده و منطق موتور

#### L0 — World Logic & Authority (`L0GateResult`)
پیش از اجرای هر دستور بازیکن، NPC یا حریف AI باید بررسی شود:
1. **توانایی فیزیکی (`physicalCapability`):** آیا شخصیت زنده/فعال است؟ آیا `injuryLevel >= 85` یا `fatigue >= 95` مانع اقدام فیزیکی/جنگ/فرار نیست؟
2. **مهارت لازم (`skillCheck`):** برای اقدامات تخصصی (بازکردن قفل، پزشکی قانونی، جادو، لاگ سرور) آیا تخصص یا ابزار مرتبط وجود دارد یا خطر شکست فاحش دارد؟
3. **اختیار سازمانی (`authorityCheck`):** آیا جایگاه سازمانی (`roleTitle` / `organization.authorityLevel`) اجازه احضار، بازداشت یا صدور دستور نظامی/قضایی را می‌دهد؟
4. **منابع و ظرفیت (`resourceAndCapacity`):** اتصال مستقیم به `resources.ts` و `processEngine.ts`.
5. **انسجام تاریخی و قوانین جهان (`eraAndWorldRules`):** بررسی `temporal_era` (مثل منع موبایل/دوربین در `1347` یا `1982`) و دسترسی مسیر.

#### L1 — Stable Personality (تغییرناپذیر در رویدادهای روزمره)
نگهداری در فیلد `cognitive.personalityMatrix` (مشتق خودکار و یک‌باره از `actor.personality` و `archetype`، قفل‌شده با `immutable: true` در رویدادهای عادی):
- **خلق‌وخو:** آرامش (`calmness`)، تحریک‌پذیری (`irritability`)، ثبات هیجانی (`emotionalStability`)
- **رفتار:** جسارت (`boldness`)، احتیاط (`caution`)، تکانشگری (`impulsivity`)، صبر (`patience`)
- **اجتماعی:** همدلی (`empathy`)، همکاری (`cooperation`)، استقلال (`independence`)، سلطه‌جویی (`dominance`)
- **اخلاقی:** صداقت (`honesty`)، وفاداری (`loyalty`)، مسئولیت‌پذیری (`responsibility`)، اصول اخلاقی (`moralCodeStrength`)
- **شناختی:** تحلیل‌گری (`analytical`)، شهود (`intuition`)، کنجکاوی (`curiosity`)، انعطاف فکری (`cognitiveFlexibility`)
- **انگیزشی:** جاه‌طلبی (`ambition`)، پیشرفت‌طلبی (`achievementDrive`)، خودخواهی (`selfInterest`)، نوع‌دوستی (`altruism`)
- **مقابله با فشار:** تاب‌آوری (`resilience`)، خودکنترلی (`selfControl`)، تحمل ابهام (`ambiguityTolerance`)
- **ارتباطی:** رسمی‌بودن (`formality`)، پرحرفی (`verbosity`)، کنایه (`sarcasm`)، صراحت (`directness`)

#### L2 — Motivation & Personal Interests (قابل محاسبه و ترکیبی با L4)
- هدف اصلی و فرعی، منافع شخصی، نیازهای فعلی (`currentNeeds`)
- خطرهای احتمالی، دارایی در معرض خطر (`atRiskAssets`)، دستاوردهای احتمالی (`potentialGains`)
- ترس‌ها و نقاط ضعف، خطوط قرمز (`redLines`)، هزینه تغییر تصمیم (`decisionSwitchCost`)
- اولویت منافع فردی نسبت به گروه (`selfVsGroupPriority`: `0..100`)
- **تابع محاسبه منفعت نسبت به فرد (`evaluateActorUtilityForTarget`):** ارزش همکاری یا تقابل با هر فرد `X` بر اساس تلاقی منافع/تضاد منافع در L4 و خطوط قرمز L2 به‌صورت مجزا محاسبه می‌شود (همکاری با آرمان ≠ همکاری با سهراب).

#### L3 — Emotional & Physical State (تفکیک حال عمومی و احساس به فرد)
- `generalMood`: حال عمومی (`MoodType`)
- `perTargetFeelings`: نگاشت جداگانه نسبت به هر فرد حاضر (`{ mood, warmth, hostility, caution }`)
- متغیرهای عددی (`0..100`): `stress`، `fear`، `anger`، `calmness`، `hope`، `fatigue`، `injury` (درد/آسیب داستانی)، `readiness` (آمادگی تصمیم‌گیری)، `pressureTolerance` (تحمل فشار).

#### L4 — Relationship & Attachment + دفترچه رابطه + معادله فداکاری
1. **۱۵ محور عددی در `RelationshipRecord`:**
   - موجود: `trust`, `affinity` (علاقه), `respect`, `loyalty`, `fear`, `suspicion`, `anger`, `resentment`
   - جدید (اختیاری با مقدار پیش‌فرض امن): `gratitude` (قدردانی و دین عاطفی), `attachment` (دلبستگی), `dependence` (وابستگی), `protectiveness` (میل به محافظت), `rivalry` (رقابت), `jealousy` (حسادت), `obligation` (احساس وظیفه).
2. **دفترچه رابطه (`RelationshipLedger`):**
   - `favorsReceived: string[]` (لطف‌های دریافت‌شده)
   - `harmsSuffered: string[]` (آسیب‌های دیده‌شده)
   - `debtsOwed: string[]` (دِین و بدهی‌ها)
   - `promisesMade: Array<{ summary: string; turn: number; fulfilled: boolean }>` (قول‌ها)
   - `sharedMemories: string[]` (خاطره‌های مشترک)
   - `sharedInterests: string[]` و `conflictingInterests: string[]`
3. **ارزیابی فداکاری (`evaluateSacrificeWillingness`):**
   - ترکیبی از: `(attachment + protectiveness + gratitude + obligation)` + `L1.altruism/moralCodeStrength` + `L1.boldness` - `(L2.survivalInstinct + dangerAwareness - timeToReactBonus) - L3.injury * 0.4`. نتیجه فقط یک عدد کور از `affection` نیست.

#### L5 — Knowledge & Beliefs (۵ وضعیت اپیستمیک با منشأ)
گسترش `BeliefRecord` و سرویس‌های `knowledge.ts` / `cognitiveStack.ts`:
- **وضعیت ۵گانه (`epistemicStatus`):**
  - `known_truth`: حقیقتی که شخصیت می‌داند.
  - `heard_from`: اطلاعاتی که از دیگری شنیده (با ثبت `sourceActorId` و `channel`).
  - `observed`: چیزی که مستقیماً در محل مشاهده کرده.
  - `inferred`: چیزی که از شواهد/تناقض‌ها استنباط کرده.
  - `false_belief`: چیزی که اشتباهاً باور دارد.
- هر رکورد دارای: `sourceLabel`، `sourceActorId?`، `channel?`، `reliability` (`0..100`)، `receivedAtTurn`، `receivedAtMinutes`، و `confidence` (`0..100`).

#### L6 — Memory & Personal Highlights (حافظه ۳ لایه بدون فراموشی نقاط عطف)
جایگزینی تدریجی ساختار تخت ۱۶تایی با `MemoryStore`:
1. `shortTerm`: اتفاقات اخیر (ظرفیت چرخشی ۱۲ مورد، قابل ارتقا به بلندمدت).
2. `longTerm`: خاطرات پایدار و تجربه‌های مهم (تا ۴۰ مورد).
3. `personalHighlights`: نقاط عطف زندگی شخصیت در داستان (بدون حذف در طول بازی، مثلاً *«آرمان را در شب آتش‌سوزی نجات دادم»* یا *«مدرک کلیدی را تحویل دادم»*) با فیلد `weight` و `linkedActorIds` تا در تصمیمات فصل‌های بعدی اثر بگذارد.

#### L7 — Goals, Questions & Task Planning
1. **Goal Engine:** نگهداری هدف فعال، اهداف فرعی و اولویت‌بندی پویا.
2. **Task Planner:** اتصال به `commandDecomposer` و `processEngine` برای تقسیم عملیات به زیرمراحل واقعی.
3. **Question Engine (`generateNpcOpenQuestions`):**
   - استخراج خودکار سؤال‌های فعال NPC از سه منبع:
     - **تناقض زمانی/مکانی یا قولی** بین حافظه L6 / اظهارات قبلی و ادعای جدید بازیکن (*«چرا دیشب از من خواستی پرونده را تحویل بدهم، ولی امروز می‌گویی اطلاعی نداری؟»*)
     - **شکاف اطلاعاتی L5** (موضوعی که NPC درباره آن نامطمئن یا کنجکاو است)
     - **سوءظن L4** و **نیاز فعلی L2** (درخواست تضمین یا پاسخ پیش از همکاری).
   - NPCها در گفت‌وگو و نوبت‌های مستقل خود، سؤال فعال را مطرح و در `openQuestions` ثبت می‌کنند.

#### L8 — Decision & Action + L9 — Social Propagation + L10 — Chronicle Separation
- **L8:** انتخاب اقدام با عبور اجباری از گیت L0 و قوانین (`rules.ts` / `probabilityEngine.ts`). برای حریف AI و دیالوگ‌های LLM فقط یک برش فشرده (`buildCompactCognitiveSlice`) ارسال می‌شود (**بدون اضافه شدن مصرف توکن سنگین**).
- **L9:** گراف ارتباطی، کانال انتقال (`in_person`, `phone_call`, `written_message`, `team_sync`)، شاهدان حاضر در مکان، اثر شایعه و تغییر وزن‌های L4/L3 پس از انتشار.
- **L10:** جداسازی کامل **Character Highlights** (تجربه شخصی و ذهنی هر شخصیت) از **World Highlights** (تاریخچه کلی جهان در `session.worldHighlights`) تا شخصیت فقط بخش‌های دیده‌شده یا شنیده‌شده خود را بداند.

---

## بخش ۴ — جدول فازبندی اجرا و وضعیت فعلی

| فاز | عنوان | ماژول‌های درگیر | هزینه توکن LLM | وضعیت |
| :--- | :--- | :--- | :--- | :--- |
| **M0** | **اصلاح موتور دستورات چندبخشی و ترکیبی (بندبه‌بند، ترتیب علّی، گیت L0 هر گام)** | `types.ts`, `commandDecomposer.ts`, `actionPlanner.ts`, `actionResolver.ts` | **۰ توکن** | `DONE` |
| **C1** | **اسکیمای یکپارچه L0–L10 و هیدراتاسیون خودکار ذخیره‌های قدیمی (بدون نیاز به پرکردن دستی سناریو)** | `types.ts`, `cognitiveStack.ts`, `storage.ts`, `actionResolver.ts` | **۰ توکن** | `DONE` |
| **C2** | **موتورهای هسته: گیت L0، تعامل L2×L4، معادله فداکاری، دانایی ۵وضعیتی L5، حافظه ۳سطحی L6** | `cognitiveStack.ts`, `knowledge.ts`, `actors.ts` | **۰ توکن** | `DONE` |
| **C3** | **موتور پرسشگری L7، چرخه بازخورد رویداد (L9→L6→L5→L4→L3) و تفکیک هایلایت L10** | `cognitiveStack.ts`, `actionResolver.ts`, `aiOpponent.ts` | **۰ توکن** (و برش فشرده در پرامپت LLM) | `DONE` |
| **C4** | **ارتقای پرامپت‌های سرور AI و نمایشگر پرونده شناختی در رابط کاربری (پرونده فرد + سوالات باز NPC)** | `src/server/aiCore.ts`, `CharacterReferenceModal.tsx`, `StoryPanel.tsx` | تغییر جزئی پرامپت موجود | `NEXT` |
| **C5** | **پالایش موازنه سناریوها، تست‌های شبیه‌سازی بلندمدت (۳فصلی) و بازبینی کامل UI در مرورگر** | `scenarios.ts`, `validator.ts`, تست‌های Playwright | **۰ توکن** | `NEXT` |

---

## بخش ۵ — استانداردها و معیارهای پذیرش (Acceptance Criteria)

1. **دستورات چندبخشی واقعی (M0):** هیچ زیرعملی در دستور ترکیبی به‌دلیل شاخه `MOVE` / `STEALTH_ACT` / `NEGOTIATE` / `ALLOCATE_RESOURCE` گم نشود؛ لحن یک بند به بند دیگر نشت نکند؛ جابه‌جایی مکان یا احضار در گام ۱، پیش‌نیاز گام ۲ را در همان نوبت فراهم کند.
2. **پایداری L1 و ماندگاری L6:** پس از ۲۰ نوبت رویداد و افزودن ۲۵ خاطره کوتاه‌مدت، `L1.personalityMatrix` دست‌نخورده بماند و `L6.personalHighlights` (مثل نجات‌دادن یک شخصیت) هرگز حذف نشود.
3. **اپستمیک ۵وضعیتی و دیوار آتش L5:** تفاوت `heard_from` (با اعتبار محدود و منبع مشخص) با `observed` و `false_belief` در تصمیم و اعتماد NPC قابل ردیابی باشد و هیچ راز کشف‌نشده‌ای (`SECRET` / `Canon`) وارد باور NPC بدون مسیر علّی نشود.
4. **پرسشگری فعال L7:** وقتی بازیکن ادعای متناقض مطرح کند یا در رابطه اعتماد متوسط با شکاف اطلاعاتی وجود داشته باشد، NPC حداقل یک سؤال مشخص از لایه L7 تولید و در گفت‌وگو/واکنش مطرح کند.
5. **فداکاری واقع‌بینانه (L4 × L2 × L1 × L0):** شخصیتِ دارای دلبستگی بالا و ارزش اخلاقی قوی با وجود خطر معقول برای کمک به دوست خود اقدام کند، اما همان شخصیت با `injury >= 85` یا بدون ارزش ایثارگری و مسیر فیزیکی، واکنش محافظه‌کارانه یا ناتوان نشان دهد.
6. **سازگاری ۱۰۰٪ با ذخیره‌های قدیمی و `97+` تست قبلی:** بارگذاری ذخیره نسخه قبل بدون ارور هیدراته شود و کل مجموعه تست‌های قبلی همچنان سبز بماند.
