import AsyncStorage from '@react-native-async-storage/async-storage';

export const storageKeys = {
  sessionToken: '@achapot/session-token',
  cart: '@achapot/cart',
  deliveryAddress: '@achapot/delivery-address',
  deliveryCoordinates: '@achapot/delivery-coordinates',
  locationPhotos: '@achapot/location-photos',
};

export async function loadJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const value = await AsyncStorage.getItem(key);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

export async function saveJson(key: string, value: unknown) {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}
