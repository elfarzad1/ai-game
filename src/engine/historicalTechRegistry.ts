export type TechCategory =
  | 'surveillance'
  | 'communication'
  | 'forensics'
  | 'computing'
  | 'transport'
  | 'infrastructure'
  | 'scifi';

export type TechPrevalence =
  | 'absent'
  | 'experimental'
  | 'rare'
  | 'common'
  | 'ubiquitous';

export type TechRegionScope = 'global' | 'urban_developed' | 'specialized_labs';
export type StoryRegionProfile = 'global' | 'urban_developed' | 'remote_rural' | 'frontier_isolated';

export interface HistoricalTechEntry {
  id: string;
  label: string;
  category: TechCategory;
  inventionYear: number;
  experimentalStartYear?: number;
  commercialYear: number;
  prevalenceByEra: Array<{
    fromYear: number;
    toYear: number;
    prevalence: TechPrevalence;
  }>;
  regionalAvailability: TechRegionScope;
  pattern: RegExp;
  alternativeHint: string;
}

export interface HistoricalTechBlockedMatch {
  entry: HistoricalTechEntry;
  matchedToken: string;
  prevalence: TechPrevalence;
  reason: string;
}

export interface HistoricalTechCheckResult {
  ok: boolean;
  storyYear: number;
  region?: StoryRegionProfile;
  blockedTechs: HistoricalTechBlockedMatch[];
  warnings: Array<{
    entry: HistoricalTechEntry;
    prevalence: TechPrevalence;
    message: string;
  }>;
  ignoredNegatedTokens?: string[];
  summaryReason?: string;
}

