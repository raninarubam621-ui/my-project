import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, Vibration, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {apiRequest} from '../api';
import {AppButton, AppModal, Card, SectionTitle, commonStyles} from '../components';
import {connectRealtime} from '../realtime';
import {colors, radii} from '../theme';
import type {Order, OrderStatus, User} from '../types';
import {money} from '../utils';

function statusLabel(status: OrderStatus) {
  return status.toLowerCase().replaceAll('_', ' ');
}

export function RestaurantScreen({
  user,
  onOpenAuth,
}: {
  user: User;
  onOpenAuth: () => void;
}) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [newOrderId, setNewOrderId] = useState<string | null>(null);
  const newOrderIdRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const newOrder = orders.find(order => order.id === newOrderId) || null;

  const closeNewOrder = useCallback(() => {
    newOrderIdRef.current = null;
    setNewOrderId(null);
  }, []);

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
    loadOrders();
  }, [closeNewOrder, loadOrders, user.restaurant_name]);

  useEffect(() => {
    const socket = connectRealtime({
      onOrderUpdated: updateOrder,
      onNewOrder: order => {
        if (order.restaurant_name !== user.restaurant_name || newOrderIdRef.current !== null) return;
        newOrderIdRef.current = order.id;
        setNewOrderId(order.id);
        Vibration.vibrate([0, 500, 200, 500]);
      },
      onStatusChange: setRealtimeConnected,
    });
    return () => {
      socket?.disconnect();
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
            title="Ready for pickup"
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
            <Text style={styles.headerGreeting}>Restaurant dashboard</Text>
            <Text style={styles.headerName}>{user.restaurant_name || user.name}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onOpenAuth} style={styles.accountButton}>
            <Text style={styles.accountButtonText}>Account</Text>
          </Pressable>
        </View>
        <Text style={commonStyles.muted}>
          Live updates: {realtimeConnected ? 'connected' : 'reconnecting'}
        </Text>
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
      </ScrollView>

      <AppModal visible={newOrder !== null} title="New order" onClose={closeNewOrder}>
        {newOrder ? (
          <View>
            <Text style={commonStyles.title}>
              {newOrder.restaurant_name} received order {newOrder.id.slice(0, 8).toUpperCase()}
            </Text>
            <Text style={styles.modalText}>{newOrder.customer_name} · {newOrder.customer_phone}</Text>
            <Text style={styles.modalText}>
              {newOrder.items.map(item => `${item.quantity}x ${item.name}`).join(' · ')}
            </Text>
            <Text style={styles.modalText}>{money(newOrder.total_paise / 100)}</Text>
            {newOrder.status === 'PLACED' ? (
              <AppButton
                title="Start preparing"
                onPress={() => changeStatus(newOrder, 'PREPARING')}
                style={styles.actionButton}
              />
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
  headerGreeting: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  headerName: {
    color: colors.ink,
    fontSize: 24,
    fontWeight: '800',
    marginTop: 2,
  },
  accountButton: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderRadius: radii.medium,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  accountButtonText: {
    color: colors.orangeDark,
    fontSize: 13,
    fontWeight: '700',
  },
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
});
