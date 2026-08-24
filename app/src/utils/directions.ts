import Constants from "expo-constants";

type LatLng = { latitude: number; longitude: number };

export interface RouteResult {
  coordinates: LatLng[];
  distanceKm: number;
  durationMinutes: number;
}

function decodePolyline(encoded: string): LatLng[] {
  const points: LatLng[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dlat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dlng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dlng;

    points.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return points;
}

const GOOGLE_MAPS_API_KEY: string | undefined =
  Constants.expoConfig?.android?.config?.googleMaps?.apiKey;

export async function getDrivingRoute(
  origin: LatLng,
  destination: LatLng
): Promise<RouteResult | null> {
  if (!GOOGLE_MAPS_API_KEY) {
    // Was console.warn — bumped to console.error so it's not silently missed.
    console.error("[Directions] No googleMaps.apiKey found in app config — falling back to straight line");
    return null;
  }

  const url =
    `https://maps.googleapis.com/maps/api/directions/json` +
    `?origin=${origin.latitude},${origin.longitude}` +
    `&destination=${destination.latitude},${destination.longitude}` +
    `&mode=driving&key=${GOOGLE_MAPS_API_KEY}`;

  try {
    const res = await fetch(url);
    const data = await res.json();

    if (data.status !== "OK" || !data.routes?.length) {
      // This is almost certainly where you're landing — log the full
      // status + error_message so we know exactly why Google rejected it.
      console.error("[Directions] API error:", data.status, "-", data.error_message ?? "(no error_message)");
      return null;
    }

    const route = data.routes[0];
    const leg = route.legs[0];

    return {
      coordinates: decodePolyline(route.overview_polyline.points),
      distanceKm: leg.distance.value / 1000,
      durationMinutes: Math.round(leg.duration.value / 60),
    };
  } catch (err) {
    console.error("[Directions] Fetch failed:", err);
    return null;
  }
}