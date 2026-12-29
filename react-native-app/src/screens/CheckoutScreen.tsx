import React, {useEffect, useMemo, useState} from 'react';
import {Linking, ScrollView, StyleSheet, Text, View} from 'react-native';
import {AppButton, AppModal, Card, Field, commonStyles} from '../components';
import {apiRequest} from '../api';
import {dishes} from '../data';
import {colors} from '../theme';
import type {
  Cart,
  Coordinates,
  DeliveryAddress,
  OrderResult,
  User,
} from '../types';
import {coordinatesUrl, isE164Phone, money} from '../utils';

export function CheckoutScreen({
  visible,
  cart,
  deliveryAddress,
  coordinates,
  deliveryLocation,
  user,
  onClose,
  onEditDelivery,
  onCartChange,
}: {
  visible: boolean;
  cart: Cart;
  deliveryAddress: DeliveryAddress;
  coordinates: Coordinates | null;
  deliveryLocation: string;
  user: User | null;
  onClose: () => void;
  onEditDelivery: () => void;
  onCartChange: (cart: Cart) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<OrderResult | null>(null);

  const lines = useMemo(
    () =>
      Object.entries(cart)
        .map(([id, quantity]) => ({
          dish: dishes.find(dish => dish.id === Number(id)),
          quantity,
        }))
        .filter(line => Boolean(line.dish)),
    [cart],
  );
  const subtotal = lines.reduce(
    (total, line) => total + (line.dish?.price || 0) * line.quantity,
    0,
  );
  const deliveryFee = subtotal ? 39 : 0;
  const total = subtotal + deliveryFee;

  useEffect(() => {
    if (!visible) return;
    setName(user?.name || '');
    setPhone(user?.phone || '');
    setAddress(
      [
        deliveryAddress.houseFlat,
        deliveryAddress.floorNumber,
        deliveryAddress.buildingStreet,
        deliveryAddress.areaLocality,
        deliveryAddress.landmark,
      ]
        .filter(Boolean)
        .join(', ') || deliveryLocation,
    );
    setStatus('');
    setResult(null);
  }, [visible, user, deliveryAddress, deliveryLocation]);

  const placeOrder = async () => {
    if (!name.trim() || !address.trim()) {
      setStatus('Enter your name and delivery address.');
      return;
    }
    if (!isE164Phone(phone.trim())) {
      setStatus('Enter a phone number in E.164 format, such as +919876543210.');
      return;
    }
    if (!lines.length) {
      setStatus('Add at least one menu item before placing your order.');
      return;
    }
    setSubmitting(true);
    setStatus('Saving your order and preparing UPI payment...');
    try {
      const order = await apiRequest<OrderResult>('/api/orders', {
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim(),
        items: lines.map(line => ({id: line.dish!.id, quantity: line.quantity})),
        deliveryDetails: {
          ...deliveryAddress,
          latitude: coordinates?.latitude ?? null,
          longitude: coordinates?.longitude ?? null,
        },
      });
      setResult(order);
      setStatus('');
      onCartChange({});
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not save your order.');
    } finally {
      setSubmitting(false);
    }
  };

  const done = () => {
    setResult(null);
    setStatus('');
    onClose();
  };

  return (
    <AppModal visible={visible} title={result ? 'Awaiting UPI payment' : 'Checkout'} onClose={done}>
      {result ? (
        <View style={styles.paymentState}>
          <Text style={commonStyles.title}>Order saved</Text>
          <Text style={commonStyles.subtitle}>
            Order {result.orderId.slice(0, 8)} is pending. Pay {money(result.amountPaise / 100)} to{' '}
            {result.merchantVpa} in your UPI app.
          </Text>
          <AppButton
            title={`Open UPI app to pay ${money(result.amountPaise / 100)}`}
            onPress={() => {
              Linking.openURL(result.upiUri).catch(() =>
                setStatus('Could not open a UPI app on this device.'),
              );
            }}
            style={styles.paymentButton}
          />
          {status ? <Text style={commonStyles.error}>{status}</Text> : null}
          <Text style={commonStyles.muted}>
            This prototype records payment as pending and cannot verify completion automatically.
          </Text>
          <AppButton title="Back to menu" variant="secondary" onPress={done} style={styles.paymentButton} />
        </View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled">
          <Card style={styles.deliveryCard}>
            <View style={commonStyles.row}>
              <Text style={styles.cardTitle}>Delivery details for your rider</Text>
              <AppButton title="Edit" variant="ghost" onPress={onEditDelivery} />
            </View>
            <Text style={styles.deliveryPlace}>{deliveryLocation}</Text>
            <Text style={commonStyles.muted}>
              {[
                deliveryAddress.houseFlat,
                deliveryAddress.floorNumber,
                deliveryAddress.buildingStreet,
                deliveryAddress.areaLocality,
                deliveryAddress.landmark,
              ]
                .filter(Boolean)
                .join(', ') || 'Not provided'}
            </Text>
            <Text style={commonStyles.muted}>
              Rider instructions: {deliveryAddress.instructions || 'None'}
            </Text>
            {coordinates ? (
              <AppButton
                title="Open pinned location in Google Maps"
                variant="ghost"
                onPress={() => Linking.openURL(coordinatesUrl(coordinates))}
                style={styles.mapLink}
              />
            ) : null}
          </Card>
          <Field label="Your name" value={name} onChangeText={setName} placeholder="Alex Morgan" />
          <Field
            label="Delivery address"
            value={address}
            onChangeText={setAddress}
            placeholder="123 Main Street, Apt 4"
            multiline
          />
          <Field
            label="Phone number"
            value={phone}
            onChangeText={setPhone}
            placeholder="+919876543210"
            keyboardType="phone-pad"
          />
          <View style={styles.summary}>
            <View style={commonStyles.row}>
              <Text style={commonStyles.muted}>Subtotal</Text>
              <Text style={styles.summaryText}>{money(subtotal)}</Text>
            </View>
            <View style={commonStyles.row}>
              <Text style={commonStyles.muted}>Delivery</Text>
              <Text style={styles.summaryText}>{money(deliveryFee)}</Text>
            </View>
            <View style={[commonStyles.row, styles.totalRow]}>
              <Text style={styles.totalText}>Total</Text>
              <Text style={styles.totalText}>{money(total)}</Text>
            </View>
          </View>
          {status ? <Text style={commonStyles.error}>{status}</Text> : null}
          <AppButton
            title={`Place my order - ${money(total)}`}
            loading={submitting}
            disabled={!lines.length}
            onPress={placeOrder}
          />
          <Text style={[commonStyles.muted, styles.secureNote]}>
            Safe and secure checkout. Payment is completed in your UPI app.
          </Text>
        </ScrollView>
      )}
    </AppModal>
  );
}

const styles = StyleSheet.create({
  deliveryCard: {
    marginBottom: 12,
  },
  cardTitle: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
  deliveryPlace: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
    marginVertical: 8,
  },
  mapLink: {
    alignSelf: 'flex-start',
    paddingHorizontal: 0,
  },
  summary: {
    borderColor: colors.line,
    borderTopWidth: 1,
    marginTop: 12,
    paddingTop: 12,
  },
  summaryText: {
    color: colors.ink,
    fontSize: 13,
  },
  totalRow: {
    borderColor: colors.line,
    borderTopWidth: 1,
    marginTop: 10,
    paddingTop: 10,
  },
  totalText: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '800',
  },
  secureNote: {
    marginTop: 10,
    textAlign: 'center',
  },
  paymentState: {
    paddingVertical: 12,
  },
  paymentButton: {
    marginTop: 18,
  },
});
