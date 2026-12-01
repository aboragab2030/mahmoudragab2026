import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from "@vis.gl/react-google-maps";
import { ExternalLink, MapPin, Navigation, Search, X } from "lucide-react";

export interface ClinicGoogleMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  clinicName: string;
  addresses: string[];
  mapLocationUrl?: string;
  language?: "ar" | "en";
  mode?: "view" | "picker";
  onSelectLocationUrl?: (url: string) => void;
}

type LatLng = { lat: number; lng: number };

type ResolvedPlace = {
  position: LatLng;
  title: string;
  address?: string;
  mapsUri?: string;
};

const REGION_FALLBACK_CENTER: LatLng = { lat: 26.8206, lng: 30.8025 };

export function parseCoordinatesFromMapUrl(rawUrl?: string): LatLng | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const patterns = [
    /[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
    /@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
    /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/,
  ];

  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (!match) continue;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng };
    }
  }
  return null;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("OVER_QUERY_LIMIT") ||
    msg.includes("QuotaExceededError") ||
    msg.includes("429")
  );
}

function dispatchQuotaWarningIfNeeded(err: unknown) {
  if (typeof window !== "undefined" && isQuotaError(err)) {
    window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
  }
}

interface MapInnerProps {
  clinicName: string;
  addresses: string[];
  mapLocationUrl?: string;
  language: "ar" | "en";
  mode: "view" | "picker";
  onDraftUrlChange: (url: string) => void;
}

interface PlacesLatLng {
  lat: () => number;
  lng: () => number;
}

interface PlacesPlaceResult {
  displayName?: string | null;
  formattedAddress?: string | null;
  location?: PlacesLatLng | null;
  googleMapsURI?: string | null;
  fetchFields: (options: { fields: string[] }) => Promise<unknown>;
}

interface PlacesSuggestionItem {
  placePrediction?: {
    placeId?: string;
    text?: { text?: string };
    toPlace: () => PlacesPlaceResult;
  };
}

type PlacesSessionToken = object;

