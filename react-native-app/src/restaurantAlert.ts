import {NativeModules, Platform, Vibration} from 'react-native';

type RestaurantAlertModule = {
  playAlarm: () => void;
  stopAlarm: () => void;
};

const restaurantAlert = (NativeModules as {RestaurantAlert?: RestaurantAlertModule})
  .RestaurantAlert;

export function playRestaurantOrderAlert() {
  Vibration.vibrate([0, 400, 150, 400, 150, 400]);
  if (Platform.OS !== 'android' || !restaurantAlert) return;
  try {
    restaurantAlert.playAlarm();
  } catch {
    // Vibration remains available when native audio is unavailable.
  }
}

export function stopRestaurantOrderAlert() {
  if (Platform.OS !== 'android' || !restaurantAlert) return;
  try {
    restaurantAlert.stopAlarm();
  } catch {
    // The native alarm is already bounded to three tones.
  }
}
