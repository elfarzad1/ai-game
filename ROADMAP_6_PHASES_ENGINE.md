# نقشه راه اجرایی ۶ فازی: تبدیل موتور داستان به هسته شبیه‌سازی منطق‌محور و پویا

وضعیت کل: **تمام ۶ فاز تکمیل شدند (`DONE`)**
پیش‌نیاز تکمیل‌شده: `ROADMAP_4_PHASES.md` (`DONE` · ۴۶/۴۶ تست موفق)

---

## ۰. اصل معماری (چرا دیگر نباید به سناریو و Regex دستی تکیه کنیم)

الان در مخزن پایه داده‌های خوبی وجود دارد (`ActorState`، `PersonalityTraits`، `MotivationProfile`، `DecisionModel`، `RelationshipRecord`، `BeliefRecord`، `KnowledgeRecord.reliability`، `DirectiveItem`، `scheduledEvents` و `canon`)؛ اما دو گلوگاه اصلی باعث می‌شود آزادی عمل بازیکن محدود بماند:

1. **تجزیه دستور وابسته به Regex فارسی است (`src/engine/commandDecomposer.ts`)**؛ هر عمل خلاقانه جدید (مثل «فلانی را ببرم بیرون مستش کنم» یا «یک متخصص قفل/روانشناس اجاره کنم») در قالب ثابت نمی‌گنجد.
2. **داده‌های روانی شخصیت‌ها فقط نگهداری می‌شوند ولی در تصمیم‌گیری واقعی اثر ندارند**؛ برای مثال فشار روانی روی همه افراد استرس را بالا می‌برد، بدون اینکه بفهمد آیا شخصیت مقابل یک بوروکرات مضطرب است یا یک قاتل خونسرد که از بازی دادن بازرس لذت می‌برد.

### معماری هدف: هسته دوگانه (Hybrid Semantic + Deterministic Kernel)

```text
فرمان آزاد بازیکن (فارسی طبیعی)
        │
        ▼
[1] Semantic Action Planner (AI ساختاریافته با خروجی JSON سخت‌گیرانه + Fallback داخلی)
        │   └─ خروجی: لیست اتمی ActionStep[] (بدون نوشتن روایت و بدون حق تغییر مستقیم state)
        ▼
[2] Universal Causal Action Gate (موتور قطعی TypeScript — قلب سیستم)
        ├─ لایه ۱: Feasibility (امکان فیزیکی، زمانی، قانونی، تاریخی و منابع)
        ├─ لایه ۲: Utility & Knowledge Check (آیا فرد اصلاً چیزی می‌داند؟ آیا جواب قابل استناد است؟)
        ├─ لایه ۳: Profile, Consent & Resistance (پروفایل روانی فرد، مقاومت، شرط‌گذاری، برعکس شدن اثر)
        ├─ لایه ۴: Persistence & Escalation Loop (پافشاری بازیکن → شکستن، طغیان، تهدید یا معامله)
        └─ لایه ۵: Reliability & Distortion Scoring (درجه اعتبار حرف: دقیق، ناقص، تحریف‌شده، هذیان)
        ▼
[3] State Mutator & Dynamic Entity Spawner (ثبت قطعی تغییرات + ساخت شخصیت‌های متخصص جدید)
        │   ├─ به‌روزرسانی روابط، پروفایل، حافظه، شواهد، درصد پیشرفت تسک‌ها (۰–۱۰۰٪)
        │   └─ زمان‌بندی پیامدهای تأخیری (مثلاً فردای مستی، انتشار شایعه، واکنش همکاران)
        ▼
[4] Grounded Narrator (روایتگر ضداسپویل)
        └─ فقط خروجیِ محاسبه‌شدهٔ هسته را به نثر جذاب تبدیل می‌کند (هیچ تغییری در واقعیت پرونده نمی‌دهد)
```

**قانون سازگاری عقب‌رو (Backward Compatibility):**
تمام فیلدهای جدید روی `ActorState`، `DirectiveItem` و `GameSession` باید اختیاری (`?`) باشند و هنگام بارگذاری سیوهای قدیمی در `src/engine/storage.ts` با مقادیر پیش‌فرض ایمن (hydration helper) پر شوند تا هیچ سیو قبلی یا تست قدیمی خراب نشود.

---

## فاز ۱ — پروفایل کامل روانی و رفتاری شخصیت‌ها (Deep Personal Profile)

وضعیت: **`DONE` (اجرا و تست‌شده)**
هدف: هر شخصیت علاوه بر رابطه با بازیکن (`RelationshipRecord`)، یک **پروفایل فردی زنده و کامل** داشته باشد که تعیین کند چه روش‌هایی رویش اثر می‌گذارد، در چه چیزی مقاوم یا ایمن است و چطور واکنش نشان می‌دهد.

### ۱.۱. فایل‌های هدف
- ویرایش: `src/engine/types.ts`
- ویرایش: `src/engine/actors.ts`
- ویرایش: `src/engine/scenarios.ts` (افزودن پروفایل پایه به شخصیت‌های کلیدی و تعیین پیش‌فرض هوشمند برای سایرین)
- ویرایش: `src/engine/storage.ts` (hydrate کردن پروفایل برای سیوهای قدیمی)
- ویرایش: `src/components/CharacterReferenceModal.tsx` (نمایش خوانای بخش‌های کشف‌شدهٔ پروفایل شخصی — بدون لو دادن رازهای قفل‌شده)
- تست جدید/تکمیلی: `src/engine/profile.test.ts`

### ۱.۲. مدل داده دقیق (`src/engine/types.ts`)
```ts
export type PsychologicalArchetype =
  | 'anxious_bureaucrat'     // مضطرب و قانون‌محور؛ زیر فشار یا انزوا سریع می‌شکند
  | 'calculating_manipulator'// محاسبه‌گر و پنهان‌کار؛ تحت فشار دفاعی می‌شود اما از بازی منطقی نمی‌ترسد
  | 'predatory_thrillseeker' // تیپ قاتل زنجیره‌ای/روان‌پریش کنترل‌گر؛ فشار روانی بر او معکوس عمل می‌کند
  | 'loyal_protector'        // وفادار به یک نفر/گروه؛ با تهدید عزیزان یا تضمین امنیت تحریک می‌شود
  | 'pragmatic_opportunist'  // منفعت‌طلب؛ با تطمیع، معامله یا تهدید منافع کوتاه می‌آید
  | 'paranoid_observer'      // بدبین و گوش‌به‌زنگ؛ در فضای آرام و امن‌تر اطلاعات می‌دهد
  | 'honest_dutybound'       // وظیفه‌شناس و صادق؛ با استدلال منطقی و مجوز رسمی همکاری می‌کند
  | 'vulnerable_witness';    // شاهد آسیب‌پذیر؛ با ترس بسته می‌شود و با حس امنیت باز می‌شود

export type LeverageChannel =
  | 'psychological_pressure' // اتاق سرد، سکوت، انزوا، فشار زمانی
  | 'intimidation_threat'    // تهدید به بازداشت، افشا یا پیگرد قانونی
  | 'empathy_safety'         // ایجاد حس امنیت، همدلی، تضمین حفاظت
  | 'logical_evidence'       // رو کردن تناقض و مدارک واقعی
  | 'bribery_incentive'      // پول، امتیاز، معافیت یا وعده
  | 'flattery_ego'           // تعریف از هوش/قدرت (مؤثر روی خودشیفته‌ها)
  | 'social_intoxication'    // بیرون بردن، نوشیدنی، کاهش هوشیاری اجتماعی
  | 'bluff_deception'        // بلوف، خبر ساختگی، بازی روانی
  | 'peer_pressure'          // تکیه بر واکنش یا شهادت همکار/رقیب
  | 'authority_order';       // حکم رسمی یا دستور مقام بالاتر

export interface ChannelSensitivity {
  /**
   * عدد از -100 تا +100:
   *  مثبت = اثرگذاری بالا روی باز شدن/شکستن فرد
   *  صفر  = خنثی
   *  منفی = اثر معکوس (مثلاً در تیپ predatory_thrillseeker روی psychological_pressure مقدار -65 دارد)
   */
  susceptibility: number;
  /** آستانه شروع اثر (0–100). اگر شدت اقدام پایین‌تر باشد فقط مقاومت یا بی‌اعتنایی رخ می‌دهد. */
  resistanceThreshold: number;
  /** احتمال برعکس شدن و تحریک خشم/لجبازی (0–100) */
  backfireRisk: number;
  /** آیا پس از شکستن/اثرپذیری احتمال دارد اطلاعات تحریف‌شده یا بازی‌دار بدهد؟ */
  distortionBias: number;
}

export interface PhysicalSocialProfile {
  /** مقاومت در برابر الکل/خواب‌آلودگی/مواد آرام‌بخش (0 بسیار ضعیف تا 100 بسیار مقاوم) */
  intoxicationTolerance: number;
  /** میزان پرحرفی یا ریزش زبان هنگام کاهش هوشیاری (0–100) */
  disinhibitionLeakRate: number;
  /** احتمال هذیان/اغراق/فراموشی هنگام مستی یا فشار شدید (0–100) */
  confabulationRisk: number;
  /** میزان تسلط بر خود در برابر تحریک احساسی (0–100) */
  composure: number;
  /** وابستگی به آبرو و وجهه اجتماعی (0–100) */
  reputationSensitivity: number;
  /** میزان تمایل به پذیرش ریسک/بیرون رفتن با افراد (0–100) */
  socialOpenness: number;
  /** عادت‌ها و علایق واقعی (برای امکان‌پذیری پیشنهادهای خلاقانه مثل نوشیدن، شطرنج، قهوه) */
  habits: string[];
  /** شرایط جسمانی/روانی فعلی */
  currentCondition: {
    sobriety: number;      // 100 هوشیار کامل، 0 کاملاً مست/بیهوش
    paranoia: number;      // 0 عادی، 100 فوق‌العاده بدبین
    patience: number;      // 100 صبور، 0 آماده انفجار یا ترک گفتگو
    defiance: number;      // 0 مطیع، 100 مقاوم و لجباز
    egoSatisfaction: number; // برای تیپ‌های بازیگر/قاتل زنجیره‌ای
  };
}

export interface CharacterDeepProfile {
  archetype: PsychologicalArchetype;
  archetypeLabel: string;
  traitsSummary: string;
  moralCode: string;
  communicationStyle: 'guarded' | 'verbose' | 'sarcastic' | 'formal' | 'erratic' | 'calm_chilling';
  triggers: string[];       // موضوعاتی که فوری واکنش شدید می‌سازند
  comfortZones: string[];   // چیزهایی که گاردش را پایین می‌آورند
  channelSensitivities: Record<LeverageChannel, ChannelSensitivity>;
  physicalSocial: PhysicalSocialProfile;
  /** شمارنده تعداد دفعات پافشاری بازیکن روی یک درخواست که قبلاً مقاومت دیده */
  resistanceState: Record<string, {
    attempts: number;
    lastTurn: number;
    lastOutcome: 'refused' | 'stalled' | 'conditional' | 'complied' | 'walked_out';
  }>;
  /** کدام ویژگی‌های پروفایل هنوز برای بازیکن کشف نشده‌اند (ضداسپویل) */
  revealedTraitsForPlayer: string[];
}
```
روی `ActorState`: افزودن `deepProfile?: CharacterDeepProfile;`

