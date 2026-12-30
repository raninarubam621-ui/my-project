import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Linking,
  PermissionsAndroid,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import {SafeAreaView} from 'react-native-safe-area-context';
import type {Socket} from 'socket.io-client';
import {apiRequest} from '../api';
import {AppButton, Card, Field, SectionTitle, commonStyles} from '../components';
import {connectRealtime} from '../realtime';
import {colors, radii, shadows} from '../theme';
import type {Coordinates, Order, OrderStatus, User} from '../types';
import {
  calculateRiderPayoutPaise,
  coordinatesUrl,
  deliveryDistanceLabel,
  googleMapsSearchUrl,
  money,
  payoutMoney,
} from '../utils';

const MAX_ACCURACY_METERS = 100;

interface GpsFix extends Coordinates {
  accuracy: number;
  timestamp: number;
}

function statusLabel(status: OrderStatus) {
  return status.toLowerCase().replaceAll('_', ' ');
}

function isActiveDelivery(order: Order) {
  return order.status === 'OUT_FOR_DELIVERY' || order.status === 'ARRIVED';
}

function orderCoordinates(order: Order): Coordinates | null {
  const latitude = order.delivery_details?.latitude;
  const longitude = order.delivery_details?.longitude;
  return typeof latitude === 'number' && typeof longitude === 'number'
    ? {latitude, longitude}
    : null;
}

function earnedPayoutPaise(order: Order) {
  return order.rider_payout_paise ?? calculateRiderPayoutPaise(order.delivery_distance_m);
}

function estimatedPayoutPaise(order: Order) {
  return order.estimated_rider_payout_paise ?? calculateRiderPayoutPaise(order.delivery_distance_m);
}

