import i18next from 'i18next';
import ICU from 'i18next-icu';
import { initReactI18next } from 'react-i18next';
import {
  APP_NAME,
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  NAMESPACES,
  SUPPORTED_LOCALES,
  detectLocale,
  isLocale,
  resources,
  type Locale,
} from '@ovoproject/shared';

const LOCALE_KEY = 'ovoproject.locale';

const readStored = (): string | null => {
  try {
    return localStorage.getItem(LOCALE_KEY);
  } catch {
    return null;
  }
};

const systemLanguages = (): readonly string[] =>
  typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];

const applyDocumentLanguage = (locale: Locale) => {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = i18next.dir(locale);
};

const initialLocale = detectLocale(readStored(), systemLanguages());

await i18next
  .use(ICU)
  .use(initReactI18next)
  .init({
    resources: resources as unknown as import('i18next').Resource,
    lng: initialLocale,
    fallbackLng: FALLBACK_LOCALE,
    supportedLngs: [...SUPPORTED_LOCALES],
    defaultNS: 'common',
    ns: [...NAMESPACES],
    interpolation: { escapeValue: false, defaultVariables: { appName: APP_NAME } },
    returnNull: false,
  });
applyDocumentLanguage(initialLocale);

export const setLocale = async (locale: Locale) => {
  try {
    localStorage.setItem(LOCALE_KEY, locale);
  } catch {
    /* private mode: the choice lasts for the session */
  }
  await i18next.changeLanguage(locale);
  applyDocumentLanguage(locale);
};

export const currentLocale = (): Locale => (isLocale(i18next.language) ? i18next.language : DEFAULT_LOCALE);

export { i18next };
