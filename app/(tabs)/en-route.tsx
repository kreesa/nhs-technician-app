import * as Location from "expo-location";
import { router, useLocalSearchParams } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Alert,
} from "react-native";
import MapView, {
  Marker,
  Polyline,
  Region,
} from "react-native-maps";

import {
  TechColors,
  TechSpacing,
} from "../src/components/theme";

import {
  haversineKm,
  estimateEtaMinutes,
} from "../src/utils/location";

import {
  getDrivingRoute,
} from "../src/utils/directions";

type LatLng = {
  latitude: number;
  longitude: number;
};

/*
 * Recalculate the route after the technician
 * has moved approximately 500 meters.
 *
 * GPS itself still updates every ~5 seconds / 15m,
 * but we don't call Google's Routes API every time.
 */
const REROUTE_THRESHOLD_KM = 0.5;

export default function TechTrackingScreen() {
  const {
    destLat,
    destLng,
    jobId,
  } = useLocalSearchParams<{
    destLat: string;
    destLng: string;
    jobId: string;
  }>();

  /*
   * Destination/job location.
   */
  const destination: LatLng = {
    latitude: parseFloat(destLat),
    longitude: parseFloat(destLng),
  };

  /*
   * Current technician location.
   */
  const [current, setCurrent] =
    useState<LatLng | null>(null);

  /*
   * Initial map region.
   */
  const [region, setRegion] =
    useState<Region | null>(null);

  /*
   * Actual road route returned by
   * Google Routes API.
   */
  const [routeCoords, setRouteCoords] =
    useState<LatLng[] | null>(null);

  /*
   * Distance returned by Google.
   */
  const [apiDistanceKm, setApiDistanceKm] =
    useState<number | null>(null);

  /*
   * Duration returned by Google.
   */
  const [apiDurationMin, setApiDurationMin] =
    useState<number | null>(null);

  /*
   * Indicates that a route request is
   * currently being processed.
   */
  const [routeLoading, setRouteLoading] =
    useState(false);

  /*
   * Information popup.
   */
  const [showInfo, setShowInfo] =
    useState(false);

  /*
   * GPS watcher.
   */
  const watchRef =
    useRef<Location.LocationSubscription | null>(null);

  /*
   * Location from which the last successful
   * route calculation was made.
   */
  const lastRoutedFrom =
    useRef<LatLng | null>(null);

  /*
   * Prevent multiple Routes API requests
   * from running simultaneously.
   */
  const routingInProgress =
    useRef(false);

  /**
   * Request a driving route from Google.
   */
  const fetchRoute = async (
    origin: LatLng
  ) => {
    /*
     * Don't make another request while one
     * is already running.
     */
    if (routingInProgress.current) {
      return;
    }

    routingInProgress.current = true;
    setRouteLoading(true);

    try {
      const result =
        await getDrivingRoute(
          origin,
          destination
        );

      if (result) {
        /*
         * Successfully received a route.
         */
        setRouteCoords(
          result.coordinates
        );

        setApiDistanceKm(
          result.distanceKm
        );

        setApiDurationMin(
          result.durationMinutes
        );

        /*
         * This becomes the starting point
         * for the next reroute threshold.
         */
        lastRoutedFrom.current =
          origin;

        console.log(
          `[Directions] Route updated: ${result.distanceKm.toFixed(
            2
          )} km, ${result.durationMinutes} min`
        );
      } else {
        /*
         * IMPORTANT:
         *
         * Keep the previous successful route.
         *
         * A temporary API/network failure
         * shouldn't make the map fall back
         * to a straight line.
         */
        console.warn(
          "[Directions] Unable to update route. Keeping previous route."
        );
      }
    } catch (error) {
      console.error(
        "[Directions] Route fetch failed:",
        error
      );
    } finally {
      routingInProgress.current = false;
      setRouteLoading(false);
    }
  };

  /**
   * Start location tracking.
   */
  useEffect(() => {
    let cancelled = false;

    const startTracking =
      async () => {
        try {
          /*
           * Request location permission.
           */
          const {
            status,
          } =
            await Location.requestForegroundPermissionsAsync();

          if (status !== "granted") {
            Alert.alert(
              "Permission needed",
              "Enable location to start navigation."
            );

            return;
          }

          /*
           * Get the technician's initial
           * position.
           */
          const initial =
            await Location.getCurrentPositionAsync(
              {
                accuracy:
                  Location.Accuracy.High,
              }
            );

          if (cancelled) {
            return;
          }

          const startCoords: LatLng = {
            latitude:
              initial.coords.latitude,

            longitude:
              initial.coords.longitude,
          };

          setCurrent(startCoords);

          /*
           * Initially display both the
           * technician and destination.
           */
          setRegion(
            fitRegion(
              startCoords,
              destination
            )
          );

          /*
           * Get the first road route.
           */
          await fetchRoute(
            startCoords
          );

          if (cancelled) {
            return;
          }

          /*
           * Start continuous GPS tracking.
           */
          watchRef.current =
            await Location.watchPositionAsync(
              {
                /*
                 * High accuracy for technician
                 * navigation.
                 */
                accuracy:
                  Location.Accuracy.High,

                /*
                 * Receive GPS updates roughly
                 * every 5 seconds.
                 */
                timeInterval: 5000,

                /*
                 * Also receive an update when
                 * moving approximately 15m.
                 */
                distanceInterval: 15,
              },

              (location) => {
                if (cancelled) {
                  return;
                }

                const point: LatLng = {
                  latitude:
                    location.coords
                      .latitude,

                  longitude:
                    location.coords
                      .longitude,
                };

                /*
                 * Update technician marker.
                 */
                setCurrent(point);

                /*
                 * Determine how far the technician
                 * has moved since the last successful
                 * route calculation.
                 */
                const movedKm =
                  lastRoutedFrom.current
                    ? haversineKm(
                        lastRoutedFrom
                          .current
                          .latitude,

                        lastRoutedFrom
                          .current
                          .longitude,

                        point.latitude,
                        point.longitude
                      )
                    : Infinity;

                /*
                 * Recalculate the road route after
                 * approximately 500 meters.
                 */
                if (
                  movedKm >=
                  REROUTE_THRESHOLD_KM
                ) {
                  fetchRoute(point);
                }
              }
            );
        } catch (error) {
          console.error(
            "[Location] Tracking failed:",
            error
          );

          if (!cancelled) {
            Alert.alert(
              "Location error",
              "Unable to get your current location."
            );
          }
        }
      };

    startTracking();

    /*
     * Cleanup GPS watcher when leaving
     * the screen.
     */
    return () => {
      cancelled = true;

      watchRef.current?.remove();

      watchRef.current = null;
    };
  }, []);

  /*
   * Calculate direct distance between
   * technician and destination.
   *
   * Used only as a fallback.
   */
  const straightDistanceKm =
    current
      ? haversineKm(
          current.latitude,
          current.longitude,
          destination.latitude,
          destination.longitude
        )
      : null;

  /*
   * Prefer Google's actual road distance.
   *
   * If no successful route exists yet,
   * use straight-line distance.
   */
  const distanceKm =
    apiDistanceKm ??
    straightDistanceKm;

  /*
   * Prefer Google's driving duration.
   *
   * Otherwise use the local estimate.
   */
  const etaMinutes =
    apiDurationMin ??
    (straightDistanceKm != null
      ? estimateEtaMinutes(
          straightDistanceKm
        )
      : null);

  /*
   * True when Google has not returned
   * a successful route yet.
   */
  const isEstimate =
    apiDistanceKm == null;

  /*
   * Wait for the initial GPS position
   * and map region.
   */
  if (!current || !region) {
    return (
      <View
        style={[
          styles.container,
          {
            alignItems: "center",
            justifyContent:
              "center",
          },
        ]}
      >
        <Text
          style={{
            color:
              TechColors.text2,
          }}
        >
          Getting your location...
        </Text>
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
        {/*
         * Technician marker.
         */}
        <Marker
          coordinate={current}
          pinColor={
            TechColors.brand
          }
          title="You"
        />

        {/*
         * Customer/job marker.
         */}
        <Marker
          coordinate={destination}
          pinColor="red"
          title="Job site"
        />

        {/*
         * Google road route.
         *
         * If no successful route exists yet,
         * show a dashed straight line.
         */}
        {routeCoords &&
        routeCoords.length > 0 ? (
          <Polyline
            coordinates={routeCoords}
            strokeColor={
              TechColors.brand
            }
            strokeWidth={4}
          />
        ) : (
          <Polyline
            coordinates={[
              current,
              destination,
            ]}
            strokeColor={
              TechColors.brand
            }
            strokeWidth={3}
            lineDashPattern={[
              6,
              4,
            ]}
          />
        )}
      </MapView>

      {/*
       * Bottom information bar.
       */}
      <View style={styles.infoBar}>
        <View style={{ flex: 1 }}>
          <View
            style={{
              flexDirection:
                "row",
              alignItems:
                "center",
              gap: 6,
            }}
          >
            <Text
              style={styles.infoText}
            >
              {distanceKm != null
                ? `${distanceKm.toFixed(
                    1
                  )} km`
                : "—"}{" "}
              away · ETA{" "}
              {etaMinutes ?? "—"} min
            </Text>

            <TouchableOpacity
              onPress={() =>
                setShowInfo(
                  (value) =>
                    !value
                )
              }
            >
              <Text
                style={
                  styles.infoIcon
                }
              >
                ⓘ
              </Text>
            </TouchableOpacity>
          </View>

          {/*
           * Only show the straight-line
           * warning when no successful
           * Google route exists.
           */}
          {isEstimate && (
            <Text
              style={
                styles.estimateNote
              }
            >
              Straight-line estimate —
              live route unavailable
              {routeLoading
                ? " · retrying…"
                : ""}
            </Text>
          )}

          {/*
           * Show this while updating an
           * already successful route.
           */}
          {!isEstimate &&
            routeLoading && (
              <Text
                style={
                  styles.routeUpdatingNote
                }
              >
                Updating route…
              </Text>
            )}
        </View>

        <TouchableOpacity
          style={styles.backBtn}
          onPress={() =>
            router.back()
          }
        >
          <Text
            style={styles.backText}
          >
            Close
          </Text>
        </TouchableOpacity>
      </View>

      {/*
       * Information card.
       */}
      {showInfo && (
        <View
          style={
            styles.explainerCard
          }
        >
          <TouchableOpacity
            style={
              styles.explainerClose
            }
            onPress={() =>
              setShowInfo(false)
            }
          >
            <Text
              style={{
                color:
                  TechColors.text2,
                fontSize: 13,
              }}
            >
              ✕
            </Text>
          </TouchableOpacity>

          <Text
            style={
              styles.explainerTitle
            }
          >
            How this is calculated
          </Text>

          <Text
            style={
              styles.explainerLabel
            }
          >
            {isEstimate
              ? "Currently showing: Straight-line estimate"
              : "Currently showing: Real driving route"}
          </Text>

          <Text
            style={
              styles.explainerBody
            }
          >
            <Text
              style={{
                fontWeight:
                  "600",
              }}
            >
              Straight-line estimate:{" "}
            </Text>

            We measure the direct
            distance between two
            GPS points — like
            stretching a string
            across a map between
            you and the job site,
            ignoring roads and turns
            entirely. Time is guessed
            from that distance using
            a rough average city
            speed. It's fast and
            always works, but it's
            not what you'll actually
            drive.
          </Text>

          <Text
            style={[
              styles.explainerBody,
              {
                marginTop: 8,
              },
            ]}
          >
            <Text
              style={{
                fontWeight:
                  "600",
              }}
            >
              Real driving route:{" "}
            </Text>

            When available, we ask
            Google's{" "}
            <Text
              style={{
                fontWeight:
                  "600",
              }}
            >
              Routes API
            </Text>{" "}
            for the actual road path
            a vehicle would take —
            following real streets,
            turns, and road
            restrictions — along with
            the estimated driving time.
          </Text>

          <Text
            style={[
              styles.explainerBody,
              {
                marginTop: 8,
              },
            ]}
          >
            The route is automatically
            refreshed after the
            technician has travelled
            approximately 500 meters,
            helping reduce unnecessary
            routing requests while
            still keeping the route
            reasonably current.
          </Text>
        </View>
      )}
    </View>
  );
}

/**
 * Calculate an initial map region
 * containing both points.
 */
function fitRegion(
  a: LatLng,
  b: LatLng
): Region {
  const latDelta =
    Math.abs(
      a.latitude - b.latitude
    ) * 1.8 || 0.02;

  const lngDelta =
    Math.abs(
      a.longitude - b.longitude
    ) * 1.8 || 0.02;

  return {
    latitude:
      (a.latitude + b.latitude) /
      2,

    longitude:
      (a.longitude + b.longitude) /
      2,

    latitudeDelta:
      Math.max(
        latDelta,
        0.01
      ),

    longitudeDelta:
      Math.max(
        lngDelta,
        0.01
      ),
  };
}

const styles =
  StyleSheet.create({
    container: {
      flex: 1,
    },

    map: {
      flex: 1,
    },

    infoBar: {
      position: "absolute",
      bottom: 20,
      left: TechSpacing.lg,
      right: TechSpacing.lg,

      backgroundColor: "#fff",

      borderRadius: 14,

      padding: 14,

      flexDirection:
        "row",

      justifyContent:
        "space-between",

      alignItems:
        "center",

      shadowColor: "#000",

      shadowOpacity: 0.15,

      shadowOffset: {
        width: 0,
        height: 3,
      },

      shadowRadius: 6,

      elevation: 5,
    },

    infoText: {
      fontSize: 13,
      fontWeight: "600",
      color: TechColors.text,
    },

    infoIcon: {
      fontSize: 13,
      color: TechColors.text2,
    },

    estimateNote: {
      fontSize: 11,
      color: "#B45309",
      marginTop: 3,
    },

    routeUpdatingNote: {
      fontSize: 11,
      color: TechColors.text2,
      marginTop: 3,
    },

    backBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,

      backgroundColor:
        TechColors.brand,

      borderRadius: 8,
    },

    backText: {
      color: "#fff",
      fontWeight: "600",
      fontSize: 12,
    },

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

      shadowOffset: {
        width: 0,
        height: 4,
      },

      shadowRadius: 8,

      elevation: 6,
    },

    explainerClose: {
      position: "absolute",

      top: 10,
      right: 10,

      padding: 4,
    },

    explainerTitle: {
      fontSize: 14,
      fontWeight: "700",

      color: TechColors.text,

      marginBottom: 8,
    },

    explainerLabel: {
      fontSize: 12,
      fontWeight: "600",

      color: TechColors.brand,

      marginBottom: 8,
    },

    explainerBody: {
      fontSize: 12,

      color: TechColors.text2,

      lineHeight: 18,
    },
  });