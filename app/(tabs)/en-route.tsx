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

  const watchRef = useRef<Location.LocationSubscription | null>(null);
  const lastRoutedFrom = useRef<{ latitude: number; longitude: number } | null>(null);

  // Fetches (or re-fetches) the driving route from current position to destination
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
      // Fall back: no route available, clear so we render straight polyline instead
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

          // Only hit the Directions API again once the tech has moved far enough
          // that the previous route is stale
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

  // Prefer real road distance/ETA from Google; fall back to straight-line estimate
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
        <Text style={styles.infoText}>
          {distanceKm != null ? `${distanceKm.toFixed(1)} km` : "—"} away · ETA {etaMinutes ?? "—"} min
          {isEstimate ? " (estimate)" : ""}
          {routeLoading ? " · updating route…" : ""}
        </Text>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backText}>Close</Text>
        </TouchableOpacity>
      </View>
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
  backBtn: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: TechColors.brand, borderRadius: 8 },
  backText: { color: "#fff", fontWeight: "600", fontSize: 12 },
});