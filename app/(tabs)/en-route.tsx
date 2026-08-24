import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, TouchableOpacity, Alert } from "react-native";
import MapView, { Marker, Polyline, Region } from "react-native-maps";
import { TechColors, TechSpacing } from "../src/components/theme";
import { haversineKm, estimateEtaMinutes } from "../src/utils/location";
import { getDrivingRoute } from "../src/utils/directions";

const REROUTE_THRESHOLD_KM = 0.15; // re-fetch route once tech has moved ~150m

export default function TechTrackingScreen() {
  const { destLat, destLng, jobId } = useLocalSearchParams<{
    destLat: string;
    destLng: string;
    jobId: string;
  }>();

  const destination = {
    latitude: parseFloat(destLat),
    longitude: parseFloat(destLng),
  };

  const [current, setCurrent] = useState<{ latitude: number; longitude: number } | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [routeCoords, setRouteCoords] = useState<{ latitude: number; longitude: number }[] | null>(null);
  const [apiDistanceKm, setApiDistanceKm] = useState<number | null>(null);
  const [apiDurationMin, setApiDurationMin] = useState<number | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const watchRef = useRef<Location.LocationSubscription | null>(null);
  const lastRoutedFrom = useRef<{ latitude: number; longitude: number } | null>(null);

  const fetchRoute = async (origin: { latitude: number; longitude: number }) => {
    setRouteLoading(true);
    const result = await getDrivingRoute(origin, destination);
    setRouteLoading(false);

    if (result) {
      setRouteCoords(result.coordinates);
      setApiDistanceKm(result.distanceKm);
      setApiDurationMin(result.durationMinutes);
      lastRoutedFrom.current = origin;
    } else {
      setRouteCoords(null);
      setApiDistanceKm(null);
      setApiDurationMin(null);
    }
  };

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Permission needed", "Enable location to start navigation.");
        return;
      }

      const initial = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (cancelled) return;

      const startCoords = { latitude: initial.coords.latitude, longitude: initial.coords.longitude };
      setCurrent(startCoords);
      setRegion(fitRegion(startCoords, destination));
      fetchRoute(startCoords);

      watchRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: 5000,
          distanceInterval: 15,
        },
        (loc) => {
          const point = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
          setCurrent(point);

          const movedKm = lastRoutedFrom.current
            ? haversineKm(
                lastRoutedFrom.current.latitude,
                lastRoutedFrom.current.longitude,
                point.latitude,
                point.longitude
              )
            : Infinity;

          if (movedKm >= REROUTE_THRESHOLD_KM) {
            fetchRoute(point);
          }
        }
      );
    })();

    return () => {
      cancelled = true;
      watchRef.current?.remove();
    };
  }, []);

  const straightDistanceKm = current
    ? haversineKm(current.latitude, current.longitude, destination.latitude, destination.longitude)
    : null;

  const distanceKm = apiDistanceKm ?? straightDistanceKm;
  const etaMinutes = apiDurationMin ?? (straightDistanceKm != null ? estimateEtaMinutes(straightDistanceKm) : null);
  const isEstimate = apiDistanceKm == null;

  if (!current || !region) {
    return (
      <View style={[styles.container, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color: TechColors.text2 }}>Getting your location...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <MapView
        style={styles.map}
        initialRegion={region}
        showsUserLocation
        showsMyLocationButton
        showsPointsOfInterest={false}
      >
        <Marker coordinate={current} pinColor={TechColors.brand} title="You" />
        <Marker coordinate={destination} pinColor="red" title="Job site" />
        {routeCoords ? (
          <Polyline coordinates={routeCoords} strokeColor={TechColors.brand} strokeWidth={4} />
        ) : (
          <Polyline
            coordinates={[current, destination]}
            strokeColor={TechColors.brand}
            strokeWidth={3}
            lineDashPattern={[6, 4]}
          />
        )}
      </MapView>

      <View style={styles.infoBar}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={styles.infoText}>
              {distanceKm != null ? `${distanceKm.toFixed(1)} km` : "—"} away · ETA {etaMinutes ?? "—"} min
            </Text>
            <TouchableOpacity onPress={() => setShowInfo((v) => !v)}>
              <Text style={styles.infoIcon}>ⓘ</Text>
            </TouchableOpacity>
          </View>

          {isEstimate && (
            <Text style={styles.estimateNote}>
              Straight-line estimate — live route unavailable
              {routeLoading ? " · retrying…" : ""}
            </Text>
          )}
        </View>

        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backText}>Close</Text>
        </TouchableOpacity>
      </View>

      {showInfo && (
        <View style={styles.explainerCard}>
          <TouchableOpacity style={styles.explainerClose} onPress={() => setShowInfo(false)}>
            <Text style={{ color: TechColors.text2, fontSize: 13 }}>✕</Text>
          </TouchableOpacity>

          <Text style={styles.explainerTitle}>How this is calculated</Text>

          <Text style={styles.explainerLabel}>
            {isEstimate ? "Currently showing: Straight-line estimate" : "Currently showing: Real driving route"}
          </Text>

          <Text style={styles.explainerBody}>
            <Text style={{ fontWeight: "600" }}>Straight-line estimate: </Text>
            We measure the direct distance between two GPS points — like stretching
            a string across a map between you and the job site, ignoring roads and
            turns entirely. Time is guessed from that distance using a rough average
            city speed. It's fast and always works, but it's not what you'll actually
            drive.
          </Text>

          <Text style={[styles.explainerBody, { marginTop: 8 }]}>
            <Text style={{ fontWeight: "600" }}>Real driving route: </Text>
            When available, we ask Google's{" "}
            <Text style={{ fontWeight: "600" }}>Directions API</Text> (Google Maps
            Platform) for the actual road path a car would take — following real
            streets, one-way rules, and turns — along with a realistic driving time
            based on typical road speeds. This is more accurate but needs a working
            connection to Google's servers.
          </Text>
        </View>
      )}
    </View>
  );
}

function fitRegion(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): Region {
  const latDelta = Math.abs(a.latitude - b.latitude) * 1.8 || 0.02;
  const lngDelta = Math.abs(a.longitude - b.longitude) * 1.8 || 0.02;
  return {
    latitude: (a.latitude + b.latitude) / 2,
    longitude: (a.longitude + b.longitude) / 2,
    latitudeDelta: Math.max(latDelta, 0.01),
    longitudeDelta: Math.max(lngDelta, 0.01),
  };
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { flex: 1 },
  infoBar: {
    position: "absolute",
    bottom: 20,
    left: TechSpacing.lg,
    right: TechSpacing.lg,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 14,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 6,
    elevation: 5,
  },
  infoText: { fontSize: 13, fontWeight: "600", color: TechColors.text },
  infoIcon: { fontSize: 13, color: TechColors.text2 },
  estimateNote: { fontSize: 11, color: "#B45309", marginTop: 3 },
  backBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: TechColors.brand, borderRadius: 8 },
  backText: { color: "#fff", fontWeight: "600", fontSize: 12 },
  explainerCard: {
    position: "absolute",
    bottom: 90,
    left: TechSpacing.lg,
    right: TechSpacing.lg,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 16,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 8,
    elevation: 6,
  },
  explainerClose: {
    position: "absolute",
    top: 10,
    right: 10,
    padding: 4,
  },
  explainerTitle: { fontSize: 14, fontWeight: "700", color: TechColors.text, marginBottom: 8 },
  explainerLabel: { fontSize: 12, fontWeight: "600", color: TechColors.brand, marginBottom: 8 },
  explainerBody: { fontSize: 12, color: TechColors.text2, lineHeight: 18 },
});