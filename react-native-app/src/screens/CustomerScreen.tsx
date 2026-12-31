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
import {colors, radii, shadows} from '../theme';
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
          <View style={styles.brandRow}>
            <Image
              source={require('../../assets/images/achapot-icon.png')}
              style={styles.brandImage}
            />
            <Image
              source={require('../../assets/images/achapot-noodle.png')}
              style={styles.brandWordmark}
              resizeMode="contain"
            />
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onOpenAuth}
              style={styles.headerButton}>
              <Text style={styles.headerButtonText}>
                {user ? user.name.split(' ')[0] : 'Sign in'}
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
              style={[styles.headerButton, styles.headerCartButton]}>
              <Text style={styles.headerCartButtonText}>
                Cart ({cartCount})
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Bento Hero & Quick Tiles */}
        <View style={styles.hero}>
          <View style={styles.heroPill}>
            <Text style={styles.heroPillText}>FRESH PICKS · IMPHAL</Text>
          </View>
          <Text style={styles.heroTitle}>Good food, delivered calm & fast.</Text>
          <Text style={styles.heroSubtitle}>
            Handpicked neighborhood kitchens delivered right to your door.
          </Text>
        </View>

        <View style={styles.bentoRow}>
          <Pressable
            accessibilityRole="button"
            onPress={onOpenLocation}
            style={[styles.bentoTile, styles.locationBar]}>
            <Text style={styles.locationLabel}>Deliver to</Text>
            <Text style={styles.locationValue} numberOfLines={2}>
              {deliveryLocation || 'Set delivery location'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => setCartVisible(true)}
            style={[styles.bentoTile, styles.summaryTile]}>
            <Text style={styles.summaryTileLabel}>Your bag</Text>
            <Text style={styles.summaryTileValue}>
              {cartCount > 0 ? money(total) : 'Empty'}
            </Text>
            <Text style={styles.summaryTileHint}>
              {cartCount > 0 ? `${cartCount} item${cartCount === 1 ? '' : 's'}` : 'Tap menu +'}
            </Text>
          </Pressable>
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
  brandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  brandImage: {
    borderRadius: 8,
    height: 32,
    width: 32,
  },
  brandWordmark: {
    height: 34,
    width: 94,
  },
  headerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'flex-end',
    maxWidth: '68%',
  },
  headerButton: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: 13,
    paddingVertical: 8,
    ...shadows.subtle,
  },
  headerButtonText: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  headerCartButton: {
    backgroundColor: colors.teal,
    borderColor: colors.teal,
  },
  headerCartButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  hero: {
    backgroundColor: colors.teal,
    borderColor: colors.border,
    borderRadius: radii.large,
    borderWidth: 1,
    marginBottom: 12,
    padding: 22,
    ...shadows.card,
  },
  heroPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(16, 185, 129, 0.24)',
    borderRadius: radii.pill,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  heroPillText: {
    color: '#ECFDF5',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 29,
  },
  heroSubtitle: {
    color: 'rgba(255, 255, 255, 0.82)',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
  bentoRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 14,
  },
  bentoTile: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.large,
    borderWidth: 1,
    padding: 15,
    ...shadows.card,
  },
  locationBar: {
    flex: 1.35,
    justifyContent: 'center',
  },
  locationLabel: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  locationValue: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
    marginTop: 5,
  },
  summaryTile: {
    backgroundColor: colors.sageSoft,
    borderColor: 'rgba(16, 185, 129, 0.16)',
    flex: 1,
    justifyContent: 'center',
  },
  summaryTileLabel: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  summaryTileValue: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '800',
    marginTop: 4,
  },
  summaryTileHint: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  searchInput: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    color: colors.ink,
    fontSize: 14,
    marginBottom: 12,
    minHeight: 48,
    paddingHorizontal: 18,
    ...shadows.subtle,
  },
  chipsScroll: {
    marginBottom: 6,
    marginHorizontal: -18,
    paddingHorizontal: 18,
  },
  chip: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.pill,
    borderWidth: 1,
    marginRight: 8,
    paddingHorizontal: 16,
    paddingVertical: 9,
    ...shadows.subtle,
  },
  chipActive: {
    backgroundColor: colors.teal,
    borderColor: colors.teal,
  },
  chipText: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextActive: {
    color: '#ffffff',
  },
  dishCard: {
    marginBottom: 14,
    padding: 0,
    overflow: 'hidden',
  },
  dishImage: {
    height: 168,
    width: '100%',
  },
  dishInfo: {
    padding: 16,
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
    marginTop: 12,
  },
  dishPrice: {
    color: colors.teal,
    fontSize: 17,
    fontWeight: '800',
  },
  quantityControls: {
    alignItems: 'center',
    backgroundColor: colors.canvas,
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: 8,
    padding: 4,
  },
  quantityButton: {
    alignItems: 'center',
    backgroundColor: colors.sageSoft,
    borderRadius: radii.pill,
    justifyContent: 'center',
    minHeight: 30,
    minWidth: 30,
  },
  quantityButtonText: {
    color: colors.teal,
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
    alignSelf: 'flex-start',
    marginTop: 10,
  },
  restaurantLinkText: {
    color: colors.teal,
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
