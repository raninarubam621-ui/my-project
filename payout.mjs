export const RIDER_PAYOUT_RATE_PAISE_PER_6_KM = 2700;
export const RIDER_PAYOUT_DISTANCE_METERS = 6000;

const EARTH_RADIUS_METERS = 6371000;

export function calculateRiderPayoutPaise(distanceMeters) {
  if (
    typeof distanceMeters !== "number"
    || !Number.isFinite(distanceMeters)
    || distanceMeters <= 0
  ) return 0;
  return Math.round(
    (distanceMeters / RIDER_PAYOUT_DISTANCE_METERS)
    * RIDER_PAYOUT_RATE_PAISE_PER_6_KM
  );
}

export function haversineDistanceMeters(first, second) {
  if (!first || !second) return 0;
  const radians = degrees => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const firstLatitude = radians(first.latitude);
  const secondLatitude = radians(second.latitude);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude)
    * Math.sin(longitudeDelta / 2) ** 2;
  return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validDeliveryDistance(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}