### ۱.۳. روش اجرا (گام‌به‌گام)
1. افزودن تایپ‌های بالا در `src/engine/types.ts`.
2. ساخت تابع `buildDefaultDeepProfile(actor, scenarioTone)` در `src/engine/actors.ts`:
   - اگر سناریو پروفایل صریح تعریف نکرده باشد، بر اساس `personality` (`confidence`, `caution`, `deception`, `loyalty`, `riskTolerance`, `cooperation`) و `motivation` و `roleTitle` یک پروفایل **منطقی و سازگار** می‌سازد (مثلاً `deception >= 75 && riskTolerance >= 70 && confidence >= 75` → `predatory_thrillseeker` یا `calculating_manipulator`).
   - بنابراین **تمام سناریوهای فعلی و آینده** (حتی سناریوهای ساخته‌شده توسط کاربر در Studio) خودکار پروفایل کامل می‌گیرند.
3. ساخت تابع `ensureAllActorDeepProfiles(session)` و صدا زدن آن در `createSessionFromScenario` و هنگام بارگذاری سیو قدیمی.
4. بازبینی `CharacterReferenceModal.tsx`: فقط ویژگی‌هایی را نشان دهد که از طریق مشاهده، بازجویی، یا ارزیابی روانشناس کشف شده‌اند (`revealedTraitsForPlayer`)؛ تیپ پنهان قاتل تا پیش از کشف لو نمی‌رود.

### ۱.۴. معیار پذیرش فاز ۱
- برای یک کاراکتر با تیپ `predatory_thrillseeker`، حساسیت به `psychological_pressure` منفی است و باعث افزایش `egoSatisfaction` و کاهش `stress` می‌شود.
- برای یک کاراکتر با تیپ `anxious_bureaucrat`، حساسیت به `psychological_pressure` و `logical_evidence` مثبت و بالا است.
- سیوهای قدیمی بدون `deepProfile` بدون خطا بارگذاری و تکمیل می‌شوند.

### ۱.۵. روش اجرا و پیاده‌سازی دقیق انجام‌شده (ثبت‌شده پس از اتمام فاز ۱)
1. **توسعه مدل داده در `src/engine/types.ts`**:
   - تایپ‌های `PsychologicalArchetype` (۸ تیپ رفتاری از جمله `anxious_bureaucrat`, `calculating_manipulator`, `predatory_thrillseeker`, `vulnerable_witness`), `LeverageChannel` (۱۰ کانال اهرم رفتاری شامل `psychological_pressure`, `social_intoxication`, `empathy_safety`, `flattery_ego`, `bribery_incentive`, `intimidation_threat`, `bluff_deception`), `ChannelSensitivity`، `PhysicalSocialProfile` و `CharacterDeepProfile` با فیلد اختیاری `deepProfile?` روی `ActorState` و `reliabilityPercent?` روی `statements` پیاده‌سازی شدند.
2. **ساخت خودکار پروفایل و سازگاری با تمام سناریوها (`src/engine/actors.ts`)**:
   - توابع `inferArchetypeFromActor`, `buildSensitivitiesForArchetype`, `buildDefaultDeepProfile`, `ensureActorDeepProfile`, `ensureAllActorDeepProfiles` و `revealProfileTraitsFromObservation` ساخته شدند. برای تیپ `predatory_thrillseeker` حساسیت به فشار اتاق سرد منفی (`-65`) تنظیم شد تا به‌جای اضطراب، `egoSatisfaction` بالا برود و استرس کاهش یابد.
3. **اتصال به هسته چرخه کنش و ذخیره‌سازی (`src/engine/actionResolver.ts`, `src/engine/storage.ts`)**:
   - هنگام ساخت سشن (`createSessionFromScenario`) و در آغاز `resolveAction` و هنگام بارگذاری سیوهای قدیمی (`normalizeLoadedSession` در `storage.ts`) پروفایل تمام شخصیت‌ها بدون شکستن سیوهای قبلی hydrate می‌شود.
   - واکنش `psych_pressure` و `psychologist_eval` مستقیماً از `deepProfile` می‌خوانند و `revealedTraitsForPlayer` را به‌مرور آزاد می‌کنند.
4. **نمایش ضداسپویل در UI (`src/components/CharacterReferenceModal.tsx`)**:
   - بخش `پروفایل شخصی و روانشناختی` (`data-testid="character-deep-profile"`) اضافه شد که هوشیاری، صبر، مقاومت روانی، سبک بیان و عادت‌ها را نمایش می‌دهد و الگوی پنهان و حساسیت‌ها را برای غریبه‌ها تا پیش از کشف توسط روانشناس یا بازجویی مخفی نگه می‌دارد.

---

## فاز ۲ — تجزیه‌گر معنایی دوگانه، درصد پیشرفت مأموریت‌ها (۰–۱۰۰٪) و Diff رنگی

وضعیت: **`DONE` (اجرا و تست‌شده)**
هدف: هیچ خواسته‌ای در دستورهای مرکب حذف یا خلط نشود؛ هر زیرمأموریت درصد پیشرفت واقعی داشته باشد، در ۱۰۰٪ **قطعاً جواب کاملش** ثبت شود، و هر بخشی که در همین نوبت تازه آپدیت شده با **رنگ متمایز** مشخص شود.

### ۲.۱. فایل‌های هدف
- فایل جدید: `src/engine/actionPlanner.ts` (تعریف اسکیمای `ActionPlan` و ادغام امن AI + موتور)
- ویرایش: `src/server/aiCore.ts` (پرامپت جدید نقش `action_plan` برای استخراج JSON اتمی بدون اسپویل)
- ویرایش: `src/engine/types.ts` (افزودن فیلدهای درصد و Diff به `DirectiveItem` و `DirectiveUpdateEntry`)
- ویرایش: `src/engine/directives.ts`
- ویرایش: `src/engine/commandDecomposer.ts` (به‌عنوان fallback قطعی وقتی AI آفلاین/ناموجود است)
- ویرایش: `src/components/LiveMissionBoard.tsx` و `src/components/StoryPanel.tsx` (نوار درصد + هایلایت رنگی بخش جدید)
- تست جدید: `src/engine/planner.test.ts`

