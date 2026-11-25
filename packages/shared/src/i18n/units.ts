import type { DurationUnit } from '@ovoproject/core';
import { DEFAULT_UNIT_ALIASES } from '@ovoproject/core';
import type { Locale } from '../config.js';

/** Short unit labels shown after duration values ("10 d", "2 ned"). */
export const UNIT_LABELS: Record<Locale, Record<DurationUnit, string>> = {
  en: { m: 'min', h: 'h', d: 'd', w: 'w', mo: 'mo', y: 'y', em: 'emin', eh: 'eh', ed: 'ed', ew: 'ew', emo: 'emo', ey: 'ey', '%': '%', 'e%': 'e%' },
  lv: { m: 'min', h: 'st', d: 'd', w: 'ned', mo: 'mēn', y: 'g', em: 'kmin', eh: 'kst', ed: 'kd', ew: 'kned', emo: 'kmēn', ey: 'kg', '%': '%', 'e%': 'k%' },
  ru: { m: 'мин', h: 'ч', d: 'д', w: 'нед', mo: 'мес', y: 'г', em: 'амин', eh: 'ач', ed: 'ад', ew: 'анед', emo: 'амес', ey: 'аг', '%': '%', 'e%': 'а%' },
  uk: { m: 'хв', h: 'год', d: 'д', w: 'тиж', mo: 'міс', y: 'р', em: 'ахв', eh: 'агод', ed: 'ад', ew: 'атиж', emo: 'аміс', ey: 'ар', '%': '%', 'e%': 'а%' },
  ro: { m: 'min', h: 'h', d: 'z', w: 'săpt', mo: 'luni', y: 'ani', em: 'emin', eh: 'eh', ed: 'ez', ew: 'esăpt', emo: 'eluni', ey: 'eani', '%': '%', 'e%': 'e%' },
  nl: { m: 'min', h: 'u', d: 'd', w: 'w', mo: 'mnd', y: 'j', em: 'vmin', eh: 'vu', ed: 'vd', ew: 'vw', emo: 'vmnd', ey: 'vj', '%': '%', 'e%': 'v%' },
};

export const unitLabel = (unit: DurationUnit, locale: Locale): string => UNIT_LABELS[locale][unit];

/**
 * Spellings accepted when typing a duration in each language, on top of the English ones
 * (which always work, as in MS Project where "d" is understood everywhere).
 */
const LOCAL_ALIASES: Record<Locale, Record<string, DurationUnit>> = {
  en: {},
  lv: { st: 'h', stunda: 'h', stundas: 'h', diena: 'd', dienas: 'd', ned: 'w', nedēļa: 'w', nedēļas: 'w', mēn: 'mo', mēnesis: 'mo', mēneši: 'mo', g: 'y', gads: 'y', gadi: 'y', kmin: 'em', kst: 'eh', kd: 'ed', kned: 'ew', kmēn: 'emo', kg: 'ey', 'k%': 'e%' },
  ru: { мин: 'm', ч: 'h', час: 'h', часа: 'h', часов: 'h', д: 'd', дн: 'd', день: 'd', дня: 'd', дней: 'd', нед: 'w', неделя: 'w', недели: 'w', недель: 'w', мес: 'mo', месяц: 'mo', месяца: 'mo', месяцев: 'mo', г: 'y', год: 'y', года: 'y', лет: 'y', амин: 'em', ач: 'eh', ад: 'ed', анед: 'ew', амес: 'emo', аг: 'ey', 'а%': 'e%' },
  uk: { хв: 'm', год: 'h', година: 'h', години: 'h', годин: 'h', д: 'd', дн: 'd', день: 'd', дні: 'd', днів: 'd', тиж: 'w', тиждень: 'w', тижні: 'w', тижнів: 'w', міс: 'mo', місяць: 'mo', місяці: 'mo', місяців: 'mo', р: 'y', рік: 'y', роки: 'y', років: 'y', ахв: 'em', агод: 'eh', ад: 'ed', атиж: 'ew', аміс: 'emo', ар: 'ey', 'а%': 'e%' },
  ro: { z: 'd', zi: 'd', zile: 'd', săpt: 'w', sapt: 'w', săptămână: 'w', săptămâni: 'w', luni: 'mo', lună: 'mo', luna: 'mo', an: 'y', ani: 'y', ez: 'ed', esăpt: 'ew', eluni: 'emo', eani: 'ey' },
  nl: { u: 'h', uur: 'h', uren: 'h', dag: 'd', dagen: 'd', wk: 'w', week: 'w', weken: 'w', mnd: 'mo', maand: 'mo', maanden: 'mo', j: 'y', jaar: 'y', jaren: 'y', vmin: 'em', vu: 'eh', vd: 'ed', vw: 'ew', vmnd: 'emo', vj: 'ey', 'v%': 'e%' },
};

/** Alias table for `parseDuration` in a given language (English spellings included). */
export const unitAliases = (locale: Locale): Record<string, DurationUnit> => ({
  ...DEFAULT_UNIT_ALIASES,
  ...LOCAL_ALIASES[locale],
});
