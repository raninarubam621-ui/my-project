import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {apiRequest} from '../api';
import {AppButton, AppModal, Card, commonStyles} from '../components';
import {connectRealtime} from '../realtime';
import {colors, radii} from '../theme';
import type {Order, RiderLocation, User} from '../types';
import {money} from '../utils';
import {OrderTrackingMap} from './OrderTrackingMap';

function statusLabel(status: Order['status']) {
  return status.toLowerCase().replaceAll('_', ' ');
}

export function CustomerOrders({
  visible,
  user,
  onClose,
}: {
  visible: boolean;
  user: User;
  onClose: () => void;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [locations, setLocations] = useState<Record<string, RiderLocation>>({});
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const ordersRef = useRef<Order[]>([]);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiRequest<{orders: Order[]}>('/api/orders/mine');
      const ownOrders = result.orders.filter(order => order.account_id === user.id);
      setOrders(ownOrders);
      setLocations(current => {
        const next = {...current};
        for (const order of ownOrders) {
          if (order.rider_location) next[order.id] = order.rider_location;
        }
        return next;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your orders.');
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  useEffect(() => {
    if (!visible) return;
    setOrders([]);
    setLocations({});
    setSelectedOrderId(null);
    loadOrders();
  }, [loadOrders, visible]);

  useEffect(() => {
    if (!visible) return;
    const socket = connectRealtime({
      onOrderUpdated: order => {
        if (order.account_id !== user.id) return;
        setOrders(current => {
          const exists = current.some(item => item.id === order.id);
          return exists
            ? current.map(item => (item.id === order.id ? order : item))
            : [order, ...current];
        });
        if (order.rider_location) {
          setLocations(current => ({...current, [order.id]: order.rider_location!}));
        }
      },
      onRiderLocation: value => {
        const belongsToCustomer = ordersRef.current.some(
          order => order.id === value.orderId && order.account_id === user.id,
        );
        if (!belongsToCustomer) return;
        const {orderId, ...location} = value;
        setLocations(current => ({...current, [orderId]: location}));
      },
      onStatusChange: setRealtimeConnected,
    });
    return () => {
      socket?.disconnect();
    };
  }, [user.id, visible]);

  const selectedOrder =
    orders.find(order => order.id === selectedOrderId && order.status !== 'DELIVERED') ||
    null;

  const renderOrder = (order: Order) => {
    const showMap = selectedOrder?.id === order.id && order.status !== 'DELIVERED';
    return (
      <Card key={order.id} style={styles.orderCard}>
        <View style={styles.orderHeader}>
          <Text style={styles.orderId}>ORDER {order.id.slice(0, 8).toUpperCase()}</Text>
          <View style={styles.statusBadge}>
            <Text style={styles.statusBadgeText}>{statusLabel(order.status)}</Text>
          </View>
        </View>
        <Text style={styles.restaurant}>{order.restaurant_name}</Text>
        <Text style={styles.items}>
          {order.items.map(item => `${item.quantity}x ${item.name}`).join(' · ')}
        </Text>
        <Text style={styles.address}>{order.delivery_address}</Text>
        <View style={styles.metaRow}>
          <Text style={styles.total}>{money(order.total_paise / 100)}</Text>
          <Text style={commonStyles.muted}>Payment: {order.payment_status}</Text>
        </View>
        {order.status !== 'DELIVERED' ? (
          <AppButton
            title={showMap ? 'Live map shown' : 'Track rider'}
            variant="secondary"
            onPress={() => setSelectedOrderId(order.id)}
            style={styles.trackButton}
          />
        ) : (
          <Text style={commonStyles.success}>Delivery completed</Text>
        )}
        {showMap ? (
          <OrderTrackingMap
            order={order}
            riderLocation={locations[order.id] ?? order.rider_location}
          />
        ) : null}
      </Card>
    );
  };

  return (
    <AppModal visible={visible} title="My orders" onClose={onClose}>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text style={commonStyles.subtitle}>
          Live updates: {realtimeConnected ? 'connected' : 'reconnecting'}
        </Text>
        <View style={styles.refreshButton}>
          <AppButton title="Refresh orders" variant="secondary" onPress={loadOrders} loading={loading} />
        </View>
        {error ? <Text style={commonStyles.error}>{error}</Text> : null}
        {orders.length === 0 && !loading ? (
          <Card style={styles.emptyCard}>
            <Text style={commonStyles.muted}>You have not placed an order yet.</Text>
          </Card>
        ) : (
          orders.map(renderOrder)
        )}
      </ScrollView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  refreshButton: {
    alignItems: 'flex-start',
    marginVertical: 12,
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
    backgroundColor: colors.orangeSoft,
    borderRadius: radii.small,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusBadgeText: {
    color: colors.orangeDark,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  restaurant: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '800',
  },
  items: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  address: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  metaRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  total: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  trackButton: {
    alignSelf: 'flex-start',
    marginTop: 10,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 24,
  },
});