### ۲.۲. اسکیمای جدید برنامه کنش (`src/engine/actionPlanner.ts`)
```ts
export interface PlannedActionStep {
  id: string;
  order: number;
  label: string;                   // عنوان کوتاه فارسی زیرمأموریت
  rawClause: string;               // بخش دقیق مرتبط از متن بازیکن
  actionType:
    | 'social_approach'            // بیرون بردن، مست کردن، دوستی، تطمیع، تعریف
    | 'interrogate_question'       // پرسیدن سؤال مشخص یا بازجویی
    | 'pressure_tactic'            // فشار روانی، انزوا، تهدید، بلوف
    | 'forensic_check'             // قفل، انگشت‌نگاری، دوربین، زمان‌بندی
    | 'scene_search'               // جست‌وجوی مکان
    | 'recruit_specialist'         // آوردن روانشناس، قفل‌ساز، حسابرس، وکیل و...
    | 'summon_move'                // احضار یا جابه‌جایی شخصیت
    | 'intel_synthesis';           // تحلیل انگیزه، مدارک، خلاصه پرونده
  leverageChannel?: LeverageChannel;
  targetActorRefs: string[];       // نام یا id (ممکن است شخصیت جدید باشد!)
  targetLocationRef?: string;
  intensity: number;               // 0–100 (مثلاً اصرار یا مقدار نوشیدنی/فشار)
  isPersistenceAttempt: boolean;   // آیا این گام پافشاری روی مقاومت قبلی است؟
  desiredGoal: string;             // بازیکن دقیقاً چه خروجی‌ای می‌خواهد؟
  estimatedTurns: number;          // 1 یا بیشتر
  specialistRole?: string;         // اگر actionType === 'recruit_specialist' مثلاً «روانشناس جنایی»
}

export interface StructuredActionPlan {
  steps: PlannedActionStep[];
  source: 'ai_planner' | 'rule_fallback';
  detectedTone: InterrogationTone;
  unparsedFragments: string[];     // اگر بخشی از متن نامفهوم بود، به‌جای حذف صریح ثبت می‌شود
}
```

### ۲.۳. ارتقای مدل `DirectiveItem` و هایلایت بخش به‌روزشده (`src/engine/types.ts`)
```ts
export interface DirectiveItem {
  // ... فیلدهای فعلی
  progressPercent: number;          // 0 تا 100
  lastProgressDelta?: number;       // مثلاً +35 در این نوبت
  updatedInCurrentTurn?: boolean;   // فقط برای نوبت جاری true تا با رنگ متمایز برجسته شود
  lastUpdateKind?: 'new' | 'progress' | 'completed' | 'resisted' | 'backfired' | 'blocked';
  resolutionGuarantee: boolean;     // تا وقتی status !== COMPLETED، پاسخ نهایی نباید خالی یا مبهم باشد
  subChecks?: Array<{
    id: string;
    label: string;
    done: boolean;
    updatedThisTurn: boolean;       // هایلایت رنگی ریزبخش داخل یک تسک چندقسمتی
    resultText?: string;
    reliabilityPercent?: number;
  }>;
}
```

### ۲.۴. روش اجرا (گام‌به‌گام)
1. اضافه کردن نقش `action_plan` در `src/server/aiCore.ts` با این قید سخت: **AI هیچ روایت، سرنخ یا قضاوتی تولید نمی‌کند**؛ فقط متن بازیکن را به `PlannedActionStep[]` می‌شکند. در نبود AI یا خطای شبکه، `commandDecomposer.ts` خودکار همان اسکیما را می‌سازد.
2. افزودن اعتبارسنج ضدحذف: طول `steps` و پوشش جمله‌های متن بازیکن چک می‌شود؛ اگر جمله‌ای پوشش داده نشده بود، در `unparsedFragments` می‌آید و یک زیرمأموریت صریح با وضعیت «نیاز به شفاف‌سازی یا بررسی جداگانه» می‌گیرد (هرگز خاموش حذف نمی‌شود).
3. محاسبه درصد پیشرفت واقعی:
   - کارهای آنی منطقی (مثل سؤال از رجیستری، واکنش فوری یک شخصیت، ارزیابی مقاومت) در همان نوبت به `100%` می‌رسند و پاسخ کاملشان ثبت می‌شود.
   - کارهای چندمرحله‌ای یا مقاومتی بر اساس `completedSubChecks / totalSubChecks` یا `turnsElapsed / estimatedTurns` درصد دقیق می‌گیرند (مثلاً `35% → 70% → 100%`).
   - هنگام رسیدن به `100%`، موتور **تضمین می‌کند** `finalResult` پر و مرتبط با همان زیرمأموریت باشد.
4. طراحی Diff رنگی در `LiveMissionBoard.tsx` و `StoryPanel.tsx`:
   - در هر نوبت جدید، `updatedInCurrentTurn`های نوبت قبلی `false` می‌شوند.
   - بخش‌هایی که **همین نوبت** تغییر کرده‌اند با حاشیه و پس‌زمینه متمایز رنگی نمایش داده می‌شوند:
     - پیشرفت/یافته جدید: کهربایی/فیروزه‌ای روشن (`+X%`)
     - تکمیل ۱۰۰٪: زمردی
     - مقاومت یا اثر معکوس: قرمز/نارنجی هشدار

### ۲.۵. معیار پذیرش فاز ۲
- یک دستور ۵قسمتی به دقیقاً ۵ `PlannedActionStep` مجزا تبدیل می‌شود و هیچ بخشی حذف نمی‌شود.
- نوار پیشرفت درصد (۰–۱۰۰٪) روی هر مأموریت نمایش داده می‌شود و در صورت آپدیت مرحله‌ای در نوبت بعد، **فقط بخش جدید** رنگ متمایز می‌گیرد.
- وقتی تسکی به ۱۰۰٪ می‌رسد، فیلد `finalResult` همیشه غیرخالی و منطبق با خواسته همان تسک است.

### ۲.۶. روش اجرا و پیاده‌سازی دقیق انجام‌شده (ثبت‌شده پس از اتمام فاز ۲)
1. **برنامه‌ریز معنایی دوگانه (`src/engine/actionPlanner.ts` و `src/engine/commandDecomposer.ts`)**:
   - توابع `inferLeverageChannelFromText`, `buildRuleBasedActionPlan` و `mergeAiActionPlanWithFallback` ساخته شدند. دستورهای آزاد به `PlannedActionStep[]` خرد می‌شوند، کانال اهرمی (`social_intoxication`, `flattery_ego`, `psychological_pressure`, `empathy_safety` و ...)، نقش متخصص درخواستی (`روانشناس جنایی`, `متخصص قفل` و ...) و بندهای پوششی `unparsedFragments` را بدون حذف یا تکرار بندهای پوشش‌داده‌شده (شامل `کلیددار` و جست‌وجو/دوربین) استخراج می‌کنند.
2. **اتصال ایمن AI Parser + موتور قطعی (`src/server/aiCore.ts`, `src/App.tsx`, `src/engine/actionResolver.ts`)**:
   - در `handleAiRoute` وقتی `role === 'action_parsing'` و `context.requestPlan === true` باشد، پرامپت از مدل `steps` اتمی می‌خواهد (بدون تغییر ساختار `AIRole` و بدون اجازه روایت/اسپویل) و `actionPlan` را برمی‌گرداند؛ در `App.tsx` به `resolveAction` پاس داده می‌شود و `actionResolver.ts` گام‌های جدید/خلاقانه را هم کنار زیرتسک‌های اصلی (`INVESTIGATE`/`CUSTOM`/`NEGOTIATE`) اجرا و به `subTaskResults` متصل می‌کند.
3. **تضمین پیشرفت ۰–۱۰۰٪ و Diff نوبتی (`src/engine/types.ts`, `src/engine/directives.ts`)**:
   - به `DirectiveItem` فیلدهای `progressPercent`, `lastProgressDelta`, `updatedInCurrentTurn`, `lastUpdateKind`, `resolutionGuarantee`, `subChecks` و به `DirectiveUpdateEntry` فیلدهای `progressPercent`, `progressDelta`, `isUpdatedThisTurn` اضافه شدند.
   - تابع `beginTurnDirectiveDiff(session)` ابتدای هر نوبت نشانگرهای نوبت قبل را پاک می‌کند و `tickMultiTurnCommands` به همراه `syncDirectiveCompletion` درصد تسک‌های چندنوبته را گام‌به‌گام (`35% -> 50% -> 100%`) بالا می‌برند و در `100%` متن غیرخالی `finalResult` را تضمین می‌کنند.
4. **نمایش Diff رنگی و نوار پیشرفت در UI (`src/components/LiveMissionBoard.tsx`, `src/components/StoryPanel.tsx`)**:
   - روی هر کارت مأموریت نوار پیشرفت `0–100%` (`role="progressbar"`)، نشانگر رنگی متمایز بر اساس `lastUpdateKind` (`completed` سبز، `progress`/`new` طلایی-کهربایی با `+X% این نوبت`، `resisted` با برچسب «مقاومت / نیمه‌تمام» و نوار هشدار کهربایی وقتی `<100%` باشد، `backfired`/`blocked` قرمز با برچسب «نتیجه معکوس»)، و هایلایت خط‌به‌خط فقط برای `isUpdatedThisTurn` داخل تاریخچه کارت و رویدادهای خط داستان پیاده شد.

---

## فاز ۳ — گیت منطقی چندلایه برای هر کنش آزاد (Universal Causal Action Gate)