export const HISTORICAL_TECH_REGISTRY: HistoricalTechEntry[] = [
  {
    id: 'telegraph_early',
    label: 'تلگراف و نامه‌رسانی رسمی',
    category: 'communication',
    inventionYear: 1837,
    experimentalStartYear: 1837,
    commercialYear: 1850,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1836, prevalence: 'absent' },
      { fromYear: 1837, toYear: 1849, prevalence: 'experimental' },
      { fromYear: 1850, toYear: 1960, prevalence: 'common' },
      { fromYear: 1961, toYear: 2099, prevalence: 'rare' },
    ],
    regionalAvailability: 'global',
    pattern: /تلگراف|مورس|telegraph/i,
    alternativeHint: 'پیک سریع، نامه رسمی یا تلگراف محلی',
  },
  {
    id: 'telephone_landline',
    label: 'تلفن ثابت و سیم‌کشی مخابراتی',
    category: 'communication',
    inventionYear: 1876,
    experimentalStartYear: 1876,
    commercialYear: 1900,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1875, prevalence: 'absent' },
      { fromYear: 1876, toYear: 1899, prevalence: 'experimental' },
      { fromYear: 1900, toYear: 1930, prevalence: 'rare' },
      { fromYear: 1931, toYear: 2020, prevalence: 'ubiquitous' },
      { fromYear: 2021, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /(?<!موبایل\s)(?:تلفن\s*ثابت|تماس\s*تلفنی|شماره‌گیری\s*تلفن|تلفن|telephone)/i,
    alternativeHint: 'نامه مکتوب، تلگراف یا اعزام حضوری مأمور',
  },
  {
    id: 'film_camera_analog',
    label: 'عکاسی نگاتیو و دوربین فیلم‌برداری آنالوگ',
    category: 'surveillance',
    inventionYear: 1888,
    experimentalStartYear: 1888,
    commercialYear: 1900,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1887, prevalence: 'absent' },
      { fromYear: 1888, toYear: 1899, prevalence: 'experimental' },
      { fromYear: 1900, toYear: 1939, prevalence: 'rare' },
      { fromYear: 1940, toYear: 2005, prevalence: 'common' },
      { fromYear: 2006, toYear: 2099, prevalence: 'rare' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /دوربین\s*عکاسی|نگاتیو|فیلم\s*آنالوگ|تاریک‌خانه/i,
    alternativeHint: 'طراحی صحنه، شهادت ناظر و ثبت مشاهدات عینی',
  },
  {
    id: 'fingerprint_forensics',
    label: 'انگشت‌نگاری کلاسیک و بررسی فیزیکی اثر',
    category: 'forensics',
    inventionYear: 1892,
    experimentalStartYear: 1892,
    commercialYear: 1905,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1891, prevalence: 'absent' },
      { fromYear: 1892, toYear: 1904, prevalence: 'experimental' },
      { fromYear: 1905, toYear: 1919, prevalence: 'rare' },
      { fromYear: 1920, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'specialized_labs',
    pattern: /انگشت‌نگاری|انگشت\s*نگاری|اثر\s*انگشت|fingerprint/i,
    alternativeHint: 'ردپا، بررسی قفل، جای دست یا آثار فیزیکی عمارت',
  },
  {
    id: 'electricity_grid',
    label: 'شبکه برق شهری',
    category: 'infrastructure',
    inventionYear: 1882,
    experimentalStartYear: 1882,
    commercialYear: 1900,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1881, prevalence: 'absent' },
      { fromYear: 1882, toYear: 1899, prevalence: 'experimental' },
      { fromYear: 1900, toYear: 1925, prevalence: 'rare' },
      { fromYear: 1926, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /برق\s*شهری|شبکه\s*برق/i,
    alternativeHint: 'چراغ نفتی، شمع یا فانوس',
  },
  {
    id: 'automobile',
    label: 'خودرو و اتومبیل',
    category: 'transport',
    inventionYear: 1886,
    experimentalStartYear: 1886,
    commercialYear: 1908,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1885, prevalence: 'absent' },
      { fromYear: 1886, toYear: 1907, prevalence: 'experimental' },
      { fromYear: 1908, toYear: 1929, prevalence: 'rare' },
      { fromYear: 1930, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /خودرو|اتومبیل/i,
    alternativeHint: 'کالسکه، اسب یا حرکت پیاده',
  },
  {
    id: 'motorcycle',
    label: 'موتورسیکلت',
    category: 'transport',
    inventionYear: 1885,
    experimentalStartYear: 1885,
    commercialYear: 1910,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1884, prevalence: 'absent' },
      { fromYear: 1885, toYear: 1909, prevalence: 'experimental' },
      { fromYear: 1910, toYear: 1939, prevalence: 'rare' },
      { fromYear: 1940, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /موتورسیکلت/i,
    alternativeHint: 'دوچرخه یا اسب',
  },
  {
    id: 'airplane',
    label: 'هواپیما و ترابری هوایی',
    category: 'transport',
    inventionYear: 1903,
    experimentalStartYear: 1903,
    commercialYear: 1925,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1902, prevalence: 'absent' },
      { fromYear: 1903, toYear: 1924, prevalence: 'experimental' },
      { fromYear: 1925, toYear: 1949, prevalence: 'rare' },
      { fromYear: 1950, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /هواپیما/i,
    alternativeHint: 'قطار، کشتی یا کالسکه',
  },
  {
    id: 'radio_walkie',
    label: 'بی‌سیم و ارتباط رادیویی محلی',
    category: 'communication',
    inventionYear: 1920,
    experimentalStartYear: 1920,
    commercialYear: 1940,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1919, prevalence: 'absent' },
      { fromYear: 1920, toYear: 1939, prevalence: 'experimental' },
      { fromYear: 1940, toYear: 1949, prevalence: 'rare' },
      { fromYear: 1950, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'global',
    pattern: /بی‌سیم|بی\s*سیم|رادیو\s*پلیسی|walkie/i,
    alternativeHint: 'پیک حضوری یا خط تلفن ثابت',
  },
  {
    id: 'early_computer',
    label: 'رایانه سازمانی اولیه',
    category: 'computing',
    inventionYear: 1945,
    experimentalStartYear: 1945,
    commercialYear: 1965,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1944, prevalence: 'absent' },
      { fromYear: 1945, toYear: 1964, prevalence: 'experimental' },
      { fromYear: 1965, toYear: 1984, prevalence: 'rare' },
      { fromYear: 1985, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'specialized_labs',
    pattern: /رایانه/i,
    alternativeHint: 'دفاتر بایگانی کاغذی و ماشین‌حساب مکانیکی',
  },
  {
    id: 'fax_machine',
    label: 'دستگاه فکس و دورنگار',
    category: 'communication',
    inventionYear: 1964,
    experimentalStartYear: 1964,
    commercialYear: 1978,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1963, prevalence: 'absent' },
      { fromYear: 1964, toYear: 1977, prevalence: 'experimental' },
      { fromYear: 1978, toYear: 2005, prevalence: 'common' },
      { fromYear: 2006, toYear: 2099, prevalence: 'rare' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /فکس|دورنگار|fax/i,
    alternativeHint: 'تلگراف، پست رسمی یا پیک',
  },
  {
    id: 'dna_forensics',
    label: 'آزمایش ژنتیکی DNA',
    category: 'forensics',
    inventionYear: 1984,
    experimentalStartYear: 1984,
    commercialYear: 1986,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1983, prevalence: 'absent' },
      { fromYear: 1984, toYear: 1985, prevalence: 'experimental' },
      { fromYear: 1986, toYear: 1995, prevalence: 'rare' },
      { fromYear: 1996, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'specialized_labs',
    pattern: /دی‌ان‌ای|دی\s*ان\s*ای|آزمایش\s*ژنتیک|dna/i,
    alternativeHint: 'آزمایش گروه خونی، اثر انگشت یا سم‌شناسی کلاسیک',
  },
  {
    id: 'cctv_surveillance',
    label: 'دوربین مداربسته دیجیتال / شبکه نظارت تصویری',
    category: 'surveillance',
    inventionYear: 1975,
    experimentalStartYear: 1975,
    commercialYear: 1990,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1974, prevalence: 'absent' },
      { fromYear: 1975, toYear: 1989, prevalence: 'experimental' },
      { fromYear: 1990, toYear: 2005, prevalence: 'common' },
      { fromYear: 2006, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /دوربین\s*مداربسته|دوربین\s*نظارتی|مداربسته|سی‌سی‌تی‌وی|دوربین\s*دیجیتال|cctv/i,
    alternativeHint: 'دفتر ثبت ورود و خروج، اظهارات نگهبان و بررسی آثار فیزیکی',
  },
  {
    id: 'digital_computing_logs',
    label: 'کامپیوتر شبکه‌ای، سرور و لاگ دیجیتال',
    category: 'computing',
    inventionYear: 1978,
    experimentalStartYear: 1978,
    commercialYear: 1990,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1977, prevalence: 'absent' },
      { fromYear: 1978, toYear: 1989, prevalence: 'experimental' },
      { fromYear: 1990, toYear: 2002, prevalence: 'common' },
      { fromYear: 2003, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /کامپیوتر\s*شخصی|کامپیوتر|لاگ\s*دیجیتال|سرور\s*دیجیتال|سرور|هارد\s*دیسک|فلش|مموری|دیتابیس|database|terminal\s*log/i,
    alternativeHint: 'دفاتر بایگانی کاغذی، زونکن‌ها و کارت‌های ثبت دستی',
  },
  {
    id: 'mobile_cellular',
    label: 'تلفن همراه و پیامک SMS',
    category: 'communication',
    inventionYear: 1983,
    experimentalStartYear: 1983,
    commercialYear: 1990,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1982, prevalence: 'absent' },
      { fromYear: 1983, toYear: 1989, prevalence: 'experimental' },
      { fromYear: 1990, toYear: 1999, prevalence: 'rare' },
      { fromYear: 2000, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /موبایل|تلفن\s*همراه|اس‌ام‌اس|اس\s*ام\s*اس|پیامک|sms|cellphone/i,
    alternativeHint: 'تلفن ثابت، دفتر تلفن یا گفتگوی رو در رو',
  },
  {
    id: 'internet_digital',
    label: 'اینترنت، ایمیل و ارتباط شبکه‌ای برخط',
    category: 'computing',
    inventionYear: 1983,
    experimentalStartYear: 1983,
    commercialYear: 1993,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1982, prevalence: 'absent' },
      { fromYear: 1983, toYear: 1992, prevalence: 'experimental' },
      { fromYear: 1993, toYear: 1995, prevalence: 'rare' },
      { fromYear: 1996, toYear: 2005, prevalence: 'common' },
      { fromYear: 2006, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /اینترنت|ایمیل|تبلت|سیم‌کارت|وای‌فای|وای\s*فای|wifi|internet|email/i,
    alternativeHint: 'اسناد چاپی، فکس، پست یا آرشیو کاغذی',
  },
  {
    id: 'gps_satellite',
    label: 'ردیابی ماهواره‌ای GPS',
    category: 'surveillance',
    inventionYear: 1978,
    experimentalStartYear: 1978,
    commercialYear: 1995,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1977, prevalence: 'absent' },
      { fromYear: 1978, toYear: 1994, prevalence: 'experimental' },
      { fromYear: 1995, toYear: 2005, prevalence: 'rare' },
      { fromYear: 2006, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'global',
    pattern: /جی‌پی‌اس|جی\s*پی\s*اس|موقعیت‌یاب\s*ماهواره‌ای|gps/i,
    alternativeHint: 'ردیابی مسیر روی نقشه کاغذی و استعلام از گشت‌ها',
  },
  {
    id: 'bluetooth_wireless',
    label: 'ارتباط کوتاه‌برد بلوتوث',
    category: 'communication',
    inventionYear: 1998,
    experimentalStartYear: 1998,
    commercialYear: 2001,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 1997, prevalence: 'absent' },
      { fromYear: 1998, toYear: 2000, prevalence: 'experimental' },
      { fromYear: 2001, toYear: 2007, prevalence: 'rare' },
      { fromYear: 2008, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'global',
    pattern: /بلوتوث|bluetooth/i,
    alternativeHint: 'اتصال سیمی یا انتقال فیزیکی سند',
  },
  {
    id: 'biometrics_recognition',
    label: 'تشخیص چهره و اسکنر بیومتریک پیشرفته',
    category: 'surveillance',
    inventionYear: 2002,
    experimentalStartYear: 2002,
    commercialYear: 2008,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 2001, prevalence: 'absent' },
      { fromYear: 2002, toYear: 2007, prevalence: 'experimental' },
      { fromYear: 2008, toYear: 2014, prevalence: 'rare' },
      { fromYear: 2015, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'specialized_labs',
    pattern: /تشخیص\s*چهره|اسکنر\s*بیومتریک|بیومتریک|face\s*recognition/i,
    alternativeHint: 'تطبیق عکس، کارت شناسایی یا معاینه مدارک',
  },
  {
    id: 'smartphone_modern',
    label: 'گوشی هوشمند (اسمارت‌فون)',
    category: 'communication',
    inventionYear: 2007,
    experimentalStartYear: 2007,
    commercialYear: 2008,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 2006, prevalence: 'absent' },
      { fromYear: 2007, toYear: 2007, prevalence: 'experimental' },
      { fromYear: 2008, toYear: 2013, prevalence: 'common' },
      { fromYear: 2014, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /گوشی\s*هوشمند|اسمارت‌فون|smartphone/i,
    alternativeHint: 'تلفن ثابت، تماس صوتی مستقیم یا یادداشت کاغذی',
  },
  {
    id: 'social_media_apps',
    label: 'شبکه‌های اجتماعی و پیام‌رسان‌های اینترنتی',
    category: 'communication',
    inventionYear: 2004,
    experimentalStartYear: 2004,
    commercialYear: 2010,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 2003, prevalence: 'absent' },
      { fromYear: 2004, toYear: 2009, prevalence: 'experimental' },
      { fromYear: 2010, toYear: 2014, prevalence: 'common' },
      { fromYear: 2015, toYear: 2099, prevalence: 'ubiquitous' },
    ],
    regionalAvailability: 'global',
    pattern: /واتساپ|تلگرام|اینستاگرام|شبکه\s*اجتماعی|گوگل|whatsapp|telegram/i,
    alternativeHint: 'تلفن ثابت، نامه رسمی یا تماس حضوری',
  },
  {
    id: 'drone_uav',
    label: 'پهپاد غیرنظامی و ردیابی هوایی بدون سرنشین',
    category: 'surveillance',
    inventionYear: 2006,
    experimentalStartYear: 2006,
    commercialYear: 2013,
    prevalenceByEra: [
      { fromYear: 1800, toYear: 2005, prevalence: 'absent' },
      { fromYear: 2006, toYear: 2012, prevalence: 'experimental' },
      { fromYear: 2013, toYear: 2018, prevalence: 'rare' },
      { fromYear: 2019, toYear: 2099, prevalence: 'common' },
    ],
    regionalAvailability: 'urban_developed',
    pattern: /پهپاد|کوادکوپتر|درون\s*هوایی|drone|uav/i,
    alternativeHint: 'پایش میدانی از ارتفاع یا دیده‌بان حضوری',
  },
  {
    id: 'scifi_anachronism',
    label: 'فناوری‌های علمی‌تخیلی خارج از واقع‌گرایی',
    category: 'scifi',
    inventionYear: 2099,
    commercialYear: 2099,
    prevalenceByEra: [{ fromYear: 1800, toYear: 2090, prevalence: 'absent' }],
    regionalAvailability: 'specialized_labs',
    pattern: /تلپورت|تله‌پورت|سفر\s*در\s*زمان|اسکن\s*ذهنی|تله‌پاتی|لیزر\s*فضایی|teleport|time\s*machine/i,
    alternativeHint: 'روش‌های واقعی تحقیق و استنتاج مبتنی بر دوره داستان',
  },
];

