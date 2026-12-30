import React, {useEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {apiRequest} from '../api';
import {AppButton, AppModal, Field, commonStyles} from '../components';
import {colors, radii, shadows} from '../theme';
import type {AuthResponse, Role, User} from '../types';
import {isE164Phone} from '../utils';

export interface AuthScreenProps {
  visible: boolean;
  user: User | null;
  onClose: () => void;
  onSession: (user: User, sessionToken?: string) => void;
  onLogout: () => void | Promise<void>;
}

type AuthMode = 'login' | 'register';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmail(value: string) {
  return emailPattern.test(value.trim());
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'The request could not be completed. Please try again.';
}

function DetailRow({label, value}: {label: string; value: string}) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

export function AuthScreen({
  visible,
  user,
  onClose,
  onSession,
  onLogout,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [loginRole, setLoginRole] = useState<Role>('customer');
  const [registerRole, setRegisterRole] = useState<Role>('customer');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [registerName, setRegisterName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPhone, setRegisterPhone] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setBusy(null);
      setError(null);
      setNotice(null);
    }
  }, [visible]);

  const isBusy = busy !== null;

  const perform = async (key: string, action: () => Promise<void>) => {
    if (busy !== null) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const changeMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setNotice(null);
  };

  const changeLoginRole = (role: Role) => {
    setLoginRole(role);
    setError(null);
    setNotice(null);
  };

  const changeRegisterRole = (role: Role) => {
    setRegisterRole(role);
    setError(null);
    setNotice(null);
  };

  const handleLogin = () => {
    const identifier = loginIdentifier.trim();
    const validIdentifier = identifier.includes('@')
      ? isValidEmail(identifier)
      : isE164Phone(identifier);
    if (!validIdentifier) {
      setError('Enter a valid email address or E.164 phone number.');
      return;
    }
    if (!loginPassword) {
      setError('Enter your password.');
      return;
    }
    perform('login', async () => {
      const response = await apiRequest<AuthResponse>('/api/login', {
        role: loginRole,
        identifier,
        password: loginPassword,
      });
      if (!response.sessionToken) {
        throw new Error('The service did not return a secure session.');
      }
      onSession(response.user, response.sessionToken);
    });
  };

  const handleRegister = () => {
    const name = registerName.trim();
    const email = registerEmail.trim().toLowerCase();
    const phone = registerPhone.trim();
    if (!name) {
      setError('Enter your name.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Enter a valid email address.');
      return;
    }
    if (!isE164Phone(phone)) {
      setError('Enter a phone number in E.164 format, for example +919876543210.');
      return;
    }
    if (registerPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    perform('register', async () => {
      const response = await apiRequest<AuthResponse>('/api/register', {
        name,
        email,
        phone,
        role: registerRole,
        password: registerPassword,
      });
      if (!response.sessionToken) {
        throw new Error('The service did not return a secure session.');
      }
      onSession(response.user, response.sessionToken);
    });
  };

  const handleLogout = () => {
    perform('logout', async () => {
      await onLogout();
    });
  };

  const roleOptions: Array<{value: Role; label: string; hint: string}> = [
    {value: 'customer', label: 'Customer', hint: 'Order'},
    {value: 'rider', label: 'Rider', hint: 'Deliver'},
  ];

  const renderRoleSelector = (selected: Role, onSelect: (role: Role) => void) => (
    <View style={styles.roleBentoRow}>
      {roleOptions.map(option => {
        const active = selected === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{selected: active}}
            onPress={() => onSelect(option.value)}
            style={({pressed}) => [
              styles.roleTile,
              active && styles.roleTileActive,
              pressed && styles.tilePressed,
            ]}>
            <Text style={[styles.roleTileLabel, active && styles.roleTileLabelActive]}>
              {option.label}
            </Text>
            <Text style={[styles.roleTileHint, active && styles.roleTileHintActive]}>
              {option.hint}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  const renderLoggedOut = () => (
    <View style={styles.bentoStack}>
      <View style={styles.heroCard}>
        <View style={styles.brandBadge}>
          <View style={styles.brandDot} />
          <Text style={styles.brandBadgeText}>ACHAPOT</Text>
        </View>
        <Text style={styles.heroTitle}>Fresh food, calm delivery.</Text>
        <Text style={styles.heroSubtitle}>
          Sign in or create an account to order or deliver.
        </Text>
      </View>

      <View style={styles.segmentedTrack}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{selected: mode === 'login'}}
          onPress={() => changeMode('login')}
          style={({pressed}) => [
            styles.segmentedItem,
            mode === 'login' && styles.segmentedItemActive,
            pressed && styles.tilePressed,
          ]}>
          <Text
            style={[
              styles.segmentedText,
              mode === 'login' && styles.segmentedTextActive,
            ]}>
            Login
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{selected: mode === 'register'}}
          onPress={() => changeMode('register')}
          style={({pressed}) => [
            styles.segmentedItem,
            mode === 'register' && styles.segmentedItemActive,
            pressed && styles.tilePressed,
          ]}>
          <Text
            style={[
              styles.segmentedText,
              mode === 'register' && styles.segmentedTextActive,
            ]}>
            Register
          </Text>
        </Pressable>
      </View>

      {mode === 'login' ? (
        <View style={styles.formCard}>
          <Text style={commonStyles.sectionTitle}>Account login</Text>
          <Text style={commonStyles.sectionSubtitle}>
            Choose your account type and sign in with email or phone.
          </Text>
          {renderRoleSelector(loginRole, changeLoginRole)}
          <Field
            label="Email or phone number"
            value={loginIdentifier}
            onChangeText={setLoginIdentifier}
            placeholder="you@example.com or +919876543210"
            autoCapitalize="none"
          />
          <Field
            label="Password"
            value={loginPassword}
            onChangeText={setLoginPassword}
            placeholder="Your password"
            secureTextEntry
          />
          <AppButton
            title="Sign in"
            onPress={handleLogin}
            loading={busy === 'login'}
            disabled={isBusy}
            style={styles.actionButton}
          />
        </View>
      ) : (
        <View style={styles.formCard}>
          <Text style={commonStyles.sectionTitle}>Create an account</Text>
          <Text style={commonStyles.sectionSubtitle}>
            Enter your account details to get started.
          </Text>
          {renderRoleSelector(registerRole, changeRegisterRole)}
          <Field
            label="Full name"
            value={registerName}
            onChangeText={setRegisterName}
            placeholder="Your full name"
            autoCapitalize="words"
          />
          <Field
            label="Email address"
            value={registerEmail}
            onChangeText={setRegisterEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
          />
          <Field
            label="Phone number (E.164)"
            value={registerPhone}
            onChangeText={setRegisterPhone}
            placeholder="+919876543210"
            keyboardType="phone-pad"
          />
          <Field
            label="Password"
            value={registerPassword}
            onChangeText={setRegisterPassword}
            placeholder="At least 8 characters"
            secureTextEntry
          />

          <AppButton
            title={`Create ${registerRole} account`}
            onPress={handleRegister}
            loading={busy === 'register'}
            disabled={isBusy}
            style={styles.actionButton}
          />
        </View>
      )}
    </View>
  );

  const renderAccount = () => {
    if (!user) return null;
    return (
      <>
        <Text style={commonStyles.title}>Your account</Text>
        <Text style={commonStyles.subtitle}>Your signed-in account details.</Text>
        <View style={styles.detailsCard}>
          <DetailRow label="Name" value={user.name} />
          <DetailRow label="Email" value={user.email} />
          <DetailRow label="Phone" value={user.phone} />
          <DetailRow
            label="Role"
            value={
              user.role === 'rider'
                ? 'Delivery rider'
                : user.role === 'restaurant'
                  ? `Restaurant${user.restaurant_name ? ` · ${user.restaurant_name}` : ''}`
                  : 'Customer'
            }
          />
        </View>
        <AppButton
          title="Log out"
          variant="danger"
          onPress={handleLogout}
          loading={busy === 'logout'}
          disabled={isBusy}
          style={styles.logoutButton}
        />
      </>
    );
  };

  if (!visible) return null;

  const content = (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={commonStyles.content}
      keyboardShouldPersistTaps="handled">
      {error ? <Text style={commonStyles.error}>{error}</Text> : null}
      {notice ? <Text style={commonStyles.success}>{notice}</Text> : null}
      {user ? renderAccount() : renderLoggedOut()}
    </ScrollView>
  );

  if (!user) {
    return <SafeAreaView style={commonStyles.screen}>{content}</SafeAreaView>;
  }

  return (
    <AppModal visible title="Account access" onClose={onClose}>
      {content}
    </AppModal>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flexShrink: 1,
  },
  bentoStack: {
    gap: 14,
  },
  heroCard: {
    backgroundColor: colors.teal,
    borderColor: colors.border,
    borderRadius: radii.large,
    borderWidth: 1,
    padding: 22,
    ...shadows.card,
  },
  brandBadge: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  brandDot: {
    backgroundColor: colors.sage,
    borderRadius: radii.pill,
    height: 8,
    width: 8,
  },
  brandBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
    lineHeight: 33,
  },
  heroSubtitle: {
    color: 'rgba(255, 255, 255, 0.84)',
    fontSize: 13,
    lineHeight: 20,
    marginTop: 8,
  },
  segmentedTrack: {
    backgroundColor: '#E5E7EB',
    borderRadius: radii.pill,
    flexDirection: 'row',
    padding: 4,
  },
  segmentedItem: {
    alignItems: 'center',
    borderRadius: radii.pill,
    flex: 1,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 12,
  },
  segmentedItemActive: {
    backgroundColor: colors.card,
    ...shadows.subtle,
  },
  segmentedText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  segmentedTextActive: {
    color: colors.teal,
  },
  formCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.large,
    borderWidth: 1,
    padding: 18,
    ...shadows.card,
  },
  roleBentoRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
    marginTop: 14,
  },
  roleTile: {
    alignItems: 'center',
    backgroundColor: colors.canvas,
    borderColor: colors.border,
    borderRadius: radii.medium,
    borderWidth: 1,
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 12,
  },
  roleTileActive: {
    backgroundColor: colors.sageSoft,
    borderColor: colors.sage,
  },
  roleTileLabel: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '800',
  },
  roleTileLabelActive: {
    color: colors.teal,
  },
  roleTileHint: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  roleTileHintActive: {
    color: colors.teal,
  },
  tilePressed: {
    opacity: 0.82,
    transform: [{scale: 0.98}],
  },
  actionButton: {
    marginTop: 10,
  },
  detailsCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.large,
    borderWidth: 1,
    marginTop: 16,
    paddingHorizontal: 16,
    ...shadows.card,
  },
  detailRow: {
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  detailLabel: {
    color: colors.muted,
    fontSize: 13,
    marginRight: 12,
  },
  detailValue: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  logoutButton: {
    marginTop: 24,
  },
});

export default AuthScreen;
