import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {apiRequest} from '../api';
import {AppButton, AppModal, Card, Field, SectionTitle, commonStyles} from '../components';
import {connectRealtime} from '../realtime';
import {playRestaurantOrderAlert, stopRestaurantOrderAlert} from '../restaurantAlert';
import {colors, radii, shadows} from '../theme';
import type {Order, OrderStatus, User} from '../types';
import {money} from '../utils';

function statusLabel(status: OrderStatus) {
  return status.toLowerCase().replaceAll('_', ' ');
}

export function RestaurantScreen({
  user,
  onOpenAuth,
  onUserUpdate,
}: {
  user: User;
  onOpenAuth: () => void;
  onUserUpdate: (user: User) => void;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [newOrderId, setNewOrderId] = useState<string | null>(null);
  const newOrderIdRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [restaurantName, setRestaurantName] = useState('');
  const [binding, setBinding] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const newOrder = orders.find(order => order.id === newOrderId) || null;

  const closeNewOrder = useCallback(() => {
    stopRestaurantOrderAlert();
    newOrderIdRef.current = null;
    setNewOrderId(null);
  }, []);

  const bindRestaurant = useCallback(async () => {
    const name = restaurantName.trim();
    if (!name) {
      setError('Enter the restaurant name for this account.');
      return;
    }
    setBinding(true);
    setError(null);
    try {
      const result = await apiRequest<{user: User}>('/api/restaurant/bind', {
        restaurantName: name,
      });
      onUserUpdate(result.user);
      setRestaurantName('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not bind this restaurant.');
    } finally {
      setBinding(false);
    }
  }, [onUserUpdate, restaurantName]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiRequest<{orders: Order[]}>('/api/restaurant/orders');
      setOrders(result.orders);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load restaurant orders.');
    } finally {
      setLoading(false);
    }
  }, []);

  const updateOrder = useCallback(
    (order: Order) => {
      if (order.restaurant_name !== user.restaurant_name) return;
      setOrders(current => {
        const exists = current.some(item => item.id === order.id);
        return exists
          ? current.map(item => (item.id === order.id ? order : item))
          : [order, ...current];
      });
    },
    [user.restaurant_name],
  );

  useEffect(() => {
    setOrders([]);
    closeNewOrder();
    if (!user.restaurant_name) {
      setLoading(false);
      return;
    }
    loadOrders();
  }, [closeNewOrder, loadOrders, user.restaurant_name]);

  useEffect(() => {
    if (!user.restaurant_name) {
      setRealtimeConnected(false);
      return;
    }
    const socket = connectRealtime({
      onOrderUpdated: updateOrder,
      onNewOrder: order => {
        if (order.restaurant_name !== user.restaurant_name) return;
        playRestaurantOrderAlert();
        if (newOrderIdRef.current !== null) return;
        newOrderIdRef.current = order.id;
        setNewOrderId(order.id);
      },
      onStatusChange: setRealtimeConnected,
    });
    return () => {
      socket?.disconnect();
      stopRestaurantOrderAlert();
    };
  }, [updateOrder, user.restaurant_name]);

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
        if (newOrderIdRef.current === order.id) closeNewOrder();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not update this order.');
        await loadOrders();
      } finally {
        setBusyOrderId(null);
      }
    },
    [closeNewOrder, loadOrders, updateOrder],
  );

  const activeOrders = orders.filter(order => order.status !== 'DELIVERED');
  const completedOrders = orders.filter(order => order.status === 'DELIVERED');

  const renderOrderCard = (order: Order) => {
    const busy = busyOrderId === order.id;
    return (
      <Card key={order.id} style={styles.orderCard}>
        <View style={styles.orderHeader}>
          <Text style={styles.orderId}>ORDER {order.id.slice(0, 8).toUpperCase()}</Text>
          <View style={styles.statusBadge}>
            <Text style={styles.statusBadgeText}>{statusLabel(order.status)}</Text>
          </View>
        </View>
        <Text style={styles.customer}>{order.customer_name} · {order.customer_phone}</Text>
        <Text style={styles.address}>{order.delivery_address}</Text>
        <Text style={styles.items}>
          {order.items.map(item => `${item.quantity}x ${item.name}`).join(' · ')}
        </Text>
        <Text style={styles.total}>{money(order.total_paise / 100)}</Text>
        {order.status === 'PLACED' ? (
          <AppButton
            title="Start preparing"
            loading={busy}
            disabled={busyOrderId !== null}
            onPress={() => changeStatus(order, 'PREPARING')}
            style={styles.actionButton}
          />
        ) : null}
        {order.status === 'PREPARING' ? (
          <AppButton
            title="Finish packing, ready for pickup"
            loading={busy}
            disabled={busyOrderId !== null}
            onPress={() => changeStatus(order, 'READY_FOR_PICKUP')}
            style={styles.actionButton}
          />
        ) : null}
        {order.status === 'DELIVERED' ? (
          <Text style={commonStyles.success}>Delivery completed</Text>
        ) : null}
      </Card>
    );
  };

  return (
    <SafeAreaView style={commonStyles.screen} edges={['top', 'left', 'right']}>
      <ScrollView style={commonStyles.screen} contentContainerStyle={commonStyles.content}>
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <View style={styles.rolePill}>
              <View style={[styles.liveDot, realtimeConnected && styles.liveDotActive]} />
              <Text style={styles.rolePillText}>
                KITCHEN · {realtimeConnected ? 'LIVE' : 'RECONNECTING'}
              </Text>
            </View>
            <Text style={styles.headerName}>{user.restaurant_name || user.name}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onOpenAuth} style={styles.accountButton}>
            <Text style={styles.accountButtonText}>Account</Text>
          </Pressable>
        </View>
        {user.restaurant_name ? (
          <>
        <View style={styles.bentoKpiRow}>
          <Card style={styles.kpiHeroTile}>
            <Text style={styles.kpiHeroLabel}>ACTIVE ORDERS</Text>
            <Text style={styles.kpiHeroValue}>{activeOrders.length}</Text>
            <Text style={styles.kpiHeroHint}>Ready to prepare & dispatch</Text>
          </Card>
          <Card style={styles.kpiSideTile}>
            <Text style={styles.kpiSideLabel}>COMPLETED</Text>
            <Text style={styles.kpiSideValue}>{completedOrders.length}</Text>
            <Text style={styles.kpiSideHint}>Delivered orders</Text>
          </Card>
        </View>
        <View style={styles.refreshButton}>
          <AppButton title="Refresh orders" variant="secondary" onPress={loadOrders} loading={loading} />
        </View>
        {error ? <Text style={commonStyles.error}>{error}</Text> : null}

        <SectionTitle title={`Active orders (${activeOrders.length})`} />
        {activeOrders.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Text style={commonStyles.muted}>No active orders. New orders will appear here.</Text>
          </Card>
        ) : (
          activeOrders.map(renderOrderCard)
        )}
        <SectionTitle title={`Completed (${completedOrders.length})`} />
        {completedOrders.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Text style={commonStyles.muted}>No completed orders yet.</Text>
          </Card>
        ) : (
          completedOrders.map(renderOrderCard)
        )}
          </>
        ) : (
          <Card style={styles.bindingCard}>
            <Text style={styles.bindingTitle}>Complete restaurant setup</Text>
            <Text style={commonStyles.muted}>
              Bind this account to your restaurant after signup. No restaurant was selected during registration.
            </Text>
            <Field
              label="Restaurant name"
              value={restaurantName}
              onChangeText={setRestaurantName}
              placeholder="Mellow or Laziz Pizza"
              autoCapitalize="words"
            />
            <AppButton
              title="Bind restaurant"
              onPress={bindRestaurant}
              loading={binding}
              disabled={binding}
            />
            {error ? <Text style={commonStyles.error}>{error}</Text> : null}
          </Card>
        )}
      </ScrollView>

      <AppModal visible={newOrder !== null} title="New order" onClose={closeNewOrder}>
        {newOrder ? (
          <View>
            <Text style={commonStyles.title}>
              {newOrder.restaurant_name} received order {newOrder.id.slice(0, 8).toUpperCase()}
            </Text>
            <Text style={styles.modalText}>{newOrder.customer_name} · {newOrder.customer_phone}</Text>
            <Text style={styles.modalLabel}>Delivery address</Text>
            <Text style={styles.modalText}>
              {newOrder.delivery_address || 'No delivery address provided'}
            </Text>
            <Text style={styles.modalLabel}>Order items</Text>
            {newOrder.items.map(item => (
              <Text key={item.id} style={styles.modalText}>
                {item.quantity}x {item.name} — {money(item.lineTotalPaise / 100)}
              </Text>
            ))}
            <Text style={styles.modalTotal}>
              Total: {money(newOrder.total_paise / 100)} · Payment: {newOrder.payment_status}
            </Text>
            {newOrder.status === 'PLACED' ? (
              <AppButton
                title="Start preparing"
                onPress={() => changeStatus(newOrder, 'PREPARING')}
                style={styles.actionButton}
              />
            ) : null}
            {newOrder.status === 'PREPARING' ? (
              <AppButton
                title="Finish packing, ready for pickup"
                onPress={() => changeStatus(newOrder, 'READY_FOR_PICKUP')}
                style={styles.actionButton}
              />
            ) : null}
            {newOrder.status === 'READY_FOR_PICKUP' ? (
              <Text style={commonStyles.success}>
                {newOrder.rider_id ? 'Rider assigned. Waiting for pickup.' : 'Rider notified. Waiting for pickup.'}
              </Text>
            ) : null}
          </View>
        ) : null}
      </AppModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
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
  bentoKpiRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  kpiHeroTile: {
    backgroundColor: colors.teal,
    borderColor: colors.border,
    flex: 1.25,
    padding: 18,
  },
  kpiHeroLabel: {
    color: '#A7F3D0',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  kpiHeroValue: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '800',
    marginTop: 6,
  },
  kpiHeroHint: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 11,
    marginTop: 4,
  },
  kpiSideTile: {
    backgroundColor: colors.sageSoft,
    borderColor: 'rgba(16, 185, 129, 0.16)',
    flex: 1,
    padding: 18,
  },
  kpiSideLabel: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  kpiSideValue: {
    color: colors.ink,
    fontSize: 34,
    fontWeight: '800',
    marginTop: 6,
  },
  kpiSideHint: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 4,
  },
  refreshButton: {
    alignItems: 'flex-start',
    marginVertical: 14,
  },
  bindingCard: {
    marginTop: 16,
  },
  bindingTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 8,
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
  customer: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  address: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 4,
  },
  items: {
    color: colors.ink,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 8,
  },
  total: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 8,
  },
  actionButton: {
    marginTop: 12,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 22,
  },
  modalText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
  },
  modalLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginTop: 12,
  },
  modalTotal: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 12,
  },
});
