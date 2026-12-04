import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Footer } from "@/barada/index";
import { createDefaultWeeklySchedule, type ClinicLocation } from "@/barada/clinicLocations";

const baseSettings = {
  appName: "مركز برادة للعيون",
  logoUrl: "",
  heroTitle: "",
  heroDescription: "رعاية متكاملة لطب وجراحة العيون",
  language: "ar" as const,
  patientMode: false,
  facebookUrl: "https://facebook.com",
  whatsappNumber: "01000000000",
  mapLocationUrl: "",
  phones: ["01000000000"],
  addresses: ["الأقصر - شارع التلفزيون"],
  workingHours: {
    weekdays: "09:00 صباحاً - 09:00 مساءً",
    friday: "مغلق",
  },
  reminderSettings: {
    smsBody: "",
    emailSubject: "",
    emailBody: "",
    opSmsBody: "",
    opEmailSubject: "",
    opEmailBody: "",
    intervalHours: 24,
    whatsappBody: "",
    opWhatsappBody: "",
  },
  stats: [],
  termsAr: "",
  termsEn: "",
  paymentMethods: [],
};

const baseTranslations = {
  terms: "الشروط والأحكام",
};

describe("Footer Working Hours & Clinic Locations", () => {
  it("displays active clinic locations, addresses, and grouped multi-shift working hours inside مواعيد العمل while hiding inactive ones", () => {
    const scheduleA = createDefaultWeeklySchedule();
    const scheduleB = createDefaultWeeklySchedule();
    for (const k of Object.keys(scheduleB) as Array<keyof typeof scheduleB>) {
      scheduleB[k] = { enabled: false, shifts: [{ start: "14:00", end: "18:00" }] };
    }
    scheduleB["0"] = {
      enabled: true,
      shifts: [
        { start: "09:00", end: "13:00" },
        { start: "17:00", end: "21:00" },
      ],
    };

    const locations: ClinicLocation[] = [
      {
        id: "loc-1",
        name: "المركز الرئيسي - الأقصر",
        governorate: "الأقصر",
        city: "الأقصر",
        address: "شارع التلفزيون - برج النور",
        isActive: true,
        weeklySchedule: scheduleA,
        displayOrder: 1,
      },
      {
        id: "loc-2",
        name: "عيادة إسنا الفرعية",
        governorate: "الأقصر",
        city: "إسنا",
        address: "شارع أحمد عرابي",
        isActive: true,
        weeklySchedule: scheduleB,
        displayOrder: 2,
      },
      {
        id: "loc-3",
        name: "فرع معطل حالياً",
        governorate: "قنا",
        city: "قنا",
        address: "شارع المحطة",
        isActive: false,
        weeklySchedule: scheduleA,
        displayOrder: 3,
      },
    ];

    render(
      <Footer
        settings={baseSettings}
        t={baseTranslations}
        onNavigate={() => {}}
        locations={locations}
      />,
    );

    expect(screen.getByText("مواعيد العمل")).toBeInTheDocument();
    expect(screen.getByText("المركز الرئيسي - الأقصر")).toBeInTheDocument();
    expect(screen.getByText("الأقصر - شارع التلفزيون - برج النور")).toBeInTheDocument();
    expect(screen.getByText("السبت - الخميس:")).toBeInTheDocument();
    expect(screen.getByText("من 09:00 ص إلى 09:00 م")).toBeInTheDocument();

    expect(screen.getByText("عيادة إسنا الفرعية")).toBeInTheDocument();
    expect(screen.getByText("الأقصر - إسنا - شارع أحمد عرابي")).toBeInTheDocument();
    expect(screen.getByText("الأحد:")).toBeInTheDocument();
    expect(screen.getByText("من 09:00 ص إلى 01:00 م • من 05:00 م إلى 09:00 م")).toBeInTheDocument();

    // Inactive location must not appear
    expect(screen.queryByText("فرع معطل حالياً")).not.toBeInTheDocument();
  });

  it("falls back to legacy general workingHours when no active locations exist", () => {
    render(
      <Footer settings={baseSettings} t={baseTranslations} onNavigate={() => {}} locations={[]} />,
    );

    expect(screen.getByText("السبت - الخميس:")).toBeInTheDocument();
    expect(screen.getByText("09:00 صباحاً - 09:00 مساءً")).toBeInTheDocument();
    expect(screen.getByText("مغلق")).toBeInTheDocument();
  });
});