وضعیت: `DONE (اجرا و تست‌شده)`
هدف: **قلب اصلی خواسته شما**. هر کنش آزاد (بیرون بردن و مست کردن، فشار روانی در اتاق سرد، تعریف از غرور، تطمیع، بلوف، تهدید، همدلی) به‌صورت ریاضی و علّی از ۵ لایه عبور می‌کند — بدون نیاز به نوشتن شرط دستی برای هر داستان.

### ۳.۱. فایل‌های هدف
- فایل جدید: `src/engine/causalGate.ts` (تمام ۵ لایه به‌صورت توابع خالص، قابل تست با `node:test`)
- ویرایش: `src/engine/rules.ts` (اتصال گیت جدید به قوانین زمان، مکان، تاریخ و اقتصاد)
- ویرایش: `src/engine/actionResolver.ts` (اجرای خروجی `CausalGateDecision` روی state شخصیت، روابط و اطلاعات)
- تست جدید: `src/engine/causalGate.test.ts` (شامل دقیقاً تست‌های مست کردن، پافشاری، قاتل زنجیره‌ای و بوروکرات مضطرب)

### ۳.۲. الگوریتم دقیق ۵ لایه در `src/engine/causalGate.ts`

```ts
export interface CausalGateInput {
  session: GameSession;
  actor: ActorState;              // بازیکن یا مأمور اجراکننده
  target: ActorState;             // شخصیت هدف
  step: PlannedActionStep;
  relationship: RelationshipRecord;
  targetKnownSecrets: KnowledgeRecord[]; // واقعیات واقعی که این شخصیت واقعاً می‌داند
  priorResistanceAttempts: number;
}

export interface CausalGateDecision {
  feasible: boolean;
  feasibilityReason: string;
  utilityScore: number;           // 0–100 (آیا این کار اصلاً داده به درد بخور تولید می‌کند؟)
  utilityReason: string;
  consentOutcome:
    | 'accepted'                  // می‌پذیرد و همراهی می‌کند
    | 'conditional'               // شرط می‌گذارد (مثلاً امنیت، پول، مدرک)
    | 'resisted'                  // مقاومت می‌کند (قابل پافشاری در نوبت بعد)
    | 'backfired'                 // برعکس عمل می‌کند (خشم، لجبازی، بازی روانی به نفع هدف)
    | 'walked_out'                // گفتگو را ترک می‌کند یا وکیل/رئیس می‌خواهد
    | 'immune_amused';            // مثل قاتل زنجیره‌ای: بی‌اثر است و از بازی لذت می‌برد
  acceptanceChance: number;       // 0–100 (قابل نمایش در جزئیات موتور)
  escalationDelta: {
    stress: number;
    sobriety: number;
    patience: number;
    defiance: number;
    egoSatisfaction: number;
    paranoia: number;
    trust: number;
    suspicion: number;
    anger: number;
    respect: number;
    fear: number;
  };
  intelYield: {
    canYieldUsefulInfo: boolean;
    reliabilityPercent: number;   // 0–100
    distortionMode: 'none' | 'omission' | 'exaggeration' | 'confabulation' | 'deliberate_mislead';
    explanation: string;
  };
  aftermathSeeds: PendingAftermathSeed[]; // پیامدهای تأخیری برای فاز ۴
  playerFacingReasoning: string[];        // پاسخ منطقی و شفاف برای نمایش فوری به بازیکن
}
```

#### فرمول‌های دقیق هر لایه:
1. **لایه ۱ — Feasibility (امکان‌پذیری)**
   - بررسی حضور در ساختمان / وضعیت `off_site`، دسترسی مکانی، زمان باقی‌مانده (مثلاً مست کردن و بیرون بردن حداقل ۴۵–۶۰ دقیقه می‌برد)، سازگاری تاریخی (`storyYear`)، و محدودیت قانونی/سازمانی (اگر مظنون تحت بازداشت رسمی است نمی‌توان بی‌اجازه او را بیرون برد).
   - اگر `feasible = false` → متوقف می‌شود و دقیقاً می‌گوید چرا و چه پیش‌نیازی لازم است.
2. **لایه ۲ — Utility & Knowledge Check (سودمندی واقعی)**
   - بررسی `targetKnownSecrets.length` و `step.desiredGoal`: آیا این فرد اصلاً به این موضوع دسترسی داشته؟
   - اگر `step.leverageChannel === 'social_intoxication'` و `targetKnownSecrets.length === 0`: امتیاز `utilityScore` پایین است و صریح گزارش می‌دهد «حتی اگر مست شود، اطلاعی فراتر از آنچه می‌داند ندارد».
   - اگر `confabulationRisk > 60` یا هوشیاری پس از اقدام زیر `35` بیفتد: `distortionMode` روی `'confabulation'` یا `'exaggeration'` می‌رود و `reliabilityPercent` به‌شدت افت می‌کند (جواب ممکن است پر سر و صدا ولی غیرقابل استناد در جلسه باشد!).
3. **لایه ۳ — Profile, Consent & Resistance (پذیرش، مقاومت، مصونیت)**
   - گرفتن `sens = target.deepProfile.channelSensitivities[channel]`.
   - **بررسی مصونیت/معکوس شدن (مثال قاتل زنجیره‌ای):**
     اگر `sens.susceptibility <= -30`:
     - به‌جای افزایش استرس: `stress: -4`، `egoSatisfaction: +18`، `respect: -5`، `consentOutcome: 'immune_amused'`.
     - توضیح منطقی: «فشار محیطی/انزوا بر او بی‌اثر بود؛ نه تنها مضطرب نشد، بلکه به نظر می‌رسد از این نمایش احساس برتری می‌کند.»
     - احتمال `deliberate_mislead` بالا می‌رود.
   - **محاسبه شانس پذیرش (`acceptanceChance`):**
     ```text
     base = relationship.trust * 0.45
          + target.deepProfile.physicalSocial.socialOpenness * 0.25
          + sens.susceptibility * 0.35
          - relationship.suspicion * 0.35
          - target.deepProfile.physicalSocial.composure * 0.20
          - target.deepProfile.physicalSocial.currentCondition.defiance * 0.25
          - sens.resistanceThreshold * 0.25
          + (isPersistenceAttempt ? Math.min(20, step.intensity * 0.25) : 0)
     ```
   - اگر `backfireRisk` بالا و `patience < 35` → احتمال `backfired` یا `walked_out`.
   - **مثال مست کردن (`social_intoxication`):**
     - فقط اگر `accepted` یا `conditional` (یا بعد از پافشاری موفق) شد، `sobriety` بر اساس `intoxicationTolerance` پایین می‌آید.
     - اگر به آستانه ریزش زبان (`sobriety < 100 - disinhibitionLeakRate`) رسید و `targetKnownSecrets` وجود داشت: بخشی از واقعیت با `reliabilityPercent` واقعی بیرون می‌آید (نه ۱۰۰٪ معجزه‌آسا!). اگر زیادی مست شد (`sobriety < 25`)، احتمال `confabulation` و هذیان بالا می‌رود و خروجی باید راستی‌آزمایی شود.
4. **لایه ۴ — Persistence & Escalation Loop (چرخه پافشاری)**
   - اگر بازیکن روی مقاومتی قبلی دوباره اصرار کند (`attempts >= 2`):
     - `patience` و `trust` و `respect` به‌شدت افت می‌کنند، `anger` و `suspicion` بالا می‌روند.
     - دو نتیجه واقعی بسته به پروفایل:
       - تیپ `anxious_bureaucrat` / `vulnerable_witness`: یا با گریه/ترس تسلیم می‌شود (`accepted` با هزینه اعتبار بالا) یا سکوت کامل می‌کند.
       - تیپ `calculating_manipulator` / `honest_dutybound` / `paranoid_observer`: گفتگو را ترک می‌کند (`walked_out`) و در فاز ۴ گزارش شکایت به مدیر/رقیب می‌فرستد!
5. **لایه ۵ — Reliability & Distortion Tagging**
   - هر `statement` و `KnowledgeRecord` که از این گیت بیرون می‌آید دارای برچسب `reliabilityPercent` و `distortionMode` است.
   - اگر بازیکن بر پایه یک گفته «مستی با اعتبار ۲۸٪» متهم کند، `rules.ts` در اتهام‌زنی (`ACCUSE`) ریسک خطا را بالا می‌برد.

### ۳.۳. معیار پذیرش فاز ۳
- تست «بیرون بردن و مست کردن» روی ۲ شخصیت با پروفایل متفاوت (یکی مضطرب با تحمل پایین و دیگری کنترل‌گر با تحمل بالا) دو نتیجه کاملاً متفاوت در پذیرش، مقدار کاهش هوشیاری، کیفیت اطلاعات و تغییر رابطه تولید می‌کند.
- تست «پافشاری بعد از مقاومت» روی نوبت دوم/سوم منجر به تشدید خشم، کاهش صبر و در تیپ مقاوم منجر به `walked_out` می‌شود.
- تست «فشار اتاق سرد روی قاتل زنجیره‌ای (`predatory_thrillseeker`)» استرسش را **بالا نمی‌برد** و `egoSatisfaction` را افزایش می‌دهد.
- تست «مست کردن فرد بی‌اطلاع» صریح قبل یا هنگام اجرا هشدار کم‌فایده بودن (`utilityScore` پایین) می‌دهد.

