import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapLibreMap,
  Marker,
  type CameraRef,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import type {FeatureCollection, LineString} from 'geojson';
import {commonStyles} from '../components';
import {colors} from '../theme';
import type {Coordinates, Order, RiderLocation} from '../types';
import {haversineDistanceMeters} from '../utils';

const imphal: Coordinates = {latitude: 24.817, longitude: 93.9368};
const ROUTE_REQUEST_INTERVAL_MS = 10_000;
const CAMERA_MOVE_THRESHOLD_METERS = 50;

const mapStyle: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {'background-color': '#f3eee6'},
    },
    {id: 'osm', type: 'raster', source: 'osm'},
  ],
};

function customerCoordinates(order: Order): Coordinates | null {
  const latitude = order.delivery_details?.latitude;
  const longitude = order.delivery_details?.longitude;
  return typeof latitude === 'number' && typeof longitude === 'number'
    ? {latitude, longitude}
    : null;
}

export function OrderTrackingMap({
  order,
  riderLocation,
}: {
  order: Order;
  riderLocation?: RiderLocation;
}) {
  const cameraRef = useRef<CameraRef>(null);
  const cameraFixRef = useRef<{orderId: string; coordinates: Coordinates} | null>(null);
  const mountedRef = useRef(true);
  const routeControllerRef = useRef<AbortController | null>(null);
  const routeRequestKeyRef = useRef('');
  const nextRouteRequestRef = useRef(0);
  const [route, setRoute] = useState<FeatureCollection<LineString> | null>(null);
  const [routeStatus, setRouteStatus] = useState('Waiting for the rider GPS location.');
  const destination = customerCoordinates(order);
  const riderLatitude = riderLocation?.latitude;
  const riderLongitude = riderLocation?.longitude;
  const destinationLatitude = destination?.latitude;
  const destinationLongitude = destination?.longitude;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      routeControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    nextRouteRequestRef.current = 0;
    routeRequestKeyRef.current = '';
    setRoute(null);
  }, [order.id]);

  useEffect(() => {
    if (riderLatitude === undefined || riderLongitude === undefined) {
      cameraFixRef.current = null;
      return;
    }
    const coordinates = {latitude: riderLatitude, longitude: riderLongitude};
    const previous = cameraFixRef.current?.orderId === order.id
      ? cameraFixRef.current.coordinates
      : null;
    if (previous && haversineDistanceMeters(previous, coordinates) < CAMERA_MOVE_THRESHOLD_METERS) {
      return;
    }
    cameraFixRef.current = {orderId: order.id, coordinates};
    cameraRef.current?.easeTo({
      center: [riderLongitude, riderLatitude],
      ...(previous ? {} : {zoom: 15}),
      duration: 400,
    });
  }, [order.id, riderLatitude, riderLongitude]);

  useEffect(() => {
    if (
      riderLatitude === undefined ||
      riderLongitude === undefined ||
      destinationLatitude === undefined ||
      destinationLongitude === undefined
    ) {
      nextRouteRequestRef.current = 0;
      routeRequestKeyRef.current = '';
      setRoute(null);
      setRouteStatus(
        destinationLatitude === undefined || destinationLongitude === undefined
          ? 'Add a delivery pin at checkout to see the road route.'
          : 'Waiting for the rider GPS location.',
      );
      return;
    }

    const requestKey = `${order.id}:${riderLongitude},${riderLatitude};${destinationLongitude},${destinationLatitude}`;
    routeRequestKeyRef.current = requestKey;
    setRouteStatus('Live rider location. Updating road route...');
    const delay = Math.max(0, nextRouteRequestRef.current - Date.now());
    const timeout = setTimeout(async () => {
      const controller = new AbortController();
      routeControllerRef.current?.abort();
      routeControllerRef.current = controller;
      nextRouteRequestRef.current = Date.now() + ROUTE_REQUEST_INTERVAL_MS;
      const origin = `${riderLongitude},${riderLatitude}`;
      const target = `${destinationLongitude},${destinationLatitude}`;
      try {
        const response = await fetch(
          `https://router.project-osrm.org/route/v1/driving/${origin};${target}?overview=full&geometries=geojson`,
          {signal: controller.signal},
        );
        const result = (await response.json()) as {
          code?: string;
          routes?: {geometry?: {coordinates?: [number, number][]}}[];
        };
        const coordinates = result.routes?.[0]?.geometry?.coordinates;
        if (!response.ok || result.code !== 'Ok' || !coordinates?.length) {
          throw new Error('Route unavailable');
        }
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          routeRequestKeyRef.current !== requestKey
        ) return;
        setRoute({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {type: 'LineString', coordinates},
            },
          ],
        });
        setRouteStatus('Live rider location and road route.');
      } catch {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          routeRequestKeyRef.current !== requestKey
        ) return;
        setRouteStatus('Road route is unavailable. Live rider location is still shown.');
      }
    }, delay);
    return () => clearTimeout(timeout);
  }, [order.id, destinationLatitude, destinationLongitude, riderLatitude, riderLongitude]);

  const center = riderLocation || destination || imphal;
  return (
    <View style={styles.container}>
      <MapLibreMap style={styles.map} mapStyle={mapStyle}>
        <Camera
          ref={cameraRef}
          initialViewState={{center: [center.longitude, center.latitude], zoom: 14}}
        />
        {destination ? (
          <Marker lngLat={[destination.longitude, destination.latitude]}>
            <View style={[styles.marker, styles.destinationMarker]}>
              <View style={styles.markerDot} />
            </View>
          </Marker>
        ) : null}
        {riderLocation ? (
          <Marker lngLat={[riderLocation.longitude, riderLocation.latitude]}>
            <View style={styles.marker}>
              <View style={styles.markerDot} />
            </View>
          </Marker>
        ) : null}
        {route ? <GeoJSONSource id="delivery-route" data={route} /> : null}
        {route ? (
          <Layer
            id="delivery-route-line"
            source="delivery-route"
            type="line"
            paint={{
              'line-color': colors.orange,
              'line-width': 4,
              'line-opacity': 0.85,
            }}
          />
        ) : null}
      </MapLibreMap>
      <Text style={[commonStyles.muted, styles.status]}>{routeStatus}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
  },
  map: {
    borderRadius: 12,
    height: 240,
    overflow: 'hidden',
  },
  marker: {
    alignItems: 'center',
    backgroundColor: colors.orange,
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  destinationMarker: {
    backgroundColor: colors.green,
  },
  markerDot: {
    backgroundColor: '#ffffff',
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  status: {
    marginTop: 8,
  },
});
