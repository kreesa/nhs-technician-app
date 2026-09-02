import Constants from "expo-constants";

type LatLng = {
  latitude: number;
  longitude: number;
};

export interface RouteResult {
  coordinates: LatLng[];
  distanceKm: number;
  durationMinutes: number;
}

const GOOGLE_MAPS_API_KEY: string | undefined =
  // Constants.expoConfig?.android?.config?.googleMaps?.apiKey;
    //   fix(maps): expose Google Maps key via extra for JS runtime access

    // android.config.googleMaps.apiKey wasn't reliably readable through
    // Constants.expoConfig in production builds. Added a copy under
    // expo.extra so JS code (Routes API calls) can read it consistently
    // across expo start and built APKs.
  Constants.expoConfig?.extra?.googleMapsApiKey;

/**
 * Google Maps Routes API
 *
 * Calculates a driving route between two coordinates.
 */
export async function getDrivingRoute(
  origin: LatLng,
  destination: LatLng
): Promise<RouteResult | null> {
  if (!GOOGLE_MAPS_API_KEY) {
    console.error(
      "[Directions] No Google Maps API key found in app config."
    );

    return null;
  }

  const url =
    "https://routes.googleapis.com/directions/v2:computeRoutes";

  const body = {
    origin: {
      location: {
        latLng: {
          latitude: origin.latitude,
          longitude: origin.longitude,
        },
      },
    },

    destination: {
      location: {
        latLng: {
          latitude: destination.latitude,
          longitude: destination.longitude,
        },
      },
    },

    travelMode: "DRIVE",

    routingPreference: "TRAFFIC_AWARE",

    languageCode: "en-US",

    units: "METRIC",
  };

  try {
    const response = await fetch(url, {
      method: "POST",

      headers: {
        "Content-Type": "application/json",

        "X-Goog-Api-Key": GOOGLE_MAPS_API_KEY,

        "X-Goog-FieldMask":
          "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline",
      },

      body: JSON.stringify(body),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error(
        "[Directions] Routes API error:",
        response.status,
        data?.error?.message ?? data
      );

      return null;
    }

    if (!data.routes?.length) {
      console.error(
        "[Directions] No route returned by Routes API."
      );

      return null;
    }

    const route = data.routes[0];

    /*
     * Distance
     *
     * Routes API returns distance in meters.
     */
    const distanceMeters = route.distanceMeters ?? 0;

    /*
     * Duration
     *
     * Routes API returns duration as a protobuf duration string.
     *
     * Example:
     * "123s"
     * "123.456s"
     */
    const durationSeconds = parseDuration(route.duration);

    /*
     * Encoded polyline returned by Routes API.
     *
     * Routes API uses Google's standard encoded polyline format,
     * which we decode below for react-native-maps.
     */
    const encodedPolyline =
      route.polyline?.encodedPolyline;

    if (!encodedPolyline) {
      console.error(
        "[Directions] Route returned without polyline."
      );

      return null;
    }

    const coordinates = decodePolyline(encodedPolyline);

    if (!coordinates.length) {
      console.error(
        "[Directions] Failed to decode route polyline."
      );

      return null;
    }

    return {
      coordinates,

      distanceKm: distanceMeters / 1000,

      durationMinutes: Math.round(
        durationSeconds / 60
      ),
    };
  } catch (error) {
    console.error(
      "[Directions] Fetch failed:",
      error
    );

    return null;
  }
}

/**
 * Convert Google's protobuf Duration format into seconds.
 *
 * Examples:
 *
 * "120s"       -> 120
 * "120.5s"     -> 120.5
 * "3600s"      -> 3600
 */
function parseDuration(
  duration: string | undefined
): number {
  if (!duration) {
    return 0;
  }

  const seconds = parseFloat(
    duration.replace("s", "")
  );

  return Number.isFinite(seconds)
    ? seconds
    : 0;
}

/**
 * Decode Google's encoded polyline.
 *
 * Returns coordinates compatible with react-native-maps.
 */
function decodePolyline(
  encoded: string
): LatLng[] {
  const points: LatLng[] = [];

  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;

    /*
     * Decode latitude
     */
    do {
      byte = encoded.charCodeAt(index++) - 63;

      result |=
        (byte & 0x1f) << shift;

      shift += 5;
    } while (byte >= 0x20);

    const deltaLatitude =
      result & 1
        ? ~(result >> 1)
        : result >> 1;

    latitude += deltaLatitude;

    /*
     * Decode longitude
     */
    shift = 0;
    result = 0;

    do {
      byte = encoded.charCodeAt(index++) - 63;

      result |=
        (byte & 0x1f) << shift;

      shift += 5;
    } while (byte >= 0x20);

    const deltaLongitude =
      result & 1
        ? ~(result >> 1)
        : result >> 1;

    longitude += deltaLongitude;

    points.push({
      latitude: latitude / 1e5,
      longitude: longitude / 1e5,
    });
  }

  return points;
}