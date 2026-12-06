import { createI18n } from 'vue-i18n';
import ptBR from './pt-BR.json';
import en from './en.json';

const STORAGE_KEY = 'p2pix.locale';

const pickedLocale = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

export const i18n = createI18n({
  legacy: false,
  // The language picked in the top bar; before a pick, English for a browser in English.
  locale:
    pickedLocale() ?? (navigator.language.startsWith('en') ? 'en' : 'pt-BR'),
  fallbackLocale: 'pt-BR',
  messages: { 'pt-BR': ptBR, en },
});

export const t = i18n.global.t;

document.documentElement.lang = i18n.global.locale.value;

/** Reloads the page: texts kept in constants and in cached data are read once per load. */
export const setLocale = (locale: string): void => {
  localStorage.setItem(STORAGE_KEY, locale);
  location.reload();
};