### ۳.۴. روش اجرا و پیاده‌سازی دقیق انجام‌شده (ثبت‌شده پس از اتمام فاز ۳)

1. **مدل‌های داده، قطعیت‌پذیری و آماده پیامد تأخیری (`src/engine/types.ts`)**:
   - انواع `DistortionMode` (`none` | `omission` | `exaggeration` | `confabulation` | `deliberate_mislead`)، `CausalConsentOutcome` (`accepted` | `conditional` | `resisted` | `backfired` | `walked_out` | `immune_amused`) و `PendingAftermathSeed` (حاوی `triggerTurn`، `targetActorId`، `channel`، `kind`: `sober_up_reaction` | `complaint_escalation` | `rumor_spread` | `blackmail_attempt` | `regret_tipoff` و وضعیت `resolved`) تعریف شدند و فیلدهای `reliabilityPercent`، `distortionMode`، `pendingAftermathSeeds` به بیانیه‌ها، دانش و `GameSession` با سازگاری عقب‌رو اضافه شدند.
2. **گیت منطقی ۵ لایه خالص (`src/engine/causalGate.ts`)**:
   - توابع خالص `evaluateCausalGate`، `findTargetKnownSecrets`، `estimateStepDurationMinutes` و `LEVERAGE_CHANNEL_LABELS` (برچسب‌های فارسی تمیز کانال‌های اهرم) پیاده شدند:
     - **لایه ۱ (Feasibility)**: بررسی خروج از صحنه (`off_site`)، قفل امنیتی/بازداشت رسمی (`securityLevel >= 5`)، زمان باقی‌مانده سناریو بر اساس دقیقه لازم هر گام، و محدودیت دوره تاریخی (`storyYear`).
     - **لایه ۲ (Utility & Knowledge)**: ارزیابی واقعی دانش هدف از طریق `ownerIds`/`discoveredBy`/`TEAM`؛ صدور هشدار کم‌فایده‌بودن (`utilityScore` پایین) روی اهداف بی‌اطلاع در `social_intoxication` و افت شدید اعتبار با حالت `confabulation`/`exaggeration` در هوشیاری خیلی پایین یا ریسک هذیان بالا.
     - **لایه ۳ (Profile, Consent & Resistance)**: محاسبه مصونیت/معکوس شدن بر اساس `channelSensitivities` (از جمله واکنش `immune_amused` با کاهش استرس، افزایش `egoSatisfaction` و احتمال گمراه‌سازی عمدی برای تیپ `predatory_thrillseeker` زیر فشار سرد)، فرمول چندمتغیره `acceptanceChance` و آستانه ریزش زبان (`clampMetric(18 + disinhibitionLeakRate * 0.68)`).
     - **لایه ۴ (Persistence & Escalation)**: شمارش تکرار کنش روی مقاومت قبلی؛ اعمال افت شدید `patience`/`trust`/`respect`، افزایش `anger`/`suspicion`، خروج تیپ‌های مقاوم با `walked_out` و ثبت `complaint_escalation` در `pendingAftermathSeeds` برای فاز ۴.
     - **لایه ۵ (Reliability & Distortion Tagging)**: برچسب‌گذاری دقیق هر یافته/بیانیه با `reliabilityPercent` و `distortionMode` و اعمال جریمه اتهام شتاب‌زده (`ACCUSE` در `src/engine/rules.ts` و `src/engine/actionResolver.ts`) وقتی اعتبار ادعا `< 55%` و شواهد تأییدشده `< 2` باشد.
3. **اتصال به برنامه‌ریز معنایی، تجزیه‌گر دستور و موتور اجرا (`actionPlanner.ts`, `commandDecomposer.ts`, `directives.ts`, `actionResolver.ts`, `scenarios.ts`)**:
   - جلوگیری از تغییر مسیر دستورهای مست‌کردن/پافشاری توسط `action_parsing` یا Regex (`reconcileParsedIntent`، مرز واژه‌ای `بار`/`برو` و اولویت دادن به `textInferredChannel` در `mergeAiActionPlanWithFallback`).
   - به‌روزرسانی `applyCausalGateOutcome` در `actionResolver.ts` برای اعمال دقیق دلتاهای روانی/رابطه، ثبت بیانیه با برچسب اعتبار (حذف `reliabilityPercent` روی امتناع‌های خالی `0%`)، همگام‌سازی Diff مأموریت‌ها در `directives.ts` (`مأموریت #01`: `45% مقاومت / نیمه‌تمام` در نوبت ۱ → `100% نتیجه معکوس` با خروج عصبانی ویکتور مرسر در نوبت ۲) و تکمیل دانش رقیب در `scenarios.ts`/`actors.ts`/`rules.ts`.
4. **نمایش UI فارسی تمیز (`src/components/CharacterReferenceModal.tsx`, `src/components/LiveMissionBoard.tsx`)**:
   - افزودن نشانگر `data-testid="statement-reliability-badge"` (`اعتبار X%`) فقط برای اظهارات دارای بار اطلاعاتی مثبت (`reliabilityPercent > 0`) و پاکسازی متن خروجی از هرگونه enum انگلیسی خام.
5. **تست‌های یکپارچه و بررسی زنده مرورگر (`src/engine/causalGate.test.ts` + Playwright)**:
   - هر ۷ مجموعه تست (`54/54` تست موفق)، `compile_applet` و `lint_applet` بدون خطا پاس شدند و جریان ۲ نوبتی «مست‌کردن ← پافشاری ← خروج ویکتور مرسر» در مرورگر زنده (`http://localhost:3000/?autostart=1`) با صفر خطای کنسول (`Errors: 0`) تأیید و مستند شد.

---

## فاز ۴ — موتور پیامدهای تأخیری و واکنش‌های زنجیره‌ای (Delayed Aftermath & Ripple Engine)

وضعیت: `DONE (اجرا و تست‌شده)`
هدف: کارهای امروز فردا گریبانت را می‌گیرند (یا جواب می‌دهند!). وقتی فردی را مست می‌کنی، فردا که هوشیار می‌شود دیگر همان آدم دیروز نیست.

### ۴.۱. فایل‌های هدف
- فایل جدید: `src/engine/aftermathEngine.ts`
- ویرایش: `src/engine/types.ts` (افزودن `PendingAftermathItem` به `GameSession`)
- ویرایش: `src/engine/actionResolver.ts` (اجرای `tickPendingAftermaths(session)` در هر نوبت/فصل)
- ویرایش: `src/engine/aiOpponent.ts` (پخش شایعه و تغییر روابط NPC↔NPC از روی پیامدها)
- تست جدید: `src/engine/aftermath.test.ts`

### ۴.۲. مدل داده دقیق (`src/engine/types.ts`)
```ts
export interface PendingAftermathSeed {
  kind:
    | 'hangover_reckoning'      // پریدن مستی: شرمندگی/خشم/کاهش شدید اعتماد یا ترس از لو رفتن
    | 'complaint_escalation'    // شکایت رسمی به مدیر/هیئت نظارت پس از پافشاری یا فشار غیرقانونی
    | 'rumor_ripple'            // مطلع شدن همکار/رقیب از رفتار بازیکن با یک شخصیت
    | 'retaliation_plan'        // برنامه‌ریزی انتقام یا حذف شاهد توسط فرد/رقیب تحریک‌شده
    | 'delayed_regret_confess'  // پشیمانی و تماس داوطلبانه در نوبت بعد (اگر برخورد همدلانه بوده)
    | 'specialist_followup';    // گزارش تکمیلی متخصص (فاز ۵)
  delayMinutes: number;         // یا delayTurns
  targetActorId: string;
  secondaryActorIds?: string[];
  severity: number;             // 0–100
  triggerSummary: string;
  effects: {
    trustDelta?: number;
    suspicionDelta?: number;
    angerDelta?: number;
    fearDelta?: number;
    respectDelta?: number;
    sobrietyRestore?: number;
    reputationCost?: number;
  };
}

export interface PendingAftermathItem extends PendingAftermathSeed {
  id: string;
  sourceEventId: string;
  createdAtTurn: number;
  triggerAtTurn: number;
  triggerAtMinutes: number;
  resolved: boolean;
}
```

### ۴.۳. روش اجرا (گام‌به‌گام)
1. وقتی `causalGate` خروجی می‌دهد، `aftermathSeeds` به `session.pendingAftermaths` اضافه می‌شوند (مثلاً `hangover_reckoning` با تأخیر ۲ تا ۴ نوبت یا تغییر فصل).
2. در ابتدای هر نوبت در `actionResolver.ts`، تابع `tickPendingAftermaths(session)` اجرا می‌شود:
   - آیتم‌های سررسیدشده را اعمال می‌کند (مثلاً هوشیاری را به `100` برمی‌گرداند، `trust` را `-18` و `suspicion` را `+22` می‌کند و در `target.memory` ثبت می‌کند: «به یاد آورد دیشب از حالت مستی‌اش سوءاستفاده شد»).
   - یک `GameEvent` قابل‌دیدن در خط داستان می‌سازد (یا اگر رقیب متوجه شده، حرکت بعدی `aiOpponent.ts` را جهت‌دهی می‌کند).
