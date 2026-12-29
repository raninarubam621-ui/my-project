import React, {useEffect, useRef, useState} from 'react';
import {
  Image,
  Linking,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import {
  Camera,
  Map as MapLibreMap,
  Marker,
  type CameraRef,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import {launchImageLibrary} from 'react-native-image-picker';
import {AppButton, AppModal, Field, commonStyles} from '../components';
import {colors} from '../theme';
import type {Coordinates, DeliveryAddress} from '../types';
import {googleMapsSearchUrl} from '../utils';

const imphal: Coordinates = {latitude: 24.817, longitude: 93.9368};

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

export function LocationScreen({
  visible,
  initialAddress,
  initialCoordinates,
  initialPhotos,
  onClose,
  onSave,
}: {
  visible: boolean;
  initialAddress: DeliveryAddress;
  initialCoordinates: Coordinates | null;
  initialPhotos: string[];
  onClose: () => void;
  onSave: (
    address: DeliveryAddress,
    coordinates: Coordinates | null,
    photos: string[],
  ) => void;
}) {
  const [address, setAddress] = useState<DeliveryAddress>(initialAddress);
  const [coordinates, setCoordinates] = useState<Coordinates | null>(
    initialCoordinates,
  );
  const [photos, setPhotos] = useState<string[]>(initialPhotos);
  const [status, setStatus] = useState(
    'Map centered on Imphal. Select a point or use GPS.',
  );
  const [locating, setLocating] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const cameraRef = useRef<CameraRef>(null);

  useEffect(() => {
    if (!visible) return;
    setAddress(initialAddress);
    setCoordinates(initialCoordinates);
    setPhotos(initialPhotos);
    setStatus('Map centered on Imphal. Select a point or use GPS.');
    setExpanded(false);
  }, [visible, initialAddress, initialCoordinates, initialPhotos]);

  useEffect(() => {
    if (!visible || !coordinates) return;
    cameraRef.current?.easeTo({
      center: [coordinates.longitude, coordinates.latitude],
      zoom: 15,
      duration: 300,
    });
  }, [coordinates, visible]);

  const updateAddress = (key: keyof DeliveryAddress, value: string) => {
    setAddress(current => ({...current, [key]: value}));
  };

  const selectCoordinates = (next: Coordinates, message: string) => {
    setCoordinates(next);
    setStatus(message);
  };

  const useCurrentLocation = async () => {
    setLocating(true);
    setStatus('Finding your current location...');
    try {
      if (Platform.OS === 'android') {
        const permission = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        );
        if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
          throw new Error('Location permission was denied.');
        }
      }
      Geolocation.getCurrentPosition(
        position => {
          setLocating(false);
          selectCoordinates(
            {
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            },
            'GPS fix found. Find a nearby landmark in Google Maps, add it below, then confirm.',
          );
        },
        error => {
          setLocating(false);
          setStatus(
            error.code === error.PERMISSION_DENIED
              ? 'Location permission was denied. Allow location access or select a point on the map.'
              : 'Your current location could not be determined. Try again or select a point on the map.',
          );
        },
        {enableHighAccuracy: true, timeout: 15000, maximumAge: 0},
      );
    } catch (error) {
      setLocating(false);
      setStatus(error instanceof Error ? error.message : 'Could not get GPS location.');
    }
  };

  const choosePhotos = async () => {
    const result = await launchImageLibrary({
      mediaType: 'photo',
      selectionLimit: 5,
      quality: 0.8,
    });
    if (result.didCancel) return;
    if (result.errorCode) {
      setStatus(result.errorMessage || 'Could not open photo picker.');
      return;
    }
    const assets = result.assets || [];
    if (assets.length > 5) {
      setStatus('Choose no more than 5 photos.');
      return;
    }
    const invalid = assets.find(
      asset => (asset.fileSize || 0) > 10 * 1024 * 1024,
    );
    if (invalid) {
      setStatus('Each photo must be 10 MB or smaller.');
      return;
    }
    const nextPhotos = assets
      .map(asset => asset.uri)
      .filter((uri): uri is string => Boolean(uri));
    setPhotos(nextPhotos);
    setStatus(
      nextPhotos.length
        ? `${nextPhotos.length} photo${nextPhotos.length === 1 ? '' : 's'} selected`
        : 'Optional - up to 5 photos, 10 MB each',
    );
  };

  const save = () => {
    if (!address.buildingStreet.trim() || !address.areaLocality.trim()) {
      setStatus('Building/street and area/locality are required.');
      return;
    }
    onSave(
      {
        houseFlat: address.houseFlat.trim(),
        floorNumber: address.floorNumber.trim(),
        buildingStreet: address.buildingStreet.trim(),
        areaLocality: address.areaLocality.trim(),
        landmark: address.landmark.trim(),
        instructions: address.instructions.trim(),
      },
      coordinates,
      photos,
    );
  };

  const center = coordinates || imphal;
  const mapsUrl = googleMapsSearchUrl(
    coordinates
      ? `landmarks near ${coordinates.latitude},${coordinates.longitude}`
      : 'Imphal, Manipur',
  );

  return (
    <AppModal visible={visible} title="Choose a delivery location" onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={commonStyles.subtitle}>
          Enter your delivery details, then adjust the map pin if needed.
        </Text>
        <View style={styles.addressGrid}>
          <Field
            label="House / flat number"
            value={address.houseFlat}
            onChangeText={value => updateAddress('houseFlat', value)}
            placeholder="Flat 201 / House 12"
          />
          <Field
            label="Floor number"
            value={address.floorNumber}
            onChangeText={value => updateAddress('floorNumber', value)}
            placeholder="2nd floor"
          />
        </View>
        <Field
          label="Building / street"
          value={address.buildingStreet}
          onChangeText={value => updateAddress('buildingStreet', value)}
          placeholder="Building or street name"
        />
        <Field
          label="Area / locality"
          value={address.areaLocality}
          onChangeText={value => updateAddress('areaLocality', value)}
          placeholder="Area or locality"
        />
        <Field
          label="Nearby landmark"
          value={address.landmark}
          onChangeText={value => updateAddress('landmark', value)}
          placeholder="Near Ima Keithel"
        />
        <View style={styles.mapCard}>
          <View style={commonStyles.row}>
            <Text style={styles.mapTitle}>Pin your location</Text>
            <View style={styles.mapActions}>
              <AppButton
                title="Use GPS"
                variant="secondary"
                loading={locating}
                onPress={useCurrentLocation}
                style={styles.smallButton}
              />
              <AppButton
                title={expanded ? 'Done' : 'Edit map'}
                variant="secondary"
                onPress={() => setExpanded(value => !value)}
                style={styles.smallButton}
              />
            </View>
          </View>
          <MapLibreMap
            style={[styles.map, expanded && styles.mapExpanded]}
            mapStyle={mapStyle}
            onPress={event => {
              const [longitude, latitude] = event.nativeEvent.lngLat;
              selectCoordinates(
                {latitude, longitude},
                'Map point selected. Find a nearby landmark in Google Maps, add it below, then confirm.',
              );
            }}>
            <Camera
              ref={cameraRef}
              initialViewState={{
                center: [center.longitude, center.latitude],
                zoom: coordinates ? 15 : 13,
              }}
            />
            {coordinates ? (
              <Marker lngLat={[coordinates.longitude, coordinates.latitude]}>
                <View style={styles.marker}>
                  <View style={styles.markerDot} />
                </View>
              </Marker>
            ) : null}
          </MapLibreMap>
        </View>
        <AppButton
          title="Find nearby landmarks in Google Maps"
          variant="secondary"
          onPress={() => Linking.openURL(mapsUrl)}
        />
        <Text style={[commonStyles.muted, styles.status]}>{status}</Text>
        <Field
          label="Instructions for the delivery rider"
          value={address.instructions}
          onChangeText={value => updateAddress('instructions', value)}
          placeholder="Add directions, gate details, or how to find your entrance"
          multiline
        />
        <AppButton title="Upload location photos" variant="secondary" onPress={choosePhotos} />
        <Text style={commonStyles.muted}>Optional - up to 5 photos, 10 MB each</Text>
        {photos.length ? (
          <ScrollView horizontal style={styles.photoList}>
            {photos.map(uri => (
              <Image key={uri} source={{uri}} style={styles.photo} />
            ))}
          </ScrollView>
        ) : null}
        <AppButton title="Save delivery address" onPress={save} style={styles.saveButton} />
      </ScrollView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  addressGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  mapCard: {
    borderColor: colors.line,
    borderRadius: 14,
    borderWidth: 1,
    marginVertical: 12,
    padding: 10,
  },
  mapTitle: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
  mapActions: {
    flexDirection: 'row',
    gap: 6,
  },
  smallButton: {
    minHeight: 36,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  map: {
    borderRadius: 10,
    height: 220,
    marginTop: 10,
    overflow: 'hidden',
  },
  mapExpanded: {
    height: 360,
  },
  marker: {
    alignItems: 'center',
    backgroundColor: colors.orange,
    borderRadius: 16,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  markerDot: {
    backgroundColor: '#ffffff',
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  status: {
    marginVertical: 10,
  },
  photoList: {
    marginTop: 10,
  },
  photo: {
    borderRadius: 9,
    height: 64,
    marginRight: 8,
    width: 64,
  },
  saveButton: {
    marginTop: 18,
  },
});
