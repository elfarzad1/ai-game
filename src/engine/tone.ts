import type { StoryTone } from './types';

export interface ToneMeta {
  id: StoryTone;
  label: string;
  shortLabel: string;
  moodDescriptor: string;
  sampleLine: string;
  aiStylePrompt: string;
  audioBaseFreq: number;
}

export const TONE_META: Record<StoryTone, ToneMeta> = {
  horror: {
    id: 'horror',
    label: 'ترسناک و رازآلود',
    shortLabel: 'ترسناک',
    moodDescriptor: 'تاریک، پراضطراب، سنگین و سایه‌وار',
    sampleLine: 'در راهرو صدای چکیدن آب قطع شد؛ انگار خود عمارت نفسش را حبس کرده است.',
    aiStylePrompt:
      'لحن روایت باید ترسناک، سنگین، پرتنش و رازآلود به فارسی روان باشد. از توصیف سایه‌ها، سکوت غیرعادی، صداهای مبهم و حس تعقیب شدن استفاده کن اما هرگز قوانین بازی یا محدودیت‌های منابع را نقض نکن و افشای بی‌مجوز نکن.',
    audioBaseFreq: 110,
  },
  detective: {
    id: 'detective',
    label: 'پلیسی و جنایی',
    shortLabel: 'پلیسی',
    moodDescriptor: 'نوآر، دقیق، منطقی و پر از سرنخ',
    sampleLine: 'دو ساعت از آخرین تماس گذشته و امضای پای رسید با جوهر آبی جدیدتری ثبت شده است.',
    aiStylePrompt:
      'لحن روایت باید پلیسی، نوآر، دقیق، تحلیل‌محور و واقع‌گرایانه به فارسی باشد. بر جزییات صحنه، تناقض گفته‌ها، شواهد و زمان‌بندی تأکید کن. قوانین علمی و منابع بازی را کاملاً رعایت کن.',
    audioBaseFreq: 220,
  },
  comedy: {
    id: 'comedy',
    label: 'خنده‌دار و طنز',
    shortLabel: 'خنده‌دار',
    moodDescriptor: 'بامزه، کنایه‌آمیز، پرانرژی و غافلگیرکننده',
    sampleLine: 'نگهبان قسم می‌خورد کسی رد نشده، در حالی که هنوز جای سبیل‌های شکلاتی روی کلید گاوصندوق مانده است.',
    aiStylePrompt:
      'لحن روایت باید خنده‌دار، موقعیت‌محور، باهوشانه و کمی کنایه‌آمیز به فارسی خوش‌خوان باشد؛ طوری که داستان همچنان منسجم، قابل حل و منطبق بر قوانین منابع و دانایی باقی بماند.',
    audioBaseFreq: 392,
  },
};

export const TONE_LIST: StoryTone[] = ['detective', 'horror', 'comedy'];

export function styleEventTextForTone(
  baseText: string,
  tone: StoryTone,
  kind: 'success' | 'partial' | 'blocked' | 'failure' | 'delayed' | 'info'
): string {
  const prefixByTone: Record<StoryTone, Record<typeof kind, string>> = {
    horror: {
      success: 'سایه‌ها کوتاه آمدند: ',
      partial: 'حقیقت نصفه‌نیمه از دل تاریکی سر برآورد: ',
      blocked: 'چیزی سرد و نامرئی راه را بست: ',
      failure: 'تلاش در سکوت سنگین شکست خورد: ',
      delayed: 'زمان در این فضا کندتر می‌گذرد: ',
      info: 'نشانه تازه: ',
    },
    detective: {
      success: 'ثبت در پرونده: ',
      partial: 'نتیجه ناقص بررسی: ',
      blocked: 'توقف قانونی یا اجرایی: ',
      failure: 'سرنخ به بن‌بست خورد: ',
      delayed: 'در صف عملیات: ',
      info: 'گزارش میدانی: ',
    },
    comedy: {
      success: 'عجب شانسی آوردی: ',
      partial: 'هم آره، هم نه: ',
      blocked: 'ترمز دستی کشیده شد: ',
      failure: 'خب این یکی رسماً گند خورد: ',
      delayed: 'کمی صبر لازم است رفیق: ',
      info: 'ماجرای تازه: ',
    },
  };

  const safeToneMap = prefixByTone[tone] ?? prefixByTone.detective;
  return `${safeToneMap[kind]}${baseText}`;
}
