import React, {useMemo, useState} from 'react';
import {
  Alert,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {AppButton, AppModal, Card, SectionTitle, commonStyles} from '../components';
import {dishes, restaurants} from '../data';
import {colors, radii} from '../theme';
import type {Cart, Dish, Restaurant, User} from '../types';
import {googleMapsRestaurantUrl, money} from '../utils';
import {CustomerOrders} from './CustomerOrders';

const DELIVERY_FEE = 39;

type CustomerScreenProps = {
  user: User | null;
  cart: Cart;
  onCartChange: (cart: Cart) => void;
  deliveryLocation: string;
  onOpenLocation: () => void;
  onOpenAuth: () => void;
  onCheckout: () => void;
};

export function CustomerScreen({
  user,
  cart,
  onCartChange,
  deliveryLocation,
  onOpenLocation,
  onOpenAuth,
  onCheckout,
}: CustomerScreenProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [selectedRestaurant, setSelectedRestaurant] =
    useState<Restaurant | null>(null);
  const [cartVisible, setCartVisible] = useState(false);
  const [ordersVisible, setOrdersVisible] = useState(false);

  const categories = useMemo(() => {
    const cats = new Set(dishes.map(dish => dish.category));
    return ['All', ...Array.from(cats)];
  }, []);

  const filteredDishes = useMemo(() => {
    return dishes.filter(dish => {
      const matchesSearch =
        searchQuery.trim() === '' ||
        dish.name.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
        `${dish.restaurantName} ${dish.desc} ${dish.category}`
          .toLowerCase()
          .includes(searchQuery.trim().toLowerCase());
      const matchesCategory =
        activeCategory === 'All' || dish.category === activeCategory;
      return matchesSearch && matchesCategory;
    });
  }, [searchQuery, activeCategory]);

  const cartEntries = useMemo(() => {
    return Object.entries(cart)
      .map(([id, qty]) => ({
        dish: dishes.find(d => d.id === Number(id)),
        qty,
      }))
      .filter((entry): entry is {dish: Dish; qty: number} => !!entry.dish);
  }, [cart]);

  const cartCount = useMemo(
    () => cartEntries.reduce((sum, entry) => sum + entry.qty, 0),
    [cartEntries],
  );

  const subtotal = useMemo(
    () =>
      cartEntries.reduce((sum, entry) => sum + entry.dish.price * entry.qty, 0),
    [cartEntries],
  );

  const total = subtotal + (cartCount > 0 ? DELIVERY_FEE : 0);

  const updateQuantity = (dishId: number, delta: number) => {
    const next = {...cart};
    const current = next[dishId] ?? 0;
    const selectedDish = dishes.find(dish => dish.id === dishId);
    if (delta > 0 && current === 0 && selectedDish) {
      const hasOtherRestaurant = Object.entries(cart).some(([id, quantity]) => {
        if (quantity <= 0) return false;
        const existingDish = dishes.find(dish => dish.id === Number(id));
        return existingDish && existingDish.restaurantName !== selectedDish.restaurantName;
      });
      if (hasOtherRestaurant) {
        Alert.alert(
          'One restaurant per order',
          'Clear your cart before adding items from a different restaurant.',
        );
        return;
      }
    }
    const updated = current + delta;
    if (updated <= 0) {
      delete next[dishId];
    } else {
      next[dishId] = updated;
    }
    onCartChange(next);
  };

  const openRestaurantMaps = (restaurant: Restaurant) => {
    const url = googleMapsRestaurantUrl(restaurant);
    Linking.openURL(url).catch(() => {});
  };

  return (
    <SafeAreaView style={commonStyles.screen} edges={['top', 'left', 'right']}>
      <ScrollView
        style={commonStyles.screen}
        contentContainerStyle={commonStyles.content}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.brand}>ACHAPOT</Text>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenAuth}
              style={styles.headerButton}>
              <Text style={styles.headerButtonText}>
                {user ? user.name : 'Sign in'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setOrdersVisible(true)}
              style={styles.headerButton}>
              <Text style={styles.headerButtonText}>Orders</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setCartVisible(true)}
              style={styles.headerButton}>
              <Text style={styles.headerButtonText}>
                Cart ({cartCount})
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Delivery location */}
        <Pressable
          accessibilityRole="button"
          onPress={onOpenLocation}
          style={styles.locationBar}>
          <Text style={styles.locationLabel}>Deliver to</Text>
          <Text style={styles.locationValue} numberOfLines={1}>
            {deliveryLocation || 'Set delivery location'}
          </Text>
        </Pressable>

        {/* Hero */}
        <View style={styles.hero}>
          <Text style={styles.heroTitle}>Good food, delivered fast</Text>
          <Text style={styles.heroSubtitle}>
            Order from the best restaurants in Imphal.
          </Text>
        </View>

        {/* Search */}
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search dishes or restaurants"
          placeholderTextColor={colors.muted}
          style={styles.searchInput}
        />

        {/* Category chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipsScroll}>
          {categories.map(category => {
            const active = category === activeCategory;
            return (
              <Pressable
                key={category}
                accessibilityRole="button"
                onPress={() => setActiveCategory(category)}
                style={[styles.chip, active && styles.chipActive]}>
                <Text
                  style={[styles.chipText, active && styles.chipTextActive]}>
                  {category}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Dish cards */}
        <SectionTitle title="Menu" subtitle="Use + to add a dish to your cart" />
        {filteredDishes.length === 0 ? (
          <Text style={commonStyles.muted}>No dishes found.</Text>
        ) : (
          filteredDishes.map(dish => {
            const qty = cart[dish.id] ?? 0;
            const restaurant = restaurants.find(
              r => r.name === dish.restaurantName,
            );
            return (
              <Card key={dish.id} style={styles.dishCard}>
                <Image source={{uri: dish.image}} style={styles.dishImage} />
                <View style={styles.dishInfo}>
                  <Text style={styles.dishName}>{dish.name}</Text>
                  <Text style={commonStyles.muted}>
                    {dish.restaurantName} | {dish.category}
                  </Text>
                  <Text style={styles.dishDesc} numberOfLines={2}>
                    {dish.desc}
                  </Text>
                  <View style={styles.dishFooter}>
                    <Text style={styles.dishPrice}>{money(dish.price)}</Text>
                    <View style={styles.quantityControls}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => updateQuantity(dish.id, -1)}
                        style={styles.quantityButton}
                        disabled={qty === 0}>
                        <Text
                          style={[
                            styles.quantityButtonText,
                            qty === 0 && styles.quantityButtonTextDisabled,
                          ]}>
                          -
                        </Text>
                      </Pressable>
                      <Text style={styles.quantityValue}>{qty}</Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => updateQuantity(dish.id, 1)}
                        style={styles.quantityButton}>
                        <Text style={styles.quantityButtonText}>+</Text>
                      </Pressable>
                    </View>
                  </View>
                  {restaurant ? (
                    <Pressable
                      accessibilityRole="link"
                      onPress={() => setSelectedRestaurant(restaurant)}
                      style={styles.restaurantLink}>
                      <Text style={styles.restaurantLinkText}>
                        View restaurant
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {/* Restaurant details modal */}
      <AppModal
        visible={selectedRestaurant !== null}
        title={selectedRestaurant?.name ?? 'Restaurant'}
        onClose={() => setSelectedRestaurant(null)}>
        {selectedRestaurant ? (
          <View>
            <Text style={commonStyles.subtitle}>
              Type: {selectedRestaurant.type}
            </Text>
            <Text style={styles.modalActions}>Menu items</Text>
            {dishes
              .filter(dish => dish.restaurantName === selectedRestaurant.name)
              .map(dish => (
                <View key={dish.id} style={styles.cartItem}>
                  <View style={styles.cartItemInfo}>
                    <Text style={styles.cartItemName}>{dish.name}</Text>
                    <Text style={commonStyles.muted}>{dish.desc}</Text>
                  </View>
                  <Text style={styles.cartItemTotal}>{money(dish.price)}</Text>
                  <AppButton
                    title="Add"
                    onPress={() => updateQuantity(dish.id, 1)}
                    style={styles.restaurantAddButton}
                  />
                </View>
              ))}
            <View style={styles.modalActions}>
              <AppButton
                title="Open in Google Maps"
                variant="secondary"
                onPress={() => openRestaurantMaps(selectedRestaurant)}
              />
            </View>
          </View>
        ) : null}
      </AppModal>

      {/* Cart modal */}
      <AppModal
        visible={cartVisible}
        title="Your Cart"
        onClose={() => setCartVisible(false)}>
        {cartEntries.length === 0 ? (
          <Text style={commonStyles.muted}>Your cart is empty.</Text>
        ) : (
          <View>
            <ScrollView style={styles.cartItems} nestedScrollEnabled>
              {cartEntries.map(({dish, qty}) => (
                <View key={dish.id} style={styles.cartItem}>
                  <View style={styles.cartItemInfo}>
                    <Text style={styles.cartItemName}>{dish.name}</Text>
                    <Text style={commonStyles.muted}>
                      {money(dish.price)} each
                    </Text>
                  </View>
                  <View style={styles.quantityControls}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => updateQuantity(dish.id, -1)}
                      style={styles.quantityButton}>
                      <Text style={styles.quantityButtonText}>-</Text>
                    </Pressable>
                    <Text style={styles.quantityValue}>{qty}</Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => updateQuantity(dish.id, 1)}
                      style={styles.quantityButton}>
                      <Text style={styles.quantityButtonText}>+</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.cartItemTotal}>
                    {money(dish.price * qty)}
                  </Text>
                </View>
              ))}
            </ScrollView>

            <View style={styles.cartSummary}>
              <View style={commonStyles.row}>
                <Text style={commonStyles.muted}>Subtotal</Text>
                <Text style={styles.summaryText}>{money(subtotal)}</Text>
              </View>
              <View style={commonStyles.row}>
                <Text style={commonStyles.muted}>Delivery fee</Text>
                <Text style={styles.summaryText}>
                  {money(cartCount > 0 ? DELIVERY_FEE : 0)}
                </Text>
              </View>
              <View style={[commonStyles.row, styles.totalRow]}>
                <Text style={styles.totalLabel}>Total</Text>
                <Text style={styles.totalValue}>{money(total)}</Text>
              </View>
            </View>

            <View style={styles.cartActions}>
              <AppButton
                title="Clear cart"
                variant="secondary"
                onPress={() => {
                  onCartChange({});
                  setCartVisible(false);
                }}
                style={styles.cartActionButton}
              />
              <AppButton
                title="Checkout"
                onPress={() => {
                  setCartVisible(false);
                  onCheckout();
                }}
                style={styles.cartActionButton}
              />
            </View>
          </View>
        )}
      </AppModal>

      {user ? (
        <CustomerOrders
          visible={ordersVisible}
          user={user}
          onClose={() => setOrdersVisible(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  brand: {
    color: colors.ink,
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: 1,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'flex-end',
    maxWidth: '65%',
  },
  headerButton: {
    backgroundColor: colors.orangeSoft,
    borderRadius: radii.small,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  headerButtonText: {
    color: colors.orangeDark,
    fontSize: 12,
    fontWeight: '700',
  },
  locationBar: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderRadius: radii.medium,
    borderWidth: 1,
    marginBottom: 14,
    padding: 12,
  },
  locationLabel: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  locationValue: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 3,
  },
  hero: {
    backgroundColor: colors.orangeSoft,
    borderRadius: radii.large,
    marginBottom: 14,
    padding: 20,
  },
  heroTitle: {
    color: colors.ink,
    fontSize: 22,
    fontWeight: '800',
  },
  heroSubtitle: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 6,
  },
  searchInput: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderRadius: radii.medium,
    borderWidth: 1,
    color: colors.ink,
    fontSize: 14,
    marginBottom: 12,
    minHeight: 46,
    paddingHorizontal: 12,
  },
  chipsScroll: {
    marginBottom: 6,
    marginHorizontal: -18,
    paddingHorizontal: 18,
  },
  chip: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderRadius: radii.small,
    borderWidth: 1,
    marginRight: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipActive: {
    backgroundColor: colors.orange,
    borderColor: colors.orange,
  },
  chipText: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  dishCard: {
    marginBottom: 12,
    padding: 0,
    overflow: 'hidden',
  },
  dishImage: {
    height: 160,
    width: '100%',
  },
  dishInfo: {
    padding: 14,
  },
  dishName: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  dishDesc: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  dishFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  dishPrice: {
    color: colors.orangeDark,
    fontSize: 16,
    fontWeight: '800',
  },
  quantityControls: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  quantityButton: {
    alignItems: 'center',
    backgroundColor: colors.orangeSoft,
    borderRadius: radii.small,
    justifyContent: 'center',
    minHeight: 32,
    minWidth: 32,
  },
  quantityButtonText: {
    color: colors.orangeDark,
    fontSize: 16,
    fontWeight: '800',
  },
  quantityButtonTextDisabled: {
    color: colors.muted,
  },
  quantityValue: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
    minWidth: 20,
    textAlign: 'center',
  },
  restaurantLink: {
    marginTop: 8,
  },
  restaurantLinkText: {
    color: colors.orangeDark,
    fontSize: 12,
    fontWeight: '700',
  },
  modalActions: {
    marginTop: 16,
  },
  restaurantAddButton: {
    minHeight: 36,
    marginLeft: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  cartItems: {
    maxHeight: 300,
  },
  cartItem: {
    alignItems: 'center',
    borderBottomColor: colors.line,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  cartItemInfo: {
    flex: 1,
  },
  cartItemName: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  cartItemTotal: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '800',
    marginLeft: 10,
    minWidth: 60,
    textAlign: 'right',
  },
  cartSummary: {
    borderTopColor: colors.line,
    borderTopWidth: 1,
    marginTop: 8,
    paddingTop: 12,
  },
  summaryText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  totalRow: {
    marginTop: 8,
  },
  totalLabel: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  totalValue: {
    color: colors.orangeDark,
    fontSize: 18,
    fontWeight: '900',
  },
  cartActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  cartActionButton: {
    flex: 1,
  },
});