3. **پخش موجی NPC↔NPC**: اگر `reputationSensitivity` شخصیت بالا باشد یا شاهد دیگری در صحنه بوده باشد، `rumor_ripple` رابطه سایر شخصیت‌ها با بازیکن را بدون اطلاع قبلی او تغییر می‌دهد.

### ۴.۴. معیار پذیرش فاز ۴
- پس از مست کردن یک شخصیت، در نوبت سررسید رویداد `hangover_reckoning` به‌صورت خودکار فعال می‌شود، هوشیاری برمی‌گردد و نگرش و حافظه فرد نسبت به بازیکن تغییر می‌کند.
- پافشاری و تهدید مکرر یک فرد قانون‌مند باعث تولید `complaint_escalation` و افت اعتبار اجتماعی گروه در نوبت‌های بعد می‌شود.

### ۴.۵. روش اجرا و پیاده‌سازی دقیق انجام‌شده (ثبت‌شده پس از اتمام فاز ۴)
1. **مدل داده و بازیابی ذخیره (`src/engine/types.ts` و `src/engine/storage.ts`)**:
   - نوع `PendingAftermathItem` (توسعه‌دهنده `PendingAftermathSeed` با `id`, `sourceEventId`, `actorId`, `createdAtTurn`, `createdAtMinutes`, `triggerAtTurn`, `triggerAtMinutes`, `triggerOnChapterAdvance`, `resolved`, `resolvedAtTurn`, `resolutionNote`) تعریف و رویداد `'AFTERMATH_EVENT'` به `GameEvent['eventType']` اضافه شد.
   - فیلد `pendingAftermaths?: PendingAftermathItem[]` به `GameSession` افزوده شد و در `normalizeLoadedSession` (در `storage.ts`) برای ذخیره‌های قدیمی به‌صورت ایمن مقداردهی می‌شود.
2. **موتور خالص پیامدهای تأخیری و موج شایعه (`src/engine/aftermathEngine.ts`)**:
   - `computeDelayTurnsForSeed` و `enqueueAftermathSeeds`: بذرهای `aftermathSeeds` را با تأخیر منطقی ۲ تا ۳ نوبت (یا زمان دقیق دقیقه‌ای / تغییر فصل) زمان‌بندی و تجمیع می‌کنند تا موارد مشابه روی یک فرد به‌جای تکرار بی‌مورد، تشدید شوند.
   - `tickPendingAftermaths`: در هر نوبت آیتم‌های سررسیدشده (از نظر نوبت، زمان بازی یا جهش فصل) را اجرا می‌کند:
     - `hangover_reckoning`: پس از ۲–۳ نوبت یا تغییر فصل، `sobriety` را به `100` برمی‌گرداند، `trust` را کاهش و `suspicion`/`anger`/`defiance` را افزایش می‌دهد، وضعیت خلقی را به `ANGRY`/`DEFENSIVE` تغییر می‌دهد، خاطره مستی/سوءاستفاده را در `actor.memory` ثبت می‌کند و رویداد `AFTERMATH_EVENT` می‌سازد.
     - `complaint_escalation`: هزینه `social_political` (`reputationCost`) کسر می‌کند، جو عمومی و نگرش مدیران و همکاران را متشنج می‌کند و اثر خود را در خط داستان ثبت می‌کند.
     - `delayed_regret_confess`, `retaliation_plan`, `rumor_ripple`: به‌ترتیب همکاری/پشیمانی داوطلبانه، تحریک/برنامه‌ریزی انتقام رقیب، و پخش شایعه بین شخصیت‌ها را اعمال می‌کنند (`specialist_followup` نیز تا زمان پیاده‌سازی فاز ۵ به‌صورت ایمن مدیریت شده است).
   - `propagateNpcRumorRipple`: در صورت بالا بودن `reputationSensitivity` هدف یا وجود شاهدان هم‌صحنه، روابط NPC↔بازیکن و روابط NPC↔NPC را به‌صورت موجی تغییر می‌دهد و در حافظه شاهدان ثبت می‌کند.
3. **اتصال به دروازه علّی، حلقه نوبت و حریف هوش مصنوعی (`src/engine/causalGate.ts`, `src/engine/actionResolver.ts`, `src/engine/aiOpponent.ts`)**:
   - `causalGate.ts` علاوه بر ترک جلسه و پافشاری، برای مستی مشروط، هم‌صحنه بودن شاهدان (`rumor_ripple`) و همدلی مرزی با رازهای پنهان (`delayed_regret_confess`) نیز بذرهای تأخیری صادر می‌کند.
   - `actionResolver.ts` تغییر فصل را در طول نوبت ردیابی کرده و در گام ۱۲ (پیش از موتور خیانت و نوبت حریف AI) تابع `tickPendingAftermaths` را اجرا می‌کند.
   - `aiOpponent.ts` در گام `2b` پیامدهای تازه‌حل‌شده (`hangover_reckoning`، `complaint_escalation`، `retaliation_plan`) را بدون افشای Canon رصد می‌کند و بسته به هم‌مکانی یا فشار سیاسی، اقدام `NEGOTIATE` یا `REQUEST_APPROVAL` را انتخاب می‌کند.
4. **نمایش رابط کاربری فارسی (`src/components/StoryPanel.tsx`)**:
   - رویداد `AFTERMATH_EVENT` با برچسب `'پیامد تأخیری'`، کادر هشدار کهربایی (`border-[var(--warning)]`)، لحن خنثی `'گزارش میدانی:'` و نشانگر دقیق `'بازتاب منفی'` یا `'همکاری داوطلبانه'` رندر می‌شود.
5. **راستی‌آزمایی و تست‌ها (`src/engine/aftermath.test.ts`)**:
   - ۳ تست واحد اختصاصی برای پریدن مستی، شکایت رسمی + موج شایعه NPC + واکنش حریف AI و جهش فصل + پشیمانی داوطلبانه نوشته شد؛ تمامی **۵۷/۵۷ تست**، `compile_applet`، `lint_applet` و بررسی زنده مرورگر (۴ نوبت متوالی با `0` خطای کنسول) با موفقیت پاس شدند.

---

## فاز ۵ — ساخت پویای شخصیت‌ها و متخصص‌های جدید (Dynamic Entity Spawning)

وضعیت: `DONE (اجرا و تست‌شده)`
هدف: وقتی بازیکن می‌گوید «یک روانشناس جنایی بیاور»، «یک قفل‌ساز قدیمی خبر کن»، یا «با ساقی بار صحبت کن»، سیستم یک **شخصیت زنده و واقعی** به جهان بازی اضافه می‌کند — نه یک جمله تزئینی.

### ۵.۱. فایل‌های هدف
- فایل جدید: `src/engine/entitySpawner.ts`
- ویرایش: `src/engine/types.ts` (افزودن `isDynamicallySpawned` و `expertiseProfile` به `ActorState`)
- ویرایش: `src/engine/actionResolver.ts` (اتصال `actionType === 'recruit_specialist'` و شخصیت‌های نام‌برده‌شدهٔ جدید)
- ویرایش: `src/engine/knowledge.ts` (کشف خودکار در `CharacterRosterBox` و `getVisibleActorsForPlayer`)
- ویرایش: `src/engine/aiOpponent.ts` (امکان گزارش‌دهی مستقل متخصص در نوبت‌های بعد)
- تست جدید: `src/engine/entitySpawner.test.ts`

### ۵.۲. مدل داده دقیق
```ts
export interface SpecialistExpertise {
  domain:
    | 'criminal_psychology'
    | 'locksmith_forensics'
    | 'digital_logs'
    | 'financial_audit'
    | 'legal_counsel'
    | 'medical_toxicology'
    | 'street_informant'
    | 'custom';
  domainLabel: string;
  skillLevel: number;        // 40–95 (احتمال خطا در تشخیص وجود دارد!)
  biasNote?: string;         // مثلاً محتاط، بدبین، پول‌محور
  feeBudgetCost: number;
  feeReputationCost: number;
  activeUntilTurn?: number;  // ممکن است زمان حضورش محدود باشد
}
```
روی `ActorState`: افزودن `isDynamicallySpawned?: boolean;` و `expertise?: SpecialistExpertise;`