export function getTechPrevalenceInYear(
  entry: HistoricalTechEntry,
  storyYear: number,
  region: StoryRegionProfile = 'urban_developed'
): TechPrevalence {
  const bracket = entry.prevalenceByEra.find(
    (b) => storyYear >= b.fromYear && storyYear <= b.toYear
  );
  let prevalence: TechPrevalence = bracket
    ? bracket.prevalence
    : storyYear < entry.commercialYear
      ? storyYear >= entry.inventionYear
        ? 'experimental'
        : 'absent'
      : 'common';

  // Regional availability downgrade for remote/isolated settings
  if (prevalence !== 'absent' && region === 'remote_rural') {
    if (entry.regionalAvailability === 'specialized_labs' && storyYear < entry.commercialYear + 25) {
      prevalence = 'absent';
    } else if (entry.regionalAvailability === 'urban_developed' && prevalence === 'rare') {
      prevalence = 'absent';
    } else if (entry.regionalAvailability === 'urban_developed' && prevalence === 'common') {
      prevalence = 'rare';
    }
  } else if (prevalence !== 'absent' && region === 'frontier_isolated') {
    if (entry.regionalAvailability !== 'global' && storyYear < entry.commercialYear + 40) {
      prevalence = 'absent';
    }
  }
  return prevalence;
}

