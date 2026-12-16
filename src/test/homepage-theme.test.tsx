import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import BaradaApp from '@/barada';
import { OffersSection } from '@/barada/OffersSection';
import { cairoTodayStr } from '@/barada/dateUtils';
import { mapOfferRow } from '@/barada/offers';

import { localIdFromUuid } from '@/barada/publicData';

const docUuid = '11111111-1111-4111-8111-111111111101';

describe('Homepage-only Premium Medical Blue theme', () => {
  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
  });

  it('scopes all Premium Medical Blue overrides strictly under .barada-home-theme in barada.css', () => {
    const cssPath = resolve(process.cwd(), 'src/barada/barada.css');
    const css = readFileSync(cssPath, 'utf8');

    // Original global theme rules remain intact for non-homepage pages
    expect(css).toContain('background: linear-gradient(135deg, #087F8C 0%, #1769AA 100%);');
    expect(css).toContain('--fv-teal: #087F8C;');

    // Scoped homepage theme rules use the required Premium Medical Blue palette & gradient
    expect(css).toContain('.barada-app-bg.barada-home-theme');
    expect(css).toContain('background-color: #F1F6FD;');
    expect(css).toContain('color: #17243D;');
    expect(css).toContain('linear-gradient(135deg, #101D4D 0%, #2459A8 55%, #3677D8 100%)');
    expect(css).toContain('.barada-home-theme > #home.fv-hero-stage');
    expect(css).toContain('.barada-home-theme > footer.fv-dark-surface');
  });

  it('applies Premium Medical Blue classes in OffersSection without old teal palette tokens', () => {
    const today = cairoTodayStr();
    const doctors = [
      {
        id: localIdFromUuid(docUuid),
        dbId: docUuid,
        name: 'د. أحمد برادة',
        specialty: 'استشاري جراحة العيون',
      },
    ];
    const offer = mapOfferRow(
      {
        id: 'offer-theme-1',
        title: 'فحص شامل للعين',
        doctor_id: docUuid,
        description: 'تشخيص دقيق بأحدث الأجهزة',
        offer_price: 450,
        original_price: 700,
        image_url: null,
        start_date: today,
        end_date: today,
        is_active: true,
        show_on_homepage: true,
        display_order: 1,
        button_text: 'احجز الآن',
      },
      new Map([[docUuid, { name: 'د. أحمد برادة', specialty: 'استشاري جراحة العيون' }]]),
    );

    const { container } = render(
      <OffersSection offers={[offer]} doctors={doctors} onBookOffer={vi.fn()} language="ar" />,
    );

    const html = container.innerHTML;
    expect(html).toContain('#2459A8');
    expect(html).toContain('#17243D');
    expect(html).toContain('#DCE6F3');
    expect(html).not.toContain('#087F8C');
    expect(html).not.toContain('#172B3A');
  });

  it('applies barada-home-theme only when activeSection is home and removes it on other pages', () => {
    const { container } = render(<BaradaApp />);
    const rootWrapper = container.querySelector('.barada-app-bg');
    expect(rootWrapper).not.toBeNull();
    expect(rootWrapper?.classList.contains('barada-home-theme')).toBe(true);

    const myBookingsBtn = screen.getAllByRole('button', { name: 'حجوزاتي' })[0];
    fireEvent.click(myBookingsBtn);

    expect(rootWrapper?.classList.contains('barada-home-theme')).toBe(false);

    const homeBtn = screen.getAllByRole('button', { name: 'الرئيسية' })[0];
    fireEvent.click(homeBtn);

    expect(rootWrapper?.classList.contains('barada-home-theme')).toBe(true);
  });
});
