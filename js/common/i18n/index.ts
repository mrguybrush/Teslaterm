import {GERMAN} from "./German";

export type Language = 'en' | 'de';

// Each language under its own name, so that it can be found without understanding the current one
export const LANGUAGES: ReadonlyArray<{ id: Language, name: string }> = [
    {id: 'en', name: 'English'},
    {id: 'de', name: 'Deutsch'},
];

/**
 * The English text itself. Checking against the dictionary makes a missing translation a compile error.
 * Where one English word needs several translations, a context is added which is never shown: "Scale|music".
 */
export type TextKey = keyof typeof GERMAN;

// Main process and window each have their own copy of this; both are set from the UI config.
let current: Language = 'en';

export function setLanguage(language: Language) {
    current = language;
}

export function languageForLocale(locale: string): Language {
    return locale.toLowerCase().startsWith('de') ? 'de' : 'en';
}

/**
 * Translates a text and fills in its {placeholders}. Has to be called when the text is shown: in a module level
 * constant it would run before the language is known, so those hold a TextKey instead.
 */
export function tr(text: TextKey, values: Record<string, string | number> = {}): string {
    const template: string = current === 'de' ? GERMAN[text] : text.replace(/\|\w+$/, '');
    return template.replace(/{(\w+)}/g, (match, name) => name in values ? String(values[name]) : match);
}
