import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { OffersSection } from '@/barada/OffersSection';
import { cairoTodayStr } from '@/barada/dateUtils';
import { mapOfferRow, uploadOfferImage, type DoctorLookupItem } from '@/barada/offers';
import { localIdFromUuid } from '@/barada/publicData';

const docUuid = '11111111-1111-4111-8111-111111111101';

const doctors: DoctorLookupItem[] = [
  {
    id: localIdFromUuid(docUuid),
    dbId: docUuid,
    name: 'د. أحمد برادة',
    specialty: 'استشاري جراحة العيون',
  },
];

describe('OffersSection image rendering', () => {
  it('renders the uploaded offer image inside عروض المركز', async () => {
    const today = cairoTodayStr();
    const file = new File([new Uint8Array([255, 216, 255, 224])], 'offer-banner.jpg', {
      type: 'image/jpeg',
    });

    const uploaded = await uploadOfferImage(file);
    expect(uploaded.url).toMatch(/^data:image\/jpeg;base64,/);

    const offer = mapOfferRow(
      {
        id: 'offer-home-1',
        title: 'عرض الليزك الشامل',
        doctor_id: docUuid,
        description: 'فحص شامل للقرنية',
        offer_price: 500,
        original_price: 900,
        image_url: uploaded.url,
        start_date: today,
        end_date: today,
        is_active: true,
        show_on_homepage: true,
        display_order: 1,
        button_text: 'احجز الآن',
      },
      new Map([[docUuid, { name: 'د. أحمد برادة', specialty: 'استشاري جراحة العيون' }]]),
    );

    render(
      <OffersSection
        offers={[offer]}
        doctors={doctors}
        onBookOffer={vi.fn()}
        language="ar"
      />,
    );

    const img = screen.getByAltText('عرض الليزك الشامل') as HTMLImageElement;
    expect(img).toBeInTheDocument();
    expect(img.getAttribute('src')).toBe(uploaded.url);
    expect(screen.queryByText('عرض طبي مميز')).not.toBeInTheDocument();

    // If the image fails to load, it falls back gracefully to the placeholder
    fireEvent.error(img);
    expect(screen.getByText('عرض طبي مميز')).toBeInTheDocument();
  });
});
