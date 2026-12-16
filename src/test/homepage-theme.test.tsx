import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import BaradaApp, { AboutUs } from '@/barada';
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

  it('binds center name in AboutUs to settings.appName and removes the 20-year experience overlay', () => {
    const customCenter = 'مركز الرؤية المتقدم للعيون';
    const { rerender } = render(
      <AboutUs
        settings={{ appName: customCenter, language: 'ar' } as never}
        t={{}}
      />,
    );

    expect(screen.getByText(/قصتنا ونجاحنا/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`تأسس ${customCenter}`))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`نحن في ${customCenter}`))).toBeInTheDocument();
    expect(screen.getByAltText(`مقر ${customCenter} وتجهيزاته الطبية`)).toBeInTheDocument();
    expect(screen.queryByText(/خبرة تفوق/)).not.toBeInTheDocument();
    expect(screen.queryByText(/20 عام/)).not.toBeInTheDocument();

    const updatedCenter = 'Al Noor Eye Center';
    rerender(
      <AboutUs
        settings={{ appName: updatedCenter, language: 'en' } as never}
        t={{}}
      />,
    );

    expect(screen.getByText(/Our Story & Success/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${updatedCenter} was founded`))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`At ${updatedCenter}`))).toBeInTheDocument();
    expect(screen.queryByText(/Expertise over/)).not.toBeInTheDocument();
    expect(screen.queryByText(/20 Years/)).not.toBeInTheDocument();
  });
});
