import React, {useEffect, useState} from 'react';
import {ActivityIndicator, StatusBar, StyleSheet, View} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {
  apiRequest,
  clearSessionToken,
  restoreSessionToken,
  saveSessionToken,
  setUnauthorizedHandler,
} from './src/api';
import {emptyDeliveryAddress} from './src/data';
import {AuthScreen} from './src/screens/AuthScreen';
import {CheckoutScreen} from './src/screens/CheckoutScreen';
import {CustomerScreen} from './src/screens/CustomerScreen';
import {LocationScreen} from './src/screens/LocationScreen';
import {RestaurantScreen} from './src/screens/RestaurantScreen';
import {RiderScreen} from './src/screens/RiderScreen';
import {colors} from './src/theme';
import {disconnectRealtimeSockets} from './src/realtime';
import {
  subscribePushNotifications,
  unregisterPushToken,
} from './src/notifications';
import {loadJson, saveJson, storageKeys} from './src/storage';
import type {
  Cart,
  Coordinates,
  DeliveryAddress,
  User,
} from './src/types';

function AppContent() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authVisible, setAuthVisible] = useState(false);
  const [cart, setCart] = useState<Cart>({});
  const [deliveryAddress, setDeliveryAddress] = useState<DeliveryAddress>(
    emptyDeliveryAddress,
  );
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [locationPhotos, setLocationPhotos] = useState<string[]>([]);
  const [locationVisible, setLocationVisible] = useState(false);
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const [returnToCheckout, setReturnToCheckout] = useState(false);

  useEffect(() => {
    let mounted = true;
    const initialize = async () => {
      const [savedCart, savedAddress, savedCoordinates, savedPhotos] =
        await Promise.all([
          loadJson<Cart>(storageKeys.cart, {}),
          loadJson<DeliveryAddress>(
            storageKeys.deliveryAddress,
            emptyDeliveryAddress,
          ),
          loadJson<Coordinates | null>(storageKeys.deliveryCoordinates, null),
          loadJson<string[]>(storageKeys.locationPhotos, []),
        ]);
      const token = await restoreSessionToken();
      let restoredUser: User | null = null;
      if (token) {
        try {
          const result = await apiRequest<{user: User | null}>('/api/me');
          restoredUser = result.user;
          if (!restoredUser) await clearSessionToken();
        } catch {
          await clearSessionToken();
        }
      }
      if (!mounted) return;
      setCart(savedCart);
      setDeliveryAddress(savedAddress);
      setCoordinates(savedCoordinates);
      setLocationPhotos(savedPhotos);
      setUser(restoredUser);
      setReady(true);
      if (!restoredUser) setAuthVisible(true);
    };
    initialize().catch(() => {
      if (mounted) {
        setReady(true);
        setAuthVisible(true);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      disconnectRealtimeSockets();
      setUser(null);
      setAuthVisible(true);
      setCheckoutVisible(false);
      setLocationVisible(false);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    if (ready) saveJson(storageKeys.cart, cart).catch(() => undefined);
  }, [cart, ready]);

  useEffect(() => {
    if (ready)
      saveJson(storageKeys.deliveryAddress, deliveryAddress).catch(() => undefined);
  }, [deliveryAddress, ready]);

  useEffect(() => {
    if (ready)
      saveJson(storageKeys.deliveryCoordinates, coordinates).catch(() => undefined);
  }, [coordinates, ready]);

  useEffect(() => {
    if (ready)
      saveJson(storageKeys.locationPhotos, locationPhotos).catch(() => undefined);
  }, [locationPhotos, ready]);

  const handleSession = async (nextUser: User, token?: string) => {
    if (token) await saveSessionToken(token);
    else await clearSessionToken();
    setUser(nextUser);
    setAuthVisible(false);
  };

  const handleLogout = async () => {
    try {
      await unregisterPushToken();
      if (user) await apiRequest('/api/logout', {});
    } catch {
      // Clear the local session even if the service is unavailable.
    } finally {
      disconnectRealtimeSockets();
      await clearSessionToken();
      setUser(null);
      setAuthVisible(true);
    }
  };

  useEffect(() => {
    if (!user) return undefined;
    return subscribePushNotifications();
  }, [user]);

  useEffect(() => {
    setCheckoutVisible(false);
    setLocationVisible(false);
  }, [user?.role]);

  const deliveryLocation =
    [deliveryAddress.landmark, deliveryAddress.areaLocality]
      .filter(Boolean)
      .join(', ') || deliveryAddress.buildingStreet || 'Imphal, Manipur';

  const openLocation = (fromCheckout = false) => {
    setReturnToCheckout(fromCheckout);
    setCheckoutVisible(false);
    setLocationVisible(true);
  };

  const saveLocation = (
    address: DeliveryAddress,
    nextCoordinates: Coordinates | null,
    photos: string[],
  ) => {
    setDeliveryAddress(address);
    setCoordinates(nextCoordinates);
    setLocationPhotos(photos);
    setLocationVisible(false);
    if (returnToCheckout) setCheckoutVisible(true);
  };

  if (!ready) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.orange} size="large" />
      </View>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        visible
        user={null}
        onClose={() => {}}
        onSession={(nextUser, token) => {
          handleSession(nextUser, token).catch(() => undefined);
        }}
        onLogout={handleLogout}
      />
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      {user.role === 'rider' ? (
        <RiderScreen
          user={user}
          onOpenAuth={() => setAuthVisible(true)}
          onUserUpdate={setUser}
        />
      ) : user.role === 'restaurant' ? (
        <RestaurantScreen
          user={user}
          onOpenAuth={() => setAuthVisible(true)}
          onUserUpdate={setUser}
        />
      ) : (
        <CustomerScreen
          user={user}
          cart={cart}
          onCartChange={setCart}
          deliveryLocation={deliveryLocation}
          onOpenLocation={() => openLocation()}
          onOpenAuth={() => setAuthVisible(true)}
          onCheckout={() => setCheckoutVisible(true)}
        />
      )}
      <AuthScreen
        visible={authVisible}
        user={user}
        onClose={() => setAuthVisible(false)}
        onSession={(nextUser, token) => {
          handleSession(nextUser, token).catch(() => undefined);
        }}
        onLogout={handleLogout}
      />
      <LocationScreen
        visible={locationVisible}
        initialAddress={deliveryAddress}
        initialCoordinates={coordinates}
        initialPhotos={locationPhotos}
        onClose={() => setLocationVisible(false)}
        onSave={saveLocation}
      />
      <CheckoutScreen
        visible={checkoutVisible}
        cart={cart}
        deliveryAddress={deliveryAddress}
        coordinates={coordinates}
        deliveryLocation={deliveryLocation}
        user={user}
        onClose={() => setCheckoutVisible(false)}
        onEditDelivery={() => openLocation(true)}
        onCartChange={setCart}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: colors.paper,
    flex: 1,
  },
  loading: {
    alignItems: 'center',
    backgroundColor: colors.paper,
    flex: 1,
    justifyContent: 'center',
  },
});
