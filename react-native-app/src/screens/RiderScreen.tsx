import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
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
import {createInitialRiderOrders} from '../data';
import {loadJson, saveJson, storageKeys} from '../storage';
import {
  googleMapsSearchUrl,
  haversineDistanceMeters,
  localDateKey,
  money,
} from '../utils';
import {colors, radii} from '../theme';
import type {Coordinates, RiderOrder, RiderOrderStatus, User} from '../types';
import {AppButton, Card, SectionTitle, commonStyles} from '../components';

type TabKey = 'home' | 'earnings' | 'shifts';

interface RiderDayData {
  distanceKm: number;
  target: number;
}

interface GpsFix extends Coordinates {
  accuracy: number;
  timestamp: number;
}

interface ShiftSlot {
  key: string;
  dayLabel: string;
  label: string;
  time: string;
}

const DEFAULT_TARGET = 500;
const MAX_ACCURACY_METERS = 50;
const MAX_SPEED_METERS_PER_SECOND = 45;
const MIN_SEGMENT_METERS = 4;

const SHIFT_DEFINITIONS = [
  {id: 'morning', label: 'Morning', startHour: 8, endHour: 12},
  {id: 'afternoon', label: 'Afternoon', startHour: 12, endHour: 16},
  {id: 'evening', label: 'Evening', startHour: 16, endHour: 20},
] as const;

const STATUS_FLOW: RiderOrderStatus[] = [
  'Assigned',
  'Accepted',
  'Picked up',
  'Delivered',
];

const STATUS_ACTION_LABEL: Record<
  Exclude<RiderOrderStatus, 'Delivered'>,
  string
> = {
  Assigned: 'Accept order',
  Accepted: 'Mark picked up',
  'Picked up': 'Mark delivered',
};

function nextStatus(status: RiderOrderStatus): RiderOrderStatus | null {
  const index = STATUS_FLOW.indexOf(status);
  if (index === -1 || index >= STATUS_FLOW.length - 1) {
    return null;
  }
  return STATUS_FLOW[index + 1];
}

function statusBadgeColor(status: RiderOrderStatus): string {
  return status === 'Delivered' ? colors.greenSoft : '#fff2d8';
}

function statusTextColor(status: RiderOrderStatus): string {
  return status === 'Delivered' ? colors.green : '#7a5b22';
}

function todayKey(): string {
  return localDateKey(new Date());
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getAvailableShiftSlots(): ShiftSlot[] {
  const now = new Date();
  const slots: ShiftSlot[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const dateKey = localDateKey(day);
    const dayLabel =
      offset === 0
        ? 'Today'
        : offset === 1
          ? 'Tomorrow'
          : day.toLocaleDateString('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'short',
            });
    for (const def of SHIFT_DEFINITIONS) {
      const start = new Date(day);
      start.setHours(def.startHour, 0, 0, 0);
      if (start <= now) {
        continue;
      }
      const end = new Date(day);
      end.setHours(def.endHour, 0, 0, 0);
      slots.push({
        key: `${dateKey}:${def.id}`,
        dayLabel,
        label: def.label,
        time: `${formatTime(start)} - ${formatTime(end)}`,
      });
    }
  }
  return slots;
}

function getWeekRange(): {start: Date; end: Date} {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return {start, end};
}