### ۵.۳. روش اجرا (گام‌به‌گام)
1. **بررسی امکان‌سنجی استخدام/دعوت:** تطبیق با `storyYear` (مثلاً در سال ۱۹۸۲ متخصص لاگ دیجیتال وجود ندارد)، بودجه آزاد گروه، و اعتبار اجتماعی.
2. **ساخت نام و هویت منحصربه‌فرد و منطبق با زبان بازی:** بانک نام‌های انگلیسی با نگارش فارسی (همگام با قاعده فعلی پروژه) بدون تکرار نام‌های موجود.
3. **ساخت کامل `ActorState` + `CharacterDeepProfile` + `RelationshipRecord` اولیه:**
   - به `session.actors` اضافه می‌شود، `discoveredByPlayer: true` و `discoveredAtTurn: session.turn` می‌گیرد تا بلافاصله در باکس «اسامی شخصیت‌ها» ظاهر شود.
   - یک `specialist_followup` در `pendingAftermaths` ثبت می‌شود تا اگر کارش زمان ببرد، ۱–۲ نوبت بعد **گزارش مستقل خودش را** (مبتنی بر شواهد واقعی و با لحاظ `skillLevel` و احتمال خطای انسانی!) تحویل دهد.
4. **گزارش روانشناس واقعی:** وقتی روانشناس اضافه شد، تمام بررسی‌های رفتاری بعدی را **همین شخصیت واقعی** بر اساس `target.deepProfile` واقعی (با احتمال خطای متناسب با `100 - skillLevel`) انجام می‌دهد؛ حتی اگر مظنون یک قاتل حرفه‌ای باشد ممکن است روانشناسِ کم‌تجربه فریب بخورد و روانشناسِ زبده تناقض را بگیرد!

### ۵.۴. معیار پذیرش فاز ۵
- گفتن «یک روانشناس بیاور تا افراد را بررسی کند» یک شخصیت جدید با نام مشخص، نقش، مهارت و پروفایل کامل به لیست شخصیت‌ها اضافه می‌کند و هزینه واقعی از بودجه کم می‌شود.
- همان روانشناس در همان نوبت یا نوبت‌های بعد گزارش مرتبط با تیپ واقعی افراد می‌دهد و قابل کلیک/مشاهده در `CharacterReferenceModal` است.
- اگر بازیکن از روانشناس در یک سناریوی ۱۹۸۲ ابزار دیجیتال بخواهد، گیت `temporal_era` رد می‌کند.

### ۵.۵. روش اجرا و پیاده‌سازی دقیق انجام‌شده (ثبت‌شده پس از اتمام فاز ۵ + ممیزی فاز ۱ تا ۴)
1. **مدل داده (`src/engine/types.ts`)**:
   - افزودن `SpecialistDomain` (۸ حوزه: `criminal_psychology`، `locksmith_forensics`، `digital_logs`، `financial_audit`، `legal_counsel`، `medical_toxicology`، `street_informant`، `custom`) و `SpecialistExpertise`.
   - افزودن فیلدهای اختیاری `isDynamicallySpawned?` و `expertise?` روی `ActorState` و `specialistActorId?`/`subjectActorId?` روی `PendingAftermathSeed` (سازگار با ذخیره‌های قدیمی).
2. **موتور ساخت پویای متخصص (`src/engine/entitySpawner.ts`)**:
   - پیاده‌سازی `SPECIALIST_DOMAIN_SPECS`، `inferSpecialistDomain`، `checkSpecialistSpawnFeasibility`، `spawnOrReuseSpecialist`، `generateSpecialistReport` و `buildSpecialistFollowupSeed`.
   - استفاده از بانک نام‌های انگلیسی با نگارش فارسی بدون تکرار (مثل `دکتر نیتن هریس`، `هنری وارد`، `ایتن پارک`، `نیک مورگان`)، کسر واقعی بودجه/اعتبار اجتماعی، جلوگیری از کلون‌سازی با استفاده مجدد از متخصص فعال هم‌حوزه، و کنترل `temporal_era` (مانند مسدودسازی `digital_logs` در سال ۱۹۸۲).
   - کالیبره‌سازی `deepProfile` متخصص‌های تازه اضافه‌شده: الگوی `honest_dutybound` با سبک بیان `formal` و خونسردی بالا (و `pragmatic_opportunist` / `guarded` برای `street_informant`) به‌جای برچسب نامتناسب `vulnerable_witness`.
   - لحاظ خطای انسانی بر اساس `skillLevel` (روانشناس کم‌مهارت ممکن است الگوی `predatory_thrillseeker` را تشخیص ندهد، روانشناس زبده تناقض را ثبت می‌کند) و پرهیز از تولید Canon جعلی.
3. **اتصال به برنامه‌ریز، موتور تصمیم و پیامدها**:
   - `actionPlanner.ts`: پوشش کامل همه ۸ حوزه تخصصی در `detectSpecialistRole`.
   - `commandDecomposer.ts`: هدایت درست درخواست‌های مستقل دعوت متخصص به `CUSTOM` در `reconcileParsedIntent` (با حفظ مسیر `SUMMON_ACTOR` برای احضار افراد موجود).
   - `actionResolver.ts`: تابع یکپارچه `executeSpecialistRecruitmentStep` جایگزین بخش‌های ثابت قبلی `psychologist_eval` و `SUMMON_ACTOR` شد.
   - `aftermathEngine.ts`: اتصال واقعی `generateSpecialistReport` در `specialist_followup` با نشانگر `aiProviderUsed: 'specialist_report'` و جایگزینی enum انگلیسی خام در `historyNotes` با برچسب‌های فارسی `AFTERMATH_KIND_LABELS`.
   - `aiOpponent.ts`: پشتیبانی از گزارش‌دهی مستقل متخصصان پویا بر اساس حوزه تخصصی در `chooseAutonomousNpcActions`.
4. **نمایش رابط کاربری فارسی (`CharacterRosterBox.tsx`، `CharacterReferenceModal.tsx`، `StoryPanel.tsx`)**:
   - نشانگر `متخصص` / `منبع` در فهرست شخصیت‌ها، کارت جزئیات تخصص (`domainLabel`، `skillLevel%`، `biasNote`، `reportsDelivered`، `activeUntilTurn`) در مودال پرونده، و برچسب دقیق `'گزارش متخصص'` برای رویدادهای `specialist_followup` به‌جای `'همکاری داوطلبانه'`.
5. **ممیزی فاز ۱ تا ۴ و رفع موارد جزئی**:
   - وضعیت کلی فازهای ۱ تا ۴ سالم و متصل تأیید شد؛ ۳ شکاف کوچک (نشت enum انگلیسی خام در تاریخچه پیامد `aftermathEngine.ts`، stubهای ثابت قدیمی در `actionResolver.ts` برای `psychologist_eval`/`SUMMON_ACTOR`، و برچسب نادرست `همکاری داوطلبانه` برای گزارش متخصص در `StoryPanel.tsx`) به همراه اصلاح تیپ شخصیتی متخصص‌های تازه اضافه‌شده برطرف شدند.
6. **راستی‌آزمایی و تست‌ها (`src/engine/entitySpawner.test.ts`)**:
   - ۵ تست واحد جدید (تولید واقعی و کسر بودجه، عدم کلون‌سازی و ساخت متخصص دوم، گزارش تأخیری + خطای انسانی مبتنی بر مهارت، مسدودسازی تاریخی ۱۹۸۲، و سازگاری ذخیره‌های قدیمی) اضافه شد؛ تمامی **۶۲/۶۲ تست**، `compile_applet`، `lint_applet` و بررسی زنده مرورگر (۲ نوبت کامل با `gemini-3.5-flash-lite`، اسکرین‌شات مودال و پیامد تأخیری، و `0` خطای کنسول) با موفقیت پاس شدند.

---

## فاز ۶ — گراف حقیقت مرکزی و حلقه گسترش آزاد داستان (Truth-Graph Emergent Resolver)

وضعیت: `DONE (اجرا و تست‌شده)`
هدف: هر سناریو فقط یک **هسته حقیقت (Truth Graph)** کوچک دارد؛ اما هر مسیر خلاقانه بازیکن (قانونی، روانی، غیرقانونی، فریب، همکاری با رقیب، فشار اجتماعی، ترکیب چند متخصص) بر اساس همان هسته به شکل منطقی گسترش پیدا می‌کند و **راه‌حل‌های نامحدود و قابل‌دفاع** می‌سازد.

### ۶.۱. فایل‌های هدف
- فایل جدید: `src/engine/truthGraph.ts`
- ویرایش: `src/engine/types.ts` (افزودن `CanonTruthNode` و `TruthGraphEdge` و `HypothesisEvaluation`)
- ویرایش: `src/engine/validator.ts` (تضمین انسجام گراف حقیقت هر سناریو)
- ویرایش: `src/engine/actionResolver.ts` (جایگزینی چک‌های ثابت `ACCUSE` با ارزیابی مبتنی بر گراف حقیقت)
- ویرایش: `src/server/aiCore.ts` (نقش `grounded_narrator` که فقط بر پایه نتیجه قطعی گراف + گیت علّی روایت می‌نویسد)
- تست جدید: `src/engine/truthGraph.test.ts` (اثبات حل شدن یک پرونده از حداقل ۴ مسیر کاملاً متفاوت بدون اسکریپت اضافه)

