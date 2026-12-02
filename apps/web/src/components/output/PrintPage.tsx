import { msToLocal } from '@ovoproject/core';
import { fmtDate, type Locale } from '@ovoproject/shared';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export interface PrintPageProps {
  title: string;
  locale: Locale;
  /** 1-based page number and the page count, for the header line. */
  page: number;
  pages: number;
  /** Uniform shrink applied to the body ("fit to page width"). */
  scale: number;
  /** Unscaled body width in CSS pixels. */
  width: number;
  children: ReactNode;
}

/** One printed page: the title line with date and page number, then the scaled body. */
export const PrintPage = (p: PrintPageProps) => {
  const { t } = useTranslation('output');
  const today = fmtDate(msToLocal(Date.now()), p.locale);
  return (
    <section className="print-page">
      <header className="print-header">
        <span className="print-title">{p.title}</span>
        <span className="print-meta">
          {today} · {t('print.pageOf', { page: p.page, pages: p.pages })}
        </span>
      </header>
      <div
        className="print-body"
        style={{ transform: `scale(${p.scale})`, transformOrigin: 'top left', width: p.width }}
      >
        {p.children}
      </div>
    </section>
  );
};