export function isTechAvailableInYear(
  entry: HistoricalTechEntry,
  storyYear: number,
  allowExperimental = false,
  region: StoryRegionProfile = 'urban_developed'
): boolean {
  const prev = getTechPrevalenceInYear(entry, storyYear, region);
  if (prev === 'absent') return false;
  if (prev === 'experimental') return allowExperimental || storyYear >= entry.commercialYear;
  return true;
}

export function isDigitalEraYear(storyYear = 2026): boolean {
  return storyYear >= 1990;
}

export function isPrePhoneEraYear(
  storyYear = 2026,
  region: StoryRegionProfile = 'urban_developed'
): boolean {
  const phoneEntry = HISTORICAL_TECH_REGISTRY.find((t) => t.id === 'telephone_landline')!;
  return !isTechAvailableInYear(phoneEntry, storyYear, false, region);
}

export function isNegatedTechMention(text: string, matchIndex: number, matchedLen: number): boolean {
  const before = text.slice(Math.max(0, matchIndex - 28), matchIndex);
  const after = text.slice(matchIndex + matchedLen, Math.min(text.length, matchIndex + matchedLen + 26));
  const hasLeadingNegation =
    /(?:بدون|نبود|نباید|نه\s*از|ممنوعیت|عدم\s*وجود|فاقد|دور\s*از|صرفاً\s*بدون)\s*$/i.test(before);
  const hasTrailingNegation =
    /^\s*(?:استفاده\s*نکن|به\s*کار\s*نبر|نداریم|وجود\s*ندارد|ممنوع\s*است|در\s*کار\s*نیست|نیست|نباشد|نگذار|نکنید|نبر|حذف\s*کن)/i.test(after);
  return hasLeadingNegation || hasTrailingNegation;
}