const MapInner: React.FC<MapInnerProps> = ({
  clinicName,
  addresses,
  mapLocationUrl,
  language,
  mode,
  onDraftUrlChange,
}) => {
  const map = useMap();
  const placesLib = useMapsLibrary("places");
  const loadingStatus = useApiLoadingStatus();
  const [markerRef, marker] = useAdvancedMarkerRef();

  const initialCoords = useMemo(() => parseCoordinatesFromMapUrl(mapLocationUrl), [mapLocationUrl]);
  const [resolvedPlace, setResolvedPlace] = useState<ResolvedPlace | null>(() =>
    initialCoords
      ? {
          position: initialCoords,
          title: clinicName,
          address: addresses[0] || "",
          mapsUri: mapLocationUrl,
        }
      : null,
  );
  const [infoOpen, setInfoOpen] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [suggestions, setSuggestions] = useState<PlacesSuggestionItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const sessionTokenRef = useRef<PlacesSessionToken | null>(null);
  const searchedInitialRef = useRef(false);

  // Sync if mapLocationUrl changes explicitly
  useEffect(() => {
    const parsed = parseCoordinatesFromMapUrl(mapLocationUrl);
    if (parsed) {
      setResolvedPlace({
        position: parsed,
        title: clinicName,
        address: addresses[0] || "",
        mapsUri: mapLocationUrl,
      });
      if (map) {
        map.panTo(parsed);
        map.setZoom(16);
      }
    }
  }, [mapLocationUrl, clinicName, addresses, map]);

  // If no explicit coordinates exist in mapLocationUrl, query Google Places API (New) dynamically
  useEffect(() => {
    if (initialCoords || !placesLib || searchedInitialRef.current) return;
    const textQuery = [clinicName, addresses[0]].filter(Boolean).join(" ").trim();
    if (!textQuery) return;
    searchedInitialRef.current = true;

    const runInitialLookup = async () => {
      try {
        const { places } = await placesLib.Place.searchByText({
          textQuery,
          fields: ["displayName", "formattedAddress", "location", "googleMapsURI"],
          region: "eg",
          maxResultCount: 1,
        });
        const first = places?.[0];
        const loc = first?.location;
        if (loc) {
          const coords = { lat: loc.lat(), lng: loc.lng() };
          setResolvedPlace({
            position: coords,
            title: first.displayName || clinicName,
            address: first.formattedAddress || addresses[0] || "",
            mapsUri: first.googleMapsURI || mapLocationUrl,
          });
          if (map) {
            map.panTo(coords);
            map.setZoom(16);
          }
        }
      } catch (err) {
        dispatchQuotaWarningIfNeeded(err);
        setLookupError(
          language === "ar"
            ? "تعذر تحميل تفاصيل الموقع من خرائط Google حالياً."
            : "Unable to load place details from Google Maps right now.",
        );
      }
    };

    void runInitialLookup();
  }, [initialCoords, placesLib, clinicName, addresses, mapLocationUrl, map, language]);

  // Places Autocomplete (New) with session token management
  useEffect(() => {
    if (mode !== "picker" || !placesLib) return;
    const trimmed = searchText.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        setSearching(true);
        if (!sessionTokenRef.current) {
          sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
        }
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current as never,
          region: "eg",
        });
        if (!cancelled) {
          setSuggestions((res?.suggestions ?? []) as unknown as PlacesSuggestionItem[]);
        }
      } catch (err) {
        dispatchQuotaWarningIfNeeded(err);
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, placesLib, searchText]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: PlacesSuggestionItem) => {
      const prediction = suggestion.placePrediction;
      if (!prediction) return;
      try {
        const place = prediction.toPlace();
        await place.fetchFields({
          fields: ["displayName", "formattedAddress", "location", "googleMapsURI"],
        });
        sessionTokenRef.current = null;
        setSuggestions([]);
        if (place.location) {
          const coords = { lat: place.location.lat(), lng: place.location.lng() };
          const url = `https://www.google.com/maps?q=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`;
          setResolvedPlace({
            position: coords,
            title: place.displayName || clinicName,
            address: place.formattedAddress || "",
            mapsUri: place.googleMapsURI || url,
          });
          setInfoOpen(true);
          onDraftUrlChange(url);
          if (map) {
            map.panTo(coords);
            map.setZoom(16);
          }
        }
      } catch (err) {
        dispatchQuotaWarningIfNeeded(err);
        setLookupError(
          language === "ar"
            ? "تعذر جلب إحداثيات الموقع المحدد."
            : "Failed to retrieve coordinates for the selected place.",
        );
      }
    },
    [clinicName, language, map, onDraftUrlChange],
  );

  const handleMapClick = useCallback(
    (ev: { detail?: { latLng?: { lat: number; lng: number } | null } }) => {
      if (mode !== "picker" || !ev.detail?.latLng) return;
      const { lat, lng } = ev.detail.latLng;
      const url = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
      setResolvedPlace({
        position: { lat, lng },
        title: clinicName,
        address: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        mapsUri: url,
      });
      setInfoOpen(true);
      onDraftUrlChange(url);
    },
    [mode, clinicName, onDraftUrlChange],
  );

  if (
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="w-full h-[380px] rounded-2xl border border-[#DFEAF0] bg-[#F5FAFC] flex flex-col items-center justify-center p-6 text-center gap-3">
        <MapPin className="text-[#087F8C]" size={32} />
        <p className="text-sm font-bold text-[#172B3A]">
          {language === "ar"
            ? "تعذر تحميل الخريطة التفاعلية حالياً."
            : "Unable to load interactive map right now."}
        </p>
        {mapLocationUrl && (
          <a
            href={mapLocationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#087F8C] text-white text-xs font-bold hover:bg-[#066974]"
          >
            <ExternalLink size={14} />
            {language === "ar" ? "فتح في خرائط Google" : "Open in Google Maps"}
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {mode === "picker" && (
        <div className="relative">
          <div className="relative flex items-center">
            <Search size={16} className="absolute right-3.5 text-[#718394] pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={
                language === "ar"
                  ? "ابحث عن عنوان المركز أو انقر على الخريطة لتحديد الموقع..."
                  : "Search clinic address or click on map..."
              }
              className="w-full bg-[#F5FAFC] border border-[#DFEAF0] rounded-xl pr-10 pl-4 py-2.5 text-sm font-bold text-[#172B3A] focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#25B8C7]/25 focus:border-[#087F8C]"
            />
          </div>
          {searching && (
            <p className="text-[11px] text-[#718394] mt-1 px-1">
              {language === "ar" ? "جاري البحث..." : "Searching..."}
            </p>
          )}
          {suggestions.length > 0 && (
            <div className="absolute z-20 mt-1 w-full bg-white border border-[#DFEAF0] rounded-xl shadow-lg max-h-48 overflow-y-auto">
              {suggestions.map((item, idx) => (
                <button
                  key={item.placePrediction?.placeId || idx}
                  type="button"
                  onClick={() => void handleSelectSuggestion(item)}
                  className="w-full text-right px-3.5 py-2.5 text-xs font-bold text-[#172B3A] hover:bg-[#F5FAFC] border-b last:border-b-0 border-[#DFEAF0] flex items-center gap-2"
                >
                  <MapPin size={14} className="text-[#087F8C] shrink-0" />
                  <span className="truncate">{item.placePrediction?.text?.text}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {lookupError && (
        <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          {lookupError}
        </p>
      )}

      <div className="w-full h-[380px] rounded-2xl overflow-hidden border border-[#DFEAF0]">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={initialCoords ?? REGION_FALLBACK_CENTER}
          defaultZoom={initialCoords ? 16 : 6}
          gestureHandling="greedy"
          internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
          onClick={handleMapClick}
          style={{ width: "100%", height: "100%" }}
        >
          {resolvedPlace && (
            <AdvancedMarker
              ref={markerRef}
              position={resolvedPlace.position}
              title={resolvedPlace.title}
              onClick={() => setInfoOpen(true)}
            >
              <Pin background="#087F8C" borderColor="#0B1F35" glyphColor="#FFFFFF" />
            </AdvancedMarker>
          )}

          {resolvedPlace && infoOpen && marker && (
            <InfoWindow anchor={marker} maxWidth={260} onCloseClick={() => setInfoOpen(false)}>
              <div className="p-1 text-right space-y-1" dir={language === "ar" ? "rtl" : "ltr"}>
                <p className="font-black text-sm text-[#172B3A]">{resolvedPlace.title}</p>
                {resolvedPlace.address && (
                  <p className="text-xs text-[#718394]">{resolvedPlace.address}</p>
                )}
                {(resolvedPlace.mapsUri || mapLocationUrl) && (
                  <a
                    href={resolvedPlace.mapsUri || mapLocationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#087F8C] hover:underline pt-1"
                  >
                    <Navigation size={12} />
                    {language === "ar" ? "الاتجاهات عبر خرائط Google" : "Directions in Google Maps"}
                  </a>
                )}
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </div>
    </div>
  );
};

export const ClinicGoogleMapModal: React.FC<ClinicGoogleMapModalProps> = ({
  isOpen,
  onClose,
  clinicName,
  addresses,
  mapLocationUrl,
  language = "ar",
  mode = "view",
  onSelectLocationUrl,
}) => {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? "";
  const [draftUrl, setDraftUrl] = useState(mapLocationUrl ?? "");

  useEffect(() => {
    setDraftUrl(mapLocationUrl ?? "");
  }, [mapLocationUrl, isOpen]);

  if (!isOpen) return null;

  const externalHref =
    draftUrl ||
    mapLocationUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([clinicName, addresses[0]].filter(Boolean).join(" "))}`;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-[#0B1F35]/65 backdrop-blur-xs animate-in fade-in duration-200"
      dir={language === "ar" ? "rtl" : "ltr"}
    >
      <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full p-6 border border-[#DFEAF0] space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#DFEAF0]">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#087F8C]/10 text-[#087F8C] flex items-center justify-center">
              <MapPin size={20} />
            </div>
            <div>
              <h3 className="text-base md:text-lg font-black text-[#172B3A]">
                {mode === "picker"
                  ? language === "ar"
                    ? "تحديد موقع المركز على الخريطة"
                    : "Pick Clinic Location on Map"
                  : language === "ar"
                    ? "موقعنا على خرائط Google"
                    : "Our Location on Google Maps"}
              </h3>
              {addresses[0] && (
                <p className="text-xs text-[#718394] font-semibold">{addresses[0]}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#718394] hover:bg-[#F5FAFC] hover:text-[#172B3A]"
            aria-label={language === "ar" ? "إغلاق" : "Close"}
          >
            <X size={20} />
          </button>
        </div>

        {apiKey ? (
          <APIProvider
            apiKey={apiKey}
            language={language}
            region="EG"
            libraries={["places", "marker"]}
          >
            <MapInner
              clinicName={clinicName}
              addresses={addresses}
              mapLocationUrl={mapLocationUrl}
              language={language}
              mode={mode}
              onDraftUrlChange={setDraftUrl}
            />
          </APIProvider>
        ) : (
          <div className="w-full h-[220px] rounded-2xl border border-[#DFEAF0] bg-[#F5FAFC] flex flex-col items-center justify-center p-6 text-center gap-3">
            <MapPin className="text-[#087F8C]" size={28} />
            <p className="text-sm font-bold text-[#172B3A]">
              {language === "ar"
                ? "الخريطة التفاعلية بانتظار ضبط مفتاح خرائط Google في إعدادات البيئة."
                : "Interactive map requires the Google Maps API key in environment settings."}
            </p>
            <a
              href={externalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#087F8C] text-white text-xs font-bold hover:bg-[#066974]"
            >
              <ExternalLink size={14} />
              {language === "ar" ? "فتح في خرائط Google" : "Open in Google Maps"}
            </a>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <a
            href={externalHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-xs font-bold text-[#087F8C] hover:underline"
          >
            <ExternalLink size={14} />
            {language === "ar" ? "فتح في خرائط Google" : "Open in Google Maps"}
          </a>
          <div className="flex items-center gap-2">
            {mode === "picker" && onSelectLocationUrl && draftUrl && (
              <button
                type="button"
                onClick={() => {
                  onSelectLocationUrl(draftUrl);
                  onClose();
                }}
                className="px-4 py-2 rounded-xl bg-[#087F8C] text-white text-xs font-black hover:bg-[#066974]"
              >
                {language === "ar" ? "اعتماد هذا الموقع" : "Use Selected Location"}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#DFEAF0] text-xs font-bold text-[#718394] hover:bg-[#F5FAFC]"
            >
              {language === "ar" ? "إغلاق" : "Close"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