export function RiderScreen({
  user,
  onOpenAuth,
}: {
  user: User;
  onOpenAuth: () => void;
}) {
  const accountKey = user.id || user.email || 'anonymous';

  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [isOnline, setIsOnline] = useState(false);
  const [orders, setOrders] = useState<RiderOrder[]>(() =>
    createInitialRiderOrders(),
  );
  const [dayData, setDayData] = useState<RiderDayData>({
    distanceKm: 0,
    target: DEFAULT_TARGET,
  });
  const [bookedShiftKeys, setBookedShiftKeys] = useState<string[]>([]);
  const [currentFix, setCurrentFix] = useState<GpsFix | null>(null);
  const [gpsStatus, setGpsStatus] = useState(
    'Offline. Switch Online to enable GPS on this rider device.',
  );
  const [permissionDenied, setPermissionDenied] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastFixRef = useRef<GpsFix | null>(null);
  const dayDataRef = useRef(dayData);

  useEffect(() => {
    dayDataRef.current = dayData;
  }, [dayData]);

  const stopTracking = useCallback((statusMessage?: string) => {
    if (watchIdRef.current !== null) {
      Geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    lastFixRef.current = null;
    setCurrentFix(null);
    setIsOnline(false);
    if (statusMessage) {
      setGpsStatus(statusMessage);
    }
  }, []);

  const handleLocationUpdate = useCallback(
    (position: {
      coords: {latitude: number; longitude: number; accuracy: number};
      timestamp: number;
    }) => {
      if (watchIdRef.current === null) {
        return;
      }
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
        setGpsStatus('GPS returned an invalid location fix. Waiting for a valid fix.');
        return;
      }
      if (fix.accuracy > MAX_ACCURACY_METERS) {
        setGpsStatus(
          `GPS accuracy is too low (${Math.round(fix.accuracy)} m). Waiting for a clearer fix.`,
        );
        return;
      }
      const previous = lastFixRef.current;
      if (previous) {
        const elapsedSeconds = (fix.timestamp - previous.timestamp) / 1000;
        const segmentMeters = haversineDistanceMeters(previous, fix);
        if (
          elapsedSeconds > 0 &&
          segmentMeters / elapsedSeconds > MAX_SPEED_METERS_PER_SECOND
        ) {
          lastFixRef.current = fix;
          setGpsStatus(
            'An implausible GPS jump was ignored. Tracking continues from the latest fix.',
          );
          return;
        }
        if (segmentMeters >= MIN_SEGMENT_METERS) {
          const dateKey = todayKey();
          setDayData(prev => {
            const updated = {
              ...prev,
              distanceKm: prev.distanceKm + segmentMeters / 1000,
            };
            saveJson(storageKeys.riderStats(accountKey, dateKey), updated).catch(
              () => {},
            );
            return updated;
          });
        }
      }
      lastFixRef.current = fix;
      setCurrentFix(fix);
      setGpsStatus(`GPS tracking is on · accuracy ±${Math.round(fix.accuracy)} m`);
    },
    [accountKey],
  );

  const startTracking = useCallback(async () => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {
            title: 'Location Permission',
            message:
              'ACHAPOT needs access to your location for delivery tracking.',
            buttonNeutral: 'Ask Me Later',
            buttonNegative: 'Cancel',
            buttonPositive: 'OK',
          },
        );
        if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
          setPermissionDenied(true);
          setGpsStatus(
            'GPS permission was denied. Allow location access in settings, then try again.',
          );
          setIsOnline(false);
          return;
        }
      } catch {
        setPermissionDenied(true);
        setGpsStatus(
          'Could not request location permission. Check device settings and try again.',
        );
        setIsOnline(false);
        return;
      }
    }
    setPermissionDenied(false);
    stopTracking();
    setGpsStatus('Requesting GPS permission...');
    watchIdRef.current = Geolocation.watchPosition(
      handleLocationUpdate,
      error => {
        const message =
          error.code === 1
            ? 'GPS permission was denied. Allow location access in settings, then try again.'
            : error.code === 2
              ? 'GPS location is temporarily unavailable. Tracking will keep trying.'
              : 'GPS is taking too long to respond. Tracking will keep trying.';
        if (error.code === 1) {
          stopTracking(message);
        } else {
          setGpsStatus(message);
        }
      },
      {
        enableHighAccuracy: true,
        distanceFilter: 10,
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
      stopTracking(
        'You are offline. GPS tracking is off; today\'s distance is saved on this device.',
      );
    } else {
      startTracking();
    }
  }, [isOnline, startTracking, stopTracking]);

  // Load persisted day data and shift bookings on mount / account change
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const dateKey = todayKey();
      const savedDay = await loadJson<RiderDayData | null>(
        storageKeys.riderStats(accountKey, dateKey),
        null,
      );
      const savedShifts = await loadJson<string[]>(
        storageKeys.riderShifts(accountKey),
        [],
      );
      if (cancelled) {
        return;
      }
      lastFixRef.current = null;
      setDayData(
        savedDay &&
          Number.isFinite(savedDay.distanceKm) &&
          Number.isFinite(savedDay.target)
          ? savedDay
          : {distanceKm: 0, target: DEFAULT_TARGET},
      );
      setBookedShiftKeys(
        Array.isArray(savedShifts)
          ? savedShifts.filter(s => typeof s === 'string')
          : [],
      );
      setOrders(createInitialRiderOrders());
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [accountKey]);

  // Persist shift bookings when they change
  useEffect(() => {
    saveJson(storageKeys.riderShifts(accountKey), bookedShiftKeys).catch(
      () => {},
    );
  }, [bookedShiftKeys, accountKey]);

  // Cleanup tracking on unmount / account change
  useEffect(() => {
    return () => {
      stopTracking();
    };
  }, [stopTracking, accountKey]);

  const updateOrderStatus = useCallback((orderId: string) => {
    setOrders(prev =>
      prev.map(order => {
        if (order.id !== orderId) {
          return order;
        }
        const upcoming = nextStatus(order.status);
        if (!upcoming) {
          return order;
        }
        return upcoming === 'Delivered'
          ? {
              ...order,
              status: upcoming,
              deliveredAt: new Date().toISOString(),
              tip: 0,
            }
          : {...order, status: upcoming};
      }),
    );
  }, []);

  const toggleShift = useCallback((shiftKey: string) => {
    setBookedShiftKeys(prev =>
      prev.includes(shiftKey)
        ? prev.filter(k => k !== shiftKey)
        : [...prev, shiftKey],
    );
  }, []);

  const openMap = useCallback((order: RiderOrder) => {
    const url = googleMapsSearchUrl(`${order.latitude},${order.longitude}`);
    Linking.openURL(url).catch(() => {});
  }, []);

  // Derive stats from orders so they always stay in sync
  const today = todayKey();
  const activeOrders = useMemo(
    () => orders.filter(o => o.status !== 'Delivered'),
    [orders],
  );
  const completedOrders = useMemo(
    () =>
      orders.filter(
        o =>
          o.status === 'Delivered' &&
          o.deliveredAt &&
          localDateKey(new Date(o.deliveredAt)) === today,
      ),
    [orders, today],
  );
  const earnings = useMemo(
    () => completedOrders.reduce((sum, o) => sum + o.fee, 0),
    [completedOrders],
  );

  const progress = Math.min(1, earnings / dayData.target);

  // Weekly earnings derived from delivered orders
  const weeklyEarnings = useMemo(() => {
    const {start, end} = getWeekRange();
    const weekOrders = orders.filter(o => {
      if (o.status !== 'Delivered' || !o.deliveredAt) {
        return false;
      }
      const deliveredAt = new Date(o.deliveredAt);
      return (
        !Number.isNaN(deliveredAt.getTime()) &&
        deliveredAt >= start &&
        deliveredAt < end
      );
    });
    const deliveryPay = weekOrders.reduce((sum, o) => sum + o.fee, 0);
    const tips = weekOrders.reduce((sum, o) => sum + (o.tip ?? 0), 0);

    const grouped = new Map<string, RiderOrder[]>();
    for (const order of weekOrders) {
      const key = localDateKey(new Date(order.deliveredAt!));
      if (!grouped.has(key)) {
        grouped.set(key, []);
      }
      grouped.get(key)!.push(order);
    }
    const history = [...grouped.entries()].sort((a, b) =>
      b[0].localeCompare(a[0]),
    );

    return {deliveryPay, tips, total: deliveryPay + tips, count: weekOrders.length, history};
  }, [orders]);

  const availableShifts = useMemo(() => getAvailableShiftSlots(), []);
  const shiftsByDay = useMemo(() => {
    const map = new Map<string, ShiftSlot[]>();
    for (const slot of availableShifts) {
      if (!map.has(slot.dayLabel)) {
        map.set(slot.dayLabel, []);
      }
      map.get(slot.dayLabel)!.push(slot);
    }
    return [...map.entries()];
  }, [availableShifts]);

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={styles.headerLeft}>
        <Text style={styles.headerGreeting}>Rider Dashboard</Text>
        <Text style={styles.headerName}>{user.name}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={onOpenAuth}
        style={styles.accountButton}>
        <Text style={styles.accountButtonText}>Account</Text>
      </Pressable>
    </View>
  );

  const renderOnlineSwitch = () => (
    <Card style={styles.onlineCard}>
      <View style={styles.onlineRow}>
        <View style={styles.onlineInfo}>
          <Text style={styles.onlineTitle}>
            {isOnline ? 'Online' : 'Offline'}
          </Text>
          <Text style={styles.gpsStatus}>{gpsStatus}</Text>
          {permissionDenied ? (
            <Text style={styles.permissionError}>
              Location permission is required to go online.
            </Text>
          ) : null}
        </View>
        <Switch
          value={isOnline}
          onValueChange={toggleOnline}
          trackColor={{false: colors.line, true: colors.orangeSoft}}
          thumbColor={isOnline ? colors.orange : colors.muted}
        />
      </View>
      {isOnline && currentFix ? (
        <Text style={styles.locationText}>
          GPS: {currentFix.latitude.toFixed(5)}, {currentFix.longitude.toFixed(5)}
        </Text>
      ) : null}
    </Card>
  );

  const renderStats = () => (
    <View style={styles.statsGrid}>
      <Card style={styles.statCard}>
        <Text style={styles.statLabel}>Today's earnings</Text>
        <Text style={styles.statValue}>{money(earnings)}</Text>
        <View style={styles.progressTrack}>
          <View
            style={[styles.progressFill, {width: `${progress * 100}%`}]}
          />
        </View>
        <Text style={styles.statHint}>
          {money(earnings)} of {money(dayData.target)} target
        </Text>
      </Card>
      <Card style={styles.statCard}>
        <Text style={styles.statLabel}>Active deliveries</Text>
        <Text style={styles.statValue}>{activeOrders.length}</Text>
        <Text style={styles.statHint}>Orders in progress</Text>
      </Card>
      <Card style={styles.statCard}>
        <Text style={styles.statLabel}>Completed today</Text>
        <Text style={styles.statValue}>{completedOrders.length}</Text>
        <Text style={styles.statHint}>Delivered today</Text>
      </Card>
      <Card style={styles.statCard}>
        <Text style={styles.statLabel}>Distance covered today</Text>
        <Text style={styles.statValue}>
          {dayData.distanceKm.toFixed(2)} km
        </Text>
        <Text style={styles.statHint}>GPS tracked</Text>
      </Card>
    </View>
  );

  const renderOrderCard = (order: RiderOrder) => {
    const actionLabel =
      order.status !== 'Delivered'
        ? STATUS_ACTION_LABEL[order.status as Exclude<RiderOrderStatus, 'Delivered'>]
        : null;
    const isDelivered = order.status === 'Delivered';
    return (
      <Card key={order.id} style={styles.orderCard}>
        <View style={styles.orderHeader}>
          <Text style={styles.orderId}>ORDER {order.id}</Text>
          <View
            style={[
              styles.statusBadge,
              {backgroundColor: statusBadgeColor(order.status)},
            ]}>
            <Text
              style={[
                styles.statusBadgeText,
                {color: statusTextColor(order.status)},
              ]}>
              {order.status}
            </Text>
          </View>
        </View>
        <Text style={styles.orderRestaurant}>{order.restaurant}</Text>
        <View style={styles.orderLocationRow}>
          <Text style={styles.orderLocation}>{order.location}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => openMap(order)}
            style={styles.mapLink}>
            <Text style={styles.mapLinkText}>View map</Text>
          </Pressable>
        </View>
        <View style={styles.orderBottom}>
          <Text style={styles.orderEarning}>
            {isDelivered ? 'Earned' : 'Delivery fee'}: {money(order.fee)}
          </Text>
          {actionLabel ? (
            <AppButton
              title={actionLabel}
              onPress={() => updateOrderStatus(order.id)}
              variant="primary"
              style={styles.orderActionButton}
            />
          ) : (
            <Text style={styles.orderDone}>Completed</Text>
          )}
        </View>
      </Card>
    );
  };

  const renderHome = () => (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}>
      {renderHeader()}
      {renderOnlineSwitch()}
      <SectionTitle title="Today's summary" />
      {renderStats()}
      <SectionTitle title="Your assigned orders" />
      {orders.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Text style={styles.emptyText}>
            No orders assigned. Go online to receive new assignments.
          </Text>
        </Card>
      ) : (
        orders.map(renderOrderCard)
      )}
    </ScrollView>
  );

  const renderEarnings = () => {
    const {start, end} = getWeekRange();
    const rangeLabel = `${start.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
    })} - ${new Date(end.getTime() - 1).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })}`;
    return (
      <ScrollView
        style={commonStyles.screen}
        contentContainerStyle={commonStyles.content}>
        {renderHeader()}
        <SectionTitle
          title="Earnings"
          subtitle="Your earnings and delivered orders for this week."
        />
        <Card style={styles.weekTotalCard}>
          <Text style={styles.weekTotalLabel}>Total earned this week</Text>
          <Text style={styles.weekTotalValue}>
            {money(weeklyEarnings.total)}
          </Text>
          <Text style={styles.weekTotalRange}>{rangeLabel}</Text>
        </Card>
        <View style={styles.breakdownGrid}>
          <Card style={styles.breakdownItem}>
            <Text style={styles.breakdownItemLabel}>Delivery pay</Text>
            <Text style={styles.breakdownItemValue}>
              {money(weeklyEarnings.deliveryPay)}
            </Text>
          </Card>
          <Card style={styles.breakdownItem}>
            <Text style={styles.breakdownItemLabel}>Customer tips</Text>
            <Text style={styles.breakdownItemValue}>
              {money(weeklyEarnings.tips)}
            </Text>
          </Card>
          <Card style={styles.breakdownItem}>
            <Text style={styles.breakdownItemLabel}>Orders delivered</Text>
            <Text style={styles.breakdownItemValue}>
              {weeklyEarnings.count}
            </Text>
          </Card>
        </View>
        <SectionTitle title="Daily delivered-order history" />
        {weeklyEarnings.history.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              No delivered orders recorded this week.
            </Text>
          </Card>
        ) : (
          weeklyEarnings.history.map(([dateKey, dayOrders]) => {
            const day = new Date(`${dateKey}T00:00:00`);
            const dayTotal = dayOrders.reduce(
              (sum, o) => sum + o.fee + (o.tip ?? 0),
              0,
            );
            return (
              <Card key={dateKey} style={styles.historyDayCard}>
                <View style={styles.historyDayHeader}>
                  <Text style={styles.historyDayLabel}>
                    {day.toLocaleDateString('en-IN', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'short',
                    })}
                  </Text>
                  <Text style={styles.historyDayTotal}>{money(dayTotal)}</Text>
                </View>
                {dayOrders.map(order => (
                  <View key={order.id} style={styles.historyOrderRow}>
                    <View style={styles.historyOrderDetail}>
                      <Text style={styles.historyOrderRestaurant}>
                        {order.restaurant}
                      </Text>
                      <Text style={styles.historyOrderMeta}>
                        Order {order.id} · Fee {money(order.fee)} · Tip{' '}
                        {money(order.tip ?? 0)}
                      </Text>
                    </View>
                    <Text style={styles.historyOrderAmount}>
                      {money(order.fee + (order.tip ?? 0))}
                    </Text>
                  </View>
                ))}
              </Card>
            );
          })
        )}
      </ScrollView>
    );
  };

  const renderShifts = () => (
    <ScrollView
      style={commonStyles.screen}
      contentContainerStyle={commonStyles.content}>
      {renderHeader()}
      <SectionTitle
        title="Book a shift"
        subtitle="Choose an available delivery shift for the coming week."
      />
      <Text style={styles.shiftNote}>
        Demo bookings are saved on this device only and are not sent to a
        dispatch service.
      </Text>
      {shiftsByDay.length === 0 ? (
        <Card style={styles.emptyCard}>
          <Text style={styles.emptyText}>
            No upcoming shifts are available.
          </Text>
        </Card>
      ) : (
        shiftsByDay.map(([dayLabel, slots]) => (
          <Card key={dayLabel} style={styles.shiftDayCard}>
            <Text style={styles.shiftDayLabel}>{dayLabel}</Text>
            {slots.map(slot => {
              const booked = bookedShiftKeys.includes(slot.key);
              return (
                <View key={slot.key} style={styles.shiftRow}>
                  <Text style={styles.shiftRowLabel}>
                    {slot.label} · {slot.time}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{selected: booked}}
                    onPress={() => toggleShift(slot.key)}
                    style={[
                      styles.shiftBookButton,
                      booked && styles.shiftBookButtonBooked,
                    ]}>
                    <Text
                      style={[
                        styles.shiftBookButtonText,
                        booked && styles.shiftBookButtonTextBooked,
                      ]}>
                      {booked ? 'Booked' : 'Book shift'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </Card>
        ))
      )}
    </ScrollView>
  );

  const renderTabBar = () => (
    <View style={styles.tabBar}>
      {(
        [
          {key: 'home', label: 'Home'},
          {key: 'earnings', label: 'Earnings'},
          {key: 'shifts', label: 'Shifts'},
        ] as {key: TabKey; label: string}[]
      ).map(tab => {
        const isActive = activeTab === tab.key;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{selected: isActive}}
            onPress={() => setActiveTab(tab.key)}
            style={[styles.tabButton, isActive && styles.tabButtonActive]}>
            <Text
              style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <SafeAreaView style={commonStyles.screen} edges={['top', 'left', 'right']}>
      <View style={styles.container}>
        {activeTab === 'home' ? renderHome() : null}
        {activeTab === 'earnings' ? renderEarnings() : null}
        {activeTab === 'shifts' ? renderShifts() : null}
        {renderTabBar()}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  headerLeft: {
    flex: 1,
  },
  headerGreeting: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  headerName: {
    color: colors.ink,
    fontSize: 22,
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
  onlineCard: {
    marginBottom: 4,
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
    fontSize: 16,
    fontWeight: '700',
  },
  gpsStatus: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  permissionError: {
    color: colors.danger,
    fontSize: 12,
    marginTop: 6,
  },
  locationText: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 10,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    flexBasis: '47%',
    flexGrow: 1,
  },
  statLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  statValue: {
    color: colors.ink,
    fontSize: 22,
    fontWeight: '800',
    marginTop: 6,
  },
  statHint: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 4,
  },
  progressTrack: {
    backgroundColor: colors.line,
    borderRadius: 4,
    height: 6,
    marginTop: 8,
    overflow: 'hidden',
  },
  progressFill: {
    backgroundColor: colors.orange,
    borderRadius: 4,
    height: 6,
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
    fontSize: 11,
    fontWeight: '800',
  },
  statusBadge: {
    borderRadius: radii.small,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  orderRestaurant: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  orderLocationRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  orderLocation: {
    color: colors.muted,
    fontSize: 12,
    flex: 1,
    marginRight: 8,
  },
  mapLink: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  mapLinkText: {
    color: colors.orangeDark,
    fontSize: 12,
    fontWeight: '700',
  },
  orderBottom: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  orderEarning: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '800',
  },
  orderActionButton: {
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  orderDone: {
    color: colors.green,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 24,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 13,
    textAlign: 'center',
  },
  weekTotalCard: {
    backgroundColor: '#315d49',
    borderColor: '#315d49',
    padding: 20,
    marginBottom: 14,
  },
  weekTotalLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '700',
  },
  weekTotalValue: {
    color: '#ffffff',
    fontSize: 34,
    fontWeight: '800',
    marginTop: 6,
  },
  weekTotalRange: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11,
    marginTop: 4,
  },
  breakdownGrid: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 8,
  },
  breakdownItem: {
    flex: 1,
    padding: 14,
  },
  breakdownItemLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '700',
  },
  breakdownItemValue: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '800',
    marginTop: 6,
  },
  historyDayCard: {
    marginBottom: 10,
  },
  historyDayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomColor: colors.line,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: 4,
  },
  historyDayLabel: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '800',
  },
  historyDayTotal: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '800',
  },
  historyOrderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
  },
  historyOrderDetail: {
    flex: 1,
    marginRight: 8,
  },
  historyOrderRestaurant: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  historyOrderMeta: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 3,
  },
  historyOrderAmount: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
  shiftNote: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 16,
    marginBottom: 14,
  },
  shiftDayCard: {
    marginBottom: 10,
    padding: 15,
  },
  shiftDayLabel: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 8,
  },
  shiftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderTopColor: colors.line,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  shiftRowLabel: {
    color: colors.ink,
    fontSize: 12,
    flex: 1,
    marginRight: 8,
  },
  shiftBookButton: {
    minWidth: 82,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.small,
    borderColor: colors.line,
    borderWidth: 1,
    backgroundColor: colors.card,
    alignItems: 'center',
  },
  shiftBookButtonBooked: {
    borderColor: '#16a34a',
    backgroundColor: '#f0fdf4',
  },
  shiftBookButtonText: {
    color: colors.ink,
    fontSize: 10,
    fontWeight: '800',
  },
  shiftBookButtonTextBooked: {
    color: '#166534',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopColor: colors.line,
    borderTopWidth: 1,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
  },
  tabButtonActive: {
    borderTopColor: colors.orange,
    borderTopWidth: 2,
  },
  tabLabel: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: colors.orangeDark,
    fontWeight: '800',
  },
});
