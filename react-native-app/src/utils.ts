import type {Coordinates, Restaurant} from './types';

export const money = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);

export const payoutMoney = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);

export function calculateRiderPayoutPaise(distanceMeters?: number | null) {
  if (
    typeof distanceMeters !== 'number' ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters <= 0
  ) {
    return 0;
  }
  return Math.round((distanceMeters / 6000) * 2700);
}

export function deliveryDistanceLabel(distanceMeters?: number | null) {
  if (typeof distanceMeters !== 'number' || !Number.isFinite(distanceMeters)) {
    return 'Distance not captured';
  }
  if (distanceMeters < 1000) return `${Math.round(distanceMeters)} m`;
  return `${(distanceMeters / 1000).toFixed(2)} km`;
}

export const localDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;

export function googleMapsSearchUrl(query: string, placeId?: string) {
  const place = placeId ? `&query_place_id=${encodeURIComponent(placeId)}` : '';
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    query,
  )}${place}`;
}

export function googleMapsRestaurantUrl(restaurant: Restaurant) {
  return googleMapsSearchUrl(
    `${restaurant.name}, Imphal, Manipur`,
    restaurant.googlePlaceId,
  );
}

export function coordinatesUrl(coordinates: Coordinates) {
  return googleMapsSearchUrl(
    `${coordinates.latitude},${coordinates.longitude}`,
  );
}

export function haversineDistanceMeters(
  first: Coordinates,
  second: Coordinates,
) {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const firstLatitude = radians(first.latitude);
  const secondLatitude = radians(second.latitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) *
      Math.cos(secondLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isE164Phone(phone: string) {
  return /^\+[1-9]\d{1,14}$/.test(phone);
}