export function getAllowedEraCapabilities(
  storyYear = 2026,
  region: StoryRegionProfile = 'urban_developed'
): {
  storyYear: number;
  region: StoryRegionProfile;
  hasDigitalSurveillance: boolean;
  hasSmartphones: boolean;
  hasDnaForensics: boolean;
  hasFingerprints: boolean;
  hasLandlinePhone: boolean;
  hasFilmCamera: boolean;
  hasRadio: boolean;
  hasDigitalLogs: boolean;
} {
  const find = (id: string) => HISTORICAL_TECH_REGISTRY.find((t) => t.id === id)!;
  return {
    storyYear,
    region,
    hasDigitalSurveillance: isTechAvailableInYear(find('cctv_surveillance'), storyYear, false, region),
    hasSmartphones: isTechAvailableInYear(find('smartphone_modern'), storyYear, false, region),
    hasDnaForensics: isTechAvailableInYear(find('dna_forensics'), storyYear, false, region),
    hasFingerprints: isTechAvailableInYear(find('fingerprint_forensics'), storyYear, false, region),
    hasLandlinePhone: isTechAvailableInYear(find('telephone_landline'), storyYear, false, region),
    hasFilmCamera: isTechAvailableInYear(find('film_camera_analog'), storyYear, false, region),
    hasRadio: isTechAvailableInYear(find('radio_walkie'), storyYear, false, region),
    hasDigitalLogs: isTechAvailableInYear(find('digital_computing_logs'), storyYear, false, region),
  };
}

