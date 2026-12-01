import { describe, expect, it } from "vitest";
import { parseCoordinatesFromMapUrl } from "@/components/ClinicGoogleMapModal";

describe("ClinicGoogleMapModal coordinate parsing", () => {
  it("parses coordinates from Google Maps query URLs", () => {
    expect(parseCoordinatesFromMapUrl("https://www.google.com/maps?q=25.687243,32.639637")).toEqual(
      {
        lat: 25.687243,
        lng: 32.639637,
      },
    );
    expect(parseCoordinatesFromMapUrl("https://maps.google.com/@25.6911,32.6422,17z")).toEqual({
      lat: 25.6911,
      lng: 32.6422,
    });
  });

  it("returns null for non-coordinate or out-of-range inputs", () => {
    expect(parseCoordinatesFromMapUrl("")).toBeNull();
    expect(parseCoordinatesFromMapUrl("https://maps.app.goo.gl/abc")).toBeNull();
    expect(parseCoordinatesFromMapUrl("https://www.google.com/maps?q=95.0,200.0")).toBeNull();
  });
});
