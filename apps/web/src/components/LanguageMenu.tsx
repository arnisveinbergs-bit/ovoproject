import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '@ovoproject/shared';
import { Check, Globe, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { currentLocale, setLocale } from '@/lib/i18n';
import { readTheme, setTheme, type Theme } from '@/lib/theme';
import { Button } from '@/ui/button';

const item = 'flex items-center gap-2 rounded px-2 py-1.5 text-sm outline-none cursor-default select-none data-[highlighted]:bg-surface-2';

export const LanguageMenu = () => {
  const { t } = useTranslation();
  const [theme, setThemeState] = useState<Theme>(readTheme());
  const locale = currentLocale();
  const choose = (next: Theme) => {
    setTheme(next);
    setThemeState(next);
  };
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <Button size="icon" aria-label={t('settings.language')} title={t('settings.language')}>
          <Globe className="h-4 w-4" />
        </Button>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={6} className="z-50 min-w-48 rounded-md border bg-surface p-1 shadow-panel">
          <Dropdown.Label className="px-2 py-1 text-xs text-fg-muted">{t('settings.language')}</Dropdown.Label>
          {SUPPORTED_LOCALES.map((l) => (
            <Dropdown.Item key={l} className={item} onSelect={() => void setLocale(l)}>
              <span className="w-4">{l === locale ? <Check className="h-4 w-4" /> : null}</span>
              {LOCALE_NAMES[l]}
            </Dropdown.Item>
          ))}
          <Dropdown.Separator className="my-1 h-px bg-border" />
          <Dropdown.Label className="px-2 py-1 text-xs text-fg-muted">{t('settings.theme')}</Dropdown.Label>
          {(
            [
              ['light', t('settings.themeLight'), <Sun key="l" className="h-4 w-4" />],
              ['dark', t('settings.themeDark'), <Moon key="d" className="h-4 w-4" />],
              ['system', t('settings.themeSystem'), null],
            ] as const
          ).map(([value, label, icon]) => (
            <Dropdown.Item key={value} className={item} onSelect={() => choose(value)}>
              <span className="w-4">{value === theme ? <Check className="h-4 w-4" /> : icon}</span>
              {label}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
};