export function checkTextAgainstHistoricalTechRegistry(
  text: string,
  storyYear = 2026,
  options?: { region?: StoryRegionProfile; allowExperimental?: boolean }
): HistoricalTechCheckResult {
  const region = options?.region ?? 'urban_developed';
  const allowExperimental = Boolean(options?.allowExperimental);
  const blockedTechs: HistoricalTechBlockedMatch[] = [];
  const warnings: HistoricalTechCheckResult['warnings'] = [];
  const ignoredNegatedTokens: string[] = [];
  const safeText = text ?? '';

  for (const entry of HISTORICAL_TECH_REGISTRY) {
    const match = safeText.match(entry.pattern);
    if (!match || match.index === undefined) continue;
    const matchedToken = match[0];

    // Intent-aware negation check (P1-17): never block explicit prohibitions like "از دوربین مداربسته استفاده نکن"
    if (isNegatedTechMention(safeText, match.index, matchedToken.length)) {
      ignoredNegatedTokens.push(matchedToken);
      continue;
    }

    const prevalence = getTechPrevalenceInYear(entry, storyYear, region);
    if (prevalence === 'absent') {
      const reason =
        entry.category === 'scifi'
          ? `فناوری «${entry.label}» («${matchedToken}») با منطق واقع‌گرایانه سال ${storyYear} در تضاد است.`
          : region !== 'urban_developed' && region !== 'global' && getTechPrevalenceInYear(entry, storyYear, 'urban_developed') !== 'absent'
            ? `فناوری «${entry.label}» («${matchedToken}») در سال ${storyYear} در این منطقه (${region}) در دسترس نیست. جایگزین مجاز: ${entry.alternativeHint}.`
            : `فناوری «${entry.label}» («${matchedToken}») در سال ${storyYear} هنوز در دسترس نیست (اختراع: ${entry.inventionYear}، عرضه عمومی: ${entry.commercialYear}). جایگزین مجاز: ${entry.alternativeHint}.`;
      blockedTechs.push({
        entry,
        matchedToken,
        prevalence,
        reason,
      });
    } else if (prevalence === 'experimental') {
      if (!allowExperimental && storyYear < entry.commercialYear) {
        blockedTechs.push({
          entry,
          matchedToken,
          prevalence,
          reason: `فناوری «${entry.label}» در سال ${storyYear} در مرحله آزمایشی است و هنوز عرضه عمومی نشده (اختراع: ${entry.inventionYear}، رایج از ${entry.commercialYear}). جایگزین مجاز: ${entry.alternativeHint}.`,
        });
      } else {
        warnings.push({
          entry,
          prevalence,
          message: `فناوری «${entry.label}» در سال ${storyYear} محدود و آزمایشی است.`,
        });
      }
    }
  }

  return {
    ok: blockedTechs.length === 0,
    storyYear,
    region,
    blockedTechs,
    warnings,
    ignoredNegatedTokens: ignoredNegatedTokens.length > 0 ? ignoredNegatedTokens : undefined,
    summaryReason: blockedTechs[0]?.reason,
  };
}