export function RiderScreen({
  user,
  onOpenAuth,
  onUserUpdate,
}: {
  user: User;
  onOpenAuth: () => void;
  onUserUpdate: (user: User) => void;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [upiId, setUpiId] = useState(user.upi_id || '');
  const [upiMessage, setUpiMessage] = useState<string | null>(null);
  const [upiError, setUpiError] = useState<string | null>(null);
  const [savingUpi, setSavingUpi] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [isOnline, setIsOnline] = useState(false);
  const [currentFix, setCurrentFix] = useState<GpsFix | null>(null);
  const [gpsStatus, setGpsStatus] = useState(
    'Offline. Switch Online to share GPS during an active delivery.',
  );
  const [permissionDenied, setPermissionDenied] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const ordersRef = useRef<Order[]>([]);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  useEffect(() => {
    setUpiId(user.upi_id || '');
  }, [user.upi_id]);

  const saveUpi = useCallback(async () => {
    const value = upiId.trim().toLowerCase();
    if (!value.includes('@')) {
      setUpiError('Enter a valid UPI ID, for example name@bank.');
      return;
    }
    setSavingUpi(true);
    setUpiError(null);
    setUpiMessage(null);
    try {
      const result = await apiRequest<{user: User}>(
        '/api/rider/upi',
        {upiId: value},
        'PATCH',
      );
      onUserUpdate(result.user);
      setUpiMessage('UPI ID saved for manual payouts.');
    } catch (cause) {
      setUpiError(cause instanceof Error ? cause.message : 'Could not save your UPI ID.');
    } finally {
      setSavingUpi(false);
    }
  }, [onUserUpdate, upiId]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiRequest<{orders: Order[]}>('/api/rider/orders');
      setOrders(result.orders);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  const updateOrder = useCallback(
    (order: Order) => {
      setOrders(current => {
        const relevant =
          order.rider_id === user.id ||
          (order.status === 'READY_FOR_PICKUP' && !order.rider_id);
        const exists = current.some(item => item.id === order.id);
        if (!relevant) {
          return exists ? current.filter(item => item.id !== order.id) : current;
        }
        if (!exists) return [order, ...current];
        return current.map(item => (item.id === order.id ? order : item));
      });
    },
    [user.id],
  );

  useEffect(() => {
    setOrders([]);
    loadOrders();
  }, [loadOrders, user.id]);

  useEffect(() => {
    const socket = connectRealtime({
      onOrderUpdated: updateOrder,
      onOrderAvailable: updateOrder,
      onOrderUnavailable: ({orderId}) => {
        setOrders(current =>
          current.filter(order => order.id !== orderId || order.rider_id === user.id),
        );
      },
      onStatusChange: setRealtimeConnected,
    });
    socketRef.current = socket;
    return () => {
      socket?.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [updateOrder, user.id]);

  const stopTracking = useCallback((statusMessage?: string) => {
    if (watchIdRef.current !== null) {
      Geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setCurrentFix(null);
    setIsOnline(false);
    if (statusMessage) setGpsStatus(statusMessage);
  }, []);

  const handleLocationUpdate = useCallback(
    (position: {
      coords: {latitude: number; longitude: number; accuracy: number};
      timestamp: number;
    }) => {
      if (watchIdRef.current === null) return;
      const fix: GpsFix = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp,
      };
      if (
        !Number.isFinite(fix.latitude) ||
        !Number.isFinite(fix.longitude) ||
        !Number.isFinite(fix.accuracy) ||
        !Number.isFinite(fix.timestamp)
      ) {
        setGpsStatus('GPS returned an invalid location fix.');
        return;
      }
      if (fix.accuracy > MAX_ACCURACY_METERS) {
        setGpsStatus(`GPS accuracy is ±${Math.round(fix.accuracy)} m. Waiting for a clearer fix.`);
        return;
      }
      setCurrentFix(fix);
      setGpsStatus(`GPS tracking is on · accuracy ±${Math.round(fix.accuracy)} m`);
      const socket = socketRef.current;
      if (!socket) return;
      for (const order of ordersRef.current) {
        if (order.rider_id === user.id && isActiveDelivery(order)) {
          socket.emit('rider_location_update', {
            orderId: order.id,
            latitude: fix.latitude,
            longitude: fix.longitude,
            accuracy: fix.accuracy,
            timestamp: Date.now(),
          });
        }
      }
    },
    [user.id],
  );

  const startTracking = useCallback(async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {
            title: 'Location permission',
            message: 'ACHAPOT needs your location to track active deliveries.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          },
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          setPermissionDenied(true);
          setGpsStatus('Location permission was denied. Enable it in settings and try again.');
          return;
        }
      } catch {
        setPermissionDenied(true);
        setGpsStatus('Could not request location permission. Check device settings.');
        return;
      }
    }
    setPermissionDenied(false);
    stopTracking();
    setGpsStatus('Requesting GPS...');
    watchIdRef.current = Geolocation.watchPosition(
      handleLocationUpdate,
      locationError => {
        if (locationError.code === 1) {
          stopTracking('Location permission was denied. Enable it in settings and try again.');
        } else {
          setGpsStatus('GPS is temporarily unavailable. Tracking will keep trying.');
        }
      },
      {
        enableHighAccuracy: true,
        distanceFilter: 5,
        interval: 5000,
        fastestInterval: 2000,
        maximumAge: 5000,
        useSignificantChanges: false,
      },
    );
    setIsOnline(true);
  }, [handleLocationUpdate, stopTracking]);

  const toggleOnline = useCallback(() => {
    if (isOnline) {
      stopTracking('You are offline. GPS sharing is off.');
    } else {
      startTracking();
    }
  }, [isOnline, startTracking, stopTracking]);

  useEffect(() => {
    return () => stopTracking();
  }, [stopTracking, user.id]);

  const acceptOrder = useCallback(
    async (order: Order) => {
      setBusyOrderId(order.id);
      setError(null);
      try {
        const result = await apiRequest<{order: Order}>(
          `/api/rider/orders/${order.id}/accept`,
          {},
        );
        updateOrder(result.order);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not accept this order.');
        await loadOrders();
      } finally {
        setBusyOrderId(null);
      }
    },
    [loadOrders, updateOrder],
  );

  const changeStatus = useCallback(
    async (order: Order, status: OrderStatus) => {
      setBusyOrderId(order.id);
      setError(null);
      try {
        const result = await apiRequest<{order: Order}>(
          `/api/orders/${order.id}/status`,
          {status},
          'PATCH',
        );
        updateOrder(result.order);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not update this order.');
        await loadOrders();
      } finally {
        setBusyOrderId(null);
      }
    },
    [loadOrders, updateOrder],
  );

  const openMap = useCallback((order: Order) => {
    const coordinates = orderCoordinates(order);
    const url = coordinates
      ? coordinatesUrl(coordinates)
      : googleMapsSearchUrl(order.delivery_address || order.restaurant_name);
    Linking.openURL(url).catch(() => setError('Could not open the delivery location.'));
  }, []);

  const availableOrders = orders.filter(
    order => order.status === 'READY_FOR_PICKUP' && order.rider_id !== user.id,
  );
  const activeOrders = orders.filter(
    order => order.rider_id === user.id && order.status !== 'DELIVERED',
  );
  const completedOrders = orders.filter(
    order => order.rider_id === user.id && order.status === 'DELIVERED',
  );
  const completedPayoutPaise = completedOrders.reduce(
    (total, order) => total + earnedPayoutPaise(order),
    0,
  );
  const completedDistanceMeters = completedOrders.reduce(
    (total, order) =>
      total + (typeof order.delivery_distance_m === 'number' ? order.delivery_distance_m : 0),
    0,
  );

  const renderOrderCard = (order: Order) => {
    const assignedToMe = order.rider_id === user.id;
    const busy = busyOrderId === order.id;
    const coordinates = orderCoordinates(order);
    return (
      <Card key={order.id} style={styles.orderCard}>
        <View style={styles.orderHeader}>
          <Text style={styles.orderId}>ORDER {order.id.slice(0, 8).toUpperCase()}</Text>
          <View style={styles.statusBadge}>
            <Text style={styles.statusBadgeText}>{statusLabel(order.status)}</Text>
          </View>
        </View>
        <Text style={styles.orderRestaurant}>{order.restaurant_name}</Text>
        {assignedToMe ? (
          <>
            <Text style={styles.orderDetail}>{order.customer_name} · {order.customer_phone}</Text>
            <Text style={styles.orderAddress}>{order.delivery_address}</Text>
          </>
        ) : (
          <Text style={styles.orderAddress}>Accept this order to view customer delivery details.</Text>
        )}
        <Text style={styles.orderItems}>
          {order.items.map(item => `${item.quantity}x ${item.name}`).join(' · ')}
        </Text>
        <View style={styles.orderMetaRow}>
          <Text style={styles.orderTotal}>{money(order.total_paise / 100)}</Text>
          {assignedToMe ? (
            <Pressable accessibilityRole="button" onPress={() => openMap(order)}>
              <Text style={styles.mapLink}>
                {coordinates ? 'Open delivery map' : 'Search delivery address'}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {assignedToMe ? (
          <View style={styles.payoutRow}>
            <Text style={styles.payoutText}>
              {order.status === 'DELIVERED'
                ? `Earned ${payoutMoney(earnedPayoutPaise(order))}`
                : order.status === 'READY_FOR_PICKUP'
                  ? 'Pickup travel earns ₹0'
                  : `Estimated delivery payout ${payoutMoney(estimatedPayoutPaise(order))}`}
            </Text>
            {order.status !== 'READY_FOR_PICKUP' ? (
              <Text style={styles.payoutDistance}>
                {deliveryDistanceLabel(order.delivery_distance_m)}
              </Text>
            ) : null}
          </View>
        ) : null}
        {!assignedToMe && order.status === 'READY_FOR_PICKUP' ? (
          <AppButton
            title="Accept order"
            loading={busy}
            disabled={busyOrderId !== null}
            onPress={() => acceptOrder(order)}
            style={styles.actionButton}
          />
        ) : null}
        {assignedToMe && order.status === 'READY_FOR_PICKUP' ? (
          <AppButton
            title="Picked up - start delivery"
            loading={busy}
            disabled={busyOrderId !== null}
            onPress={() => changeStatus(order, 'OUT_FOR_DELIVERY')}
            style={styles.actionButton}
          />
        ) : null}
        {assignedToMe && order.status === 'OUT_FOR_DELIVERY' ? (
          <View style={styles.actionRow}>
            <AppButton
              title="Mark arrived"
              variant="secondary"
              loading={busy}
              disabled={busyOrderId !== null}
              onPress={() => changeStatus(order, 'ARRIVED')}
              style={styles.actionButton}
            />
            <AppButton
              title="Mark delivered"
              loading={busy}
              disabled={busyOrderId !== null}
              onPress={() => changeStatus(order, 'DELIVERED')}
              style={styles.actionButton}
            />
          </View>
        ) : null}
        {assignedToMe && order.status === 'ARRIVED' ? (
          <AppButton
            title="Mark delivered"
            loading={busy}
            disabled={busyOrderId !== null}
            onPress={() => changeStatus(order, 'DELIVERED')}
            style={styles.actionButton}
          />
        ) : null}
        {assignedToMe && order.status === 'DELIVERED' ? (
          <Text style={commonStyles.success}>Delivery completed</Text>
        ) : null}
      </Card>
    );
  };

  const renderOrderSection = (title: string, items: Order[], emptyMessage: string) => (
    <>
      <SectionTitle title={`${title} (${items.length})`} />
      {items.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Text style={commonStyles.muted}>{emptyMessage}</Text>
        </Card>
      ) : (
        items.map(renderOrderCard)
      )}
    </>
  );

  return (
    <SafeAreaView style={commonStyles.screen} edges={['top', 'left', 'right']}>
      <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <View style={styles.rolePill}>
              <View style={[styles.liveDot, realtimeConnected && styles.liveDotActive]} />
              <Text style={styles.rolePillText}>
                RIDER · {realtimeConnected ? 'LIVE' : 'RECONNECTING'}
              </Text>
            </View>
            <Text style={styles.headerName}>{user.name}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onOpenAuth} style={styles.accountButton}>
            <Text style={styles.accountButtonText}>Account</Text>
          </Pressable>
        </View>

        <View style={styles.bentoGrid}>
          <Card style={styles.payoutCard}>
            <Text style={styles.payoutEyebrow}>DELIVERY EARNINGS</Text>
            <Text style={styles.payoutAmount}>{payoutMoney(completedPayoutPaise)}</Text>
            <Text style={styles.payoutSummary}>
              {completedOrders.length === 0
                ? 'No delivered orders yet'
                : `${completedOrders.length} delivered · ${deliveryDistanceLabel(completedDistanceMeters)}`}
            </Text>
            <Text style={styles.payoutRule}>
              ₹27 per 6 km after pickup · 10 pm daily summary.
            </Text>
          </Card>

          <View style={styles.bentoMiniRow}>
            <Card style={styles.statTile}>
              <Text style={styles.statLabel}>Active</Text>
              <Text style={styles.statValue}>{activeOrders.length}</Text>
            </Card>
            <Card style={[styles.statTile, styles.statTileSage]}>
              <Text style={styles.statLabel}>Available</Text>
              <Text style={styles.statValue}>{availableOrders.length}</Text>
            </Card>
          </View>
        </View>

        <Card style={styles.onlineCard}>
          <View style={styles.onlineRow}>
            <View style={styles.onlineInfo}>
              <Text style={styles.onlineTitle}>{isOnline ? 'Online' : 'Offline'}</Text>
              <Text style={styles.gpsStatus}>{gpsStatus}</Text>
              {permissionDenied ? (
                <Text style={commonStyles.error}>Location permission is required to go online.</Text>
              ) : null}
            </View>
            <Switch
              value={isOnline}
              onValueChange={toggleOnline}
              trackColor={{false: '#E5E7EB', true: colors.sageSoft}}
              thumbColor={isOnline ? colors.sage : colors.muted}
            />
          </View>
          {isOnline && currentFix ? (
            <Text style={styles.locationText}>
              GPS: {currentFix.latitude.toFixed(5)}, {currentFix.longitude.toFixed(5)}
            </Text>
          ) : null}
        </Card>

        <Card style={styles.upiCard}>
          <Text style={styles.upiTitle}>Manual payout UPI</Text>
          <Text style={commonStyles.muted}>
            Registered: {user.upi_id || 'Not registered'}
          </Text>
          <Field
            label="UPI ID"
            value={upiId}
            onChangeText={value => {
              setUpiId(value);
              setUpiMessage(null);
              setUpiError(null);
            }}
            placeholder="name@bank"
            autoCapitalize="none"
          />
          <AppButton
            title={user.upi_id ? 'Update UPI ID' : 'Register UPI ID'}
            onPress={saveUpi}
            loading={savingUpi}
            disabled={savingUpi}
          />
          {upiError ? <Text style={commonStyles.error}>{upiError}</Text> : null}
          {upiMessage ? <Text style={commonStyles.success}>{upiMessage}</Text> : null}
        </Card>

        <View style={styles.refreshRow}>
          <AppButton title="Refresh orders" variant="secondary" onPress={loadOrders} loading={loading} />
        </View>
        {error ? <Text style={commonStyles.error}>{error}</Text> : null}

        {renderOrderSection(
          'My deliveries',
          activeOrders,
          'Accept a ready order or wait for the restaurant to prepare one.',
        )}
        {renderOrderSection(
          'Available orders',
          availableOrders,
          'No orders are waiting for a rider.',
        )}
        {renderOrderSection(
          'Completed',
          completedOrders,
          'No completed deliveries yet.',
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerCopy: {
    flex: 1,
  },
  rolePill: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.sageSoft,
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  liveDot: {
    backgroundColor: colors.muted,
    borderRadius: radii.pill,
    height: 7,
    width: 7,
  },
  liveDotActive: {
    backgroundColor: colors.sage,
  },
  rolePillText: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  headerName: {
    color: colors.ink,
    fontSize: 25,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  accountButton: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 9,
    ...shadows.subtle,
  },
  accountButtonText: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
  bentoGrid: {
    gap: 12,
    marginBottom: 12,
  },
  bentoMiniRow: {
    flexDirection: 'row',
    gap: 12,
  },
  statTile: {
    flex: 1,
    padding: 15,
  },
  statTileSage: {
    backgroundColor: colors.sageSoft,
    borderColor: 'rgba(16, 185, 129, 0.16)',
  },
  statLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  statValue: {
    color: colors.ink,
    fontSize: 26,
    fontWeight: '800',
    marginTop: 4,
  },
  upiCard: {
    marginBottom: 12,
  },
  upiTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 4,
  },
  payoutCard: {
    backgroundColor: colors.teal,
    borderColor: colors.border,
    padding: 20,
  },
  payoutEyebrow: {
    color: '#A7F3D0',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  payoutAmount: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.8,
    marginTop: 6,
  },
  payoutSummary: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
  payoutRule: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 10,
  },
  payoutRow: {
    alignItems: 'center',
    borderTopColor: colors.border,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
  },
  payoutText: {
    color: colors.teal,
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    marginRight: 8,
  },
  payoutDistance: {
    color: colors.muted,
    fontSize: 12,
  },
  onlineCard: {
    marginBottom: 12,
  },
  onlineRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  onlineInfo: {
    flex: 1,
    paddingRight: 12,
  },
  onlineTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  gpsStatus: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
  },
  locationText: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 10,
  },
  refreshRow: {
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  orderCard: {
    marginBottom: 12,
  },
  orderHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  orderId: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '800',
  },
  statusBadge: {
    backgroundColor: colors.sageSoft,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  statusBadgeText: {
    color: colors.teal,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  orderRestaurant: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 6,
  },
  orderDetail: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  orderAddress: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
  },
  orderItems: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  orderMetaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  orderTotal: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '800',
  },
  mapLink: {
    color: colors.orangeDark,
    fontSize: 13,
    fontWeight: '700',
    paddingVertical: 4,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionButton: {
    flex: 1,
    marginTop: 12,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 22,
  },
});