### ۶.۲. مدل داده دقیق (`src/engine/types.ts`)
```ts
export interface CanonTruthNode {
  id: string;
  statement: string;
  category: 'culprit' | 'method' | 'motive' | 'timeline' | 'accomplice' | 'tool' | 'alibi';
  requiredWeightToProve: number; // وزن اثبات لازم برای پذیرش در دادگاه/هیئت نظارت
  /** راه‌های معتبر (نه منحصر به فرد!) برای کشف یا تأیید این حقیقت */
  discoverableBy: Array<'physical_evidence' | 'digital_log' | 'witness_testimony' | 'interrogation_slip' | 'specialist_report' | 'social_extraction' | 'rival_leak'>;
}

export interface ProvenClaimLink {
  truthNodeId: string;
  sourceKind: 'evidence' | 'statement' | 'knowledge' | 'specialist_report';
  sourceId: string;
  reliabilityPercent: number;
  discoveredAtTurn: number;
  discoveredVia: string;          // مثلاً «استخراج غیررسمی در حالت مستی — راستی‌آزمایی‌شده با گزارش قفل‌ساز»
}
```

### ۶.۳. روش اجرا (گام‌به‌گام)
1. **تبدیل `canon` موجود در سناریوها به گراف حقیقت:** بدون تغییر در حجم داستان سناریو، هر حقیقت کلیدی (`culprit`, `method`, `motive`, `timeline`) یک `CanonTruthNode` با وزن اثبات می‌گیرد.
2. **امتیاردهی اثبات بر اساس کیفیت و تنوع مدارک (نه صرفاً تعداد!):**
   - هر مدرک، شهادت، گزارش متخصص، یا لغزش کلامی که با `truthNodeId` مرتبط شود، بر اساس `reliabilityPercent` خودش به وزن اثبات اضافه می‌کند.
   - یک گفته از حالت مستی (اعتبار `30%`) به تنهایی پرونده را نمی‌بندد، اما وقتی با یک مدرک فیزیکی (`90%`) یا گفته یک متخصص (`80%`) جفت شود، گراف حقیقت آن را **به‌صورت منطقی معتبر** اعلام می‌کند!
3. **مسیرهای پایان داستانی پویا:** بازیکن می‌تواند پرونده را از مسیر قانونی، معامله با رقیب، افشای عمومی، یا اعتراف‌گیری روانی ببندد؛ موتور بر اساس *چگونگی* جمع‌آوری مدارک (مثلاً روش غیرقانونی مثل مست کردن، فشار بیش از حد، یا کار حرفه‌ای و تمیز) نوع پایان (`victory` تمیز، `partial` پرحاشیه، `failure` به دلیل مدرک ضعیف، یا `twist`) و تبعاتش را محاسبه می‌کند.
4. **اتصال روایتگر ضداسپویل (`grounded_narrator`):** متن نهایی هر نوبت با فهرست دقیق `factsAllowed`, `forbiddenSpoilers`, `causalReasoning`, `reliabilityTags` و `moodDeltas` تولید می‌شود تا روایت هم سینمایی باشد و هم هیچ‌وقت با منطق موتور تناقض نداشته باشد.

### ۶.۴. معیار پذیرش فاز ۶
- یک سناریوی واحد (`case_archive_7`) بدون اضافه کردن حتی یک خط دیالوگ اسکریپت‌شده، از ۴ مسیر کاملاً متفاوت به پایان منطقی می‌رسد:
  1. مسیر فنی (قفل‌ساز + لاگ دوربین + شواهد فیزیکی)
  2. مسیر روانی-متخصصانه (استخدام روانشناس + بازجویی هدفمند + فشار روی نقاط ضعف)
  3. مسیر اجتماعی-غیررسمی (بیرون بردن/کسب اعتماد یا مست کردن + راستی‌آزمایی پیامدهای روز بعد)
  4. مسیر معامله و فشار بیرونی (استفاده از رقیب یا مقام بالاتر با هزینه اعتبار)
- یک اتهام بر پایه گفته مستی کم‌اعتبار رد/تضعیف می‌شود و اعتبار بازیکن را کم می‌کند.

### ۶.۵. روش اجرا و پیاده‌سازی دقیق انجام‌شده (ثبت‌شده پس از اتمام فاز ۶)
1. **مدل داده گراف حقیقت (`src/engine/types.ts`)**:
   - افزودن `TruthNodeCategory`، `TruthDiscoveryChannel`، `CanonTruthNode`، `TruthGraphEdge`، `ProvenClaimLink`، `ResolutionPathStyle`، `HypothesisEvaluation` و `GroundedNarratorPacket`.
   - افزودن نقش `grounded_narrator` به `AIRole` و فیلدهای اختیاری `truthNodes?`، `truthEdges?`، `provenClaimLinks?`، `lastHypothesisEvaluation?` و `resolutionStyle?` روی `GameSession` / `ScenarioBlueprint`.
2. **موتور مرکزی گراف حقیقت (`src/engine/truthGraph.ts`)**:
   - `buildTruthGraphFromCanon`: تبدیل `canon` موجود به گره‌های حقیقت و یال‌های پشتیبان/توضیح‌دهنده با حذف `false_lead` از اثبات مثبت.
   - `collectProvenClaimLinks` و `evaluateHypothesis`: امتیازدهی وزن‌دار بر اساس `reliabilityPercent`، تنوع کانال‌های مستقل (`physical_evidence`، `digital_log`، `witness_testimony`، `interrogation_slip`، `specialist_report`، `social_extraction`، `rival_leak`)، پاداش تطبیق چندکانالی و رد اتهام‌های متکی بر گفته‌های کم‌اعتبار (`weak_unreliable` با جریمه `-12`).
   - `inferResolutionPathStyle`: شناسایی خودکار مسیر حل پرونده (`technical`، `psychological`، `social_informal`، `rival_deal`، `hybrid`) و محاسبه `ethicsPenalty` برای انتخاب پایان داستانی متناسب (`victory`، `partial`، `twist` یا `failure`).
   - `buildGroundedNarratorPacket`: ساخت بسته ضداسپویل با `factsAllowed`، `forbiddenSpoilers`، `causalReasoning`، `reliabilityTags`، `moodDeltas` و `proofSummary`.
3. **اتصال به موتور بازی، اعتبارسنجی، روایتگر و رابط کاربری**:
   - `validator.ts`: افزودن بررسی `truth_graph_coherence` برای تضمین انسجام گره‌ها و یال‌ها.
   - `actionResolver.ts`: راه‌اندازی گراف حقیقت در `createSessionFromScenario`، جایگزینی منطق ثابت `ACCUSE` با `evaluateHypothesis`، و انتخاب نوع پایان از `endingKindSuggestion`.
   - `storage.ts`: هیدرات‌سازی خودکار گراف حقیقت هنگام بارگذاری ذخیره‌های قدیمی.
   - `server/aiCore.ts`، `App.tsx` و `AISettingsPanel.tsx`: مسیریابی و الزام روایت مستند `grounded_narrator` بر پایه بسته ضداسپویل.
   - `EndingModal.tsx`: نمایش خلاصه مسیر حل پرونده، وزن اثبات، کانال‌های راستی‌آزمایی‌شده و جریمه روش‌های پرریسک در صفحه پایان سناریو.
4. **راستی‌آزمایی و تست‌ها (`src/engine/truthGraph.test.ts`)**:
   - اثبات حل شدن `case_archive_7` از ۴ مسیر کاملاً متفاوت (فنی، روانی-متخصصانه، اجتماعی-غیررسمی با رد اتهام مستی تنها و پذیرش پس از راستی‌آزمایی، و معامله با رقیب با پایان `twist`) بدون هیچ دیالوگ اسکریپت‌شده جدید، به همراه ایزوله‌سازی اسپویل `grounded_narrator` و سازگاری ذخیره‌های قدیمی.
   - تمامی **۶۵/۶۵ تست**، `compile_applet`، `lint_applet` (`tsc --noEmit`) و بررسی زنده مرورگر (دسکتاپ `1440×900` و موبایل `390×844` با `0` خطای کنسول و `0` سرریز افقی) با موفقیت پاس شدند.

---

## ترتیب دقیق اجرا و وابستگی فازها

```text
فاز ۱ (پروفایل روانی کامل)
   └──► فاز ۲ (تجزیه‌گر معنایی + درصد پیشرفت + Diff رنگی)
           └──► فاز ۳ (گیت منطقی ۵لایه: امکان، سودمندی، مقاومت، پافشاری، اعتبار)
                   ├──► فاز ۴ (پیامدهای تأخیری: خماری فردا، شکایت، موج NPC↔NPC)
                   └──► فاز ۵ (ساخت پویای متخصص/شخصیت جدید مثل روانشناس)
                           └──► فاز ۶ (گراف حقیقت مرکزی و پایان‌های چندمسیره)
```

### قاعده کیفی پس از پایان هر فاز
1. اجرای کامل تست‌های `node:test` (فاز جدید + تمام تست‌های قبلی بدون رگرسیون).
2. اجرای هم‌زمان `compile_applet` و `lint_applet` (`tsc --noEmit`).
3. راستی‌آزمایی در مرورگر واقعی (دسکتاپ و موبایل) با بررسی خطای کنسول صفر.
4. به‌روزرسانی وضعیت همان فاز در همین فایل از `PLANNED` به `DONE`.
