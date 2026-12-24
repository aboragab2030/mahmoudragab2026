import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mockUpdatePayloads: Array<{ table: string; id: string; payload: Record<string, any> }> = [];
const mockAuditEntries: Array<Record<string, any>> = [];

vi.mock("@/integrations/supabase/client", () => {
  return {
    supabase: {
      from: (table: string) => ({
        update: (payload: Record<string, any>) => ({
          eq: (_col: string, id: string) => {
            mockUpdatePayloads.push({ table, id, payload });
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id,
                    name: "فرع مدينة نصر",
                    governorate: "القاهرة",
                    city: "مدينة نصر",
                    address: payload.address,
                    phone: payload.phone,
                    whatsapp_number: payload.whatsapp_number,
                    map_location_url: payload.map_location_url,
                    branch_settings: payload.branch_settings,
                    is_active: true,
                    weekly_schedule: {},
                    display_order: 1,
                  },
                  error: null,
                }),
              }),
            };
          },
        }),
      }),
    },
  };
});

vi.mock("@/barada/patientsService", () => ({
  recordClinicAudit: async (entry: Record<string, any>) => {
    mockAuditEntries.push(entry);
  },
}));

import {
  createDefaultWeeklySchedule,
  extractBranchContactSettings,
  saveBranchContactSettings,
  type ClinicLocation,
} from "@/barada/clinicLocations";

const baseLocation = (overrides: Partial<ClinicLocation> = {}): ClinicLocation => ({
  id: "branch-1",
  name: "فرع مدينة نصر",
  governorate: "القاهرة",
  city: "مدينة نصر",
  address: "شارع عباس العقاد",
  phone: "01011111111",
  whatsappNumber: "201011111111",
  mapLocationUrl: "https://maps.google.com/?q=30.05,31.34",
  isActive: true,
  weeklySchedule: createDefaultWeeklySchedule(),
  displayOrder: 1,
  ...overrides,
});

describe("Settings Branch Contact Selection", () => {
  beforeEach(() => {
    mockUpdatePayloads.length = 0;
    mockAuditEntries.length = 0;
  });

  it("extracts branch contact settings from columns when branchSettings is empty", () => {
    const loc = baseLocation();
    expect(extractBranchContactSettings(loc)).toEqual({
      phones: ["01011111111"],
      addresses: ["شارع عباس العقاد"],
      whatsappNumber: "201011111111",
      facebookUrl: "",
      mapLocationUrl: "https://maps.google.com/?q=30.05,31.34",
    });
  });

  it("prefers branchSettings arrays/links and does not leak data across branches", () => {
    const branchA = baseLocation({
      id: "branch-a",
      branchSettings: {
        phones: ["01022222222", "0223334444"],
        addresses: ["عنوان أ - الدور 2", "عنوان أ - الملحق"],
        whatsappNumber: "201022222222",
        facebookUrl: "https://facebook.com/branch-a",
        mapLocationUrl: "https://maps.google.com/?q=1,1",
      },
    });
    const branchB = baseLocation({
      id: "branch-b",
      phone: undefined,
      address: "",
      whatsappNumber: undefined,
      mapLocationUrl: undefined,
      branchSettings: {},
    });

    expect(extractBranchContactSettings(branchA)).toEqual({
      phones: ["01022222222", "0223334444"],
      addresses: ["عنوان أ - الدور 2", "عنوان أ - الملحق"],
      whatsappNumber: "201022222222",
      facebookUrl: "https://facebook.com/branch-a",
      mapLocationUrl: "https://maps.google.com/?q=1,1",
    });
    expect(extractBranchContactSettings(branchB)).toEqual({
      phones: [],
      addresses: [],
      whatsappNumber: "",
      facebookUrl: "",
      mapLocationUrl: "",
    });
  });

  it("preserves existing branch_settings keys and keeps address when addresses array is empty", async () => {
    const loc = baseLocation({
      branchSettings: {
        receiptHeader: "ترويسة الفرع",
        defaultCurrency: "EGP",
      },
    });

    await saveBranchContactSettings(
      loc,
      {
        phones: [" 01055555555 ", ""],
        addresses: [],
        whatsappNumber: " 201055555555 ",
        facebookUrl: " https://facebook.com/nasr ",
        mapLocationUrl: " https://maps.google.com/?q=30,31 ",
      },
      { userId: "admin-1", name: "المدير" },
    );

    expect(mockUpdatePayloads).toHaveLength(1);
    const saved = mockUpdatePayloads[0];
    expect(saved.table).toBe("clinic_locations");
    expect(saved.id).toBe("branch-1");
    expect(saved.payload.phone).toBe("01055555555");
    expect(saved.payload.whatsapp_number).toBe("201055555555");
    expect(saved.payload.address).toBe("شارع عباس العقاد");
    expect(saved.payload.map_location_url).toBe("https://maps.google.com/?q=30,31");
    expect(saved.payload.branch_settings).toEqual({
      receiptHeader: "ترويسة الفرع",
      defaultCurrency: "EGP",
      phones: ["01055555555"],
      addresses: [],
      whatsappNumber: "201055555555",
      facebookUrl: "https://facebook.com/nasr",
      mapLocationUrl: "https://maps.google.com/?q=30,31",
    });
    expect(mockAuditEntries).toHaveLength(1);
    expect(mockAuditEntries[0].action).toBe("LOCATION_CONTACT_UPDATED");
  });

  it("wires branch selector in both General Settings and Social/Location Settings cards", () => {
    const source = fs.readFileSync(path.resolve("src/barada/index.tsx"), "utf8");
    expect(source).toContain("الفرع (لأرقام الهواتف والواتساب والعناوين) *");
    expect(source).toContain("الفرع (لروابط التواصل والموقع) *");
    expect(source).toContain("saveBranchContactSettings");
    expect(source).toContain("branchContactDrafts");
  });
});
