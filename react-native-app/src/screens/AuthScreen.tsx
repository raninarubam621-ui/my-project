import React, {useEffect, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {apiRequest} from '../api';
import {AppButton, AppModal, Field, commonStyles} from '../components';
import {colors, radii} from '../theme';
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

type OtpRequestResponse = {
  challengeId: string;
  expiresAt?: string;
  expiresInSeconds?: number;
  delivery?: string;
};

type OtpVerifyResponse = {
  verified?: boolean;
  message?: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const restaurantOptions = ['Mellow', 'Laziz Pizza'];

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
  const [registerRestaurantName, setRegisterRestaurantName] = useState('Mellow');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [registerName, setRegisterName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPhone, setRegisterPhone] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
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

  const resetSignupOtp = () => {
    setOtp('');
    setOtpChallengeId('');
    setOtpSent(false);
    setOtpVerified(false);
  };

  const changeMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    resetSignupOtp();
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
    resetSignupOtp();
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

  const handleOtpRequest = () => {
    const email = registerEmail.trim().toLowerCase();
    const phone = registerPhone.trim();
    if (!isValidEmail(email)) {
      setError('Enter a valid email address before requesting a verification code.');
      return;
    }
    if (!isE164Phone(phone)) {
      setError('Enter a phone number in E.164 format before requesting a verification code.');
      return;
    }
    setOtpChallengeId('');
    setOtpSent(false);
    setOtpVerified(false);
    perform('otpRequest', async () => {
      const response = await apiRequest<OtpRequestResponse>('/api/otp/request', {
        role: registerRole,
        purpose: 'signup',
        phone,
        email,
      });
      if (!response.challengeId) {
        throw new Error('The service did not return a verification challenge.');
      }
      setOtpChallengeId(response.challengeId);
      setOtp('');
      setOtpSent(true);
      setOtpVerified(false);
      setNotice(`A verification code was sent to ${email}.`);
    });
  };

  const verifyOtpChallenge = async (challengeId: string, code: string) => {
    if (!challengeId) throw new Error('Request an email verification code first.');
    const normalizedCode = code.trim();
    if (!/^\d{6}$/.test(normalizedCode)) {
      throw new Error('Enter the 6-digit email verification code.');
    }
    const response = await apiRequest<OtpVerifyResponse>('/api/otp/verify', {
      challengeId,
      code: normalizedCode,
    });
    if (!response.verified) {
      throw new Error(response.message ?? 'The email verification code is not valid.');
    }
    setOtpVerified(true);
  };

  const handleOtpVerify = () => {
    perform('otpVerify', async () => {
      await verifyOtpChallenge(otpChallengeId, otp);
      setNotice('Email address verified.');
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
    if (registerRole === 'restaurant' && !restaurantOptions.includes(registerRestaurantName)) {
      setError('Choose a restaurant from the ACHAPOT menu.');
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
    if (!otpChallengeId || !otpVerified) {
      setError('Send and verify your email code before creating an account.');
      return;
    }
    perform('register', async () => {
      const response = await apiRequest<AuthResponse>('/api/register', {
        name,
        email,
        phone,
        role: registerRole,
        restaurantName: registerRole === 'restaurant' ? registerRestaurantName : undefined,
        password: registerPassword,
        otpChallengeId,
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

  const renderLoggedOut = () => (
    <>
      <Text style={commonStyles.title}>Welcome to ACHAPOT</Text>
      <Text style={commonStyles.subtitle}>
        Sign in or create an account to continue.
      </Text>
      <View style={styles.buttonRow}>
        <AppButton
          title="Login"
          variant={mode === 'login' ? 'primary' : 'secondary'}
          onPress={() => changeMode('login')}
          style={styles.flexButton}
        />
        <AppButton
          title="Register"
          variant={mode === 'register' ? 'primary' : 'secondary'}
          onPress={() => changeMode('register')}
          style={styles.flexButton}
        />
      </View>

      {mode === 'login' ? (
        <View style={styles.section}>
          <Text style={commonStyles.sectionTitle}>Account login</Text>
          <Text style={commonStyles.sectionSubtitle}>
            Choose your account type and use your email or phone number.
          </Text>
          <View style={styles.buttonRow}>
            <AppButton
              title="Customer"
              variant={loginRole === 'customer' ? 'primary' : 'secondary'}
              onPress={() => changeLoginRole('customer')}
              style={styles.flexButton}
            />
            <AppButton
              title="Rider"
              variant={loginRole === 'rider' ? 'primary' : 'secondary'}
              onPress={() => changeLoginRole('rider')}
              style={styles.flexButton}
            />
          </View>
          <AppButton
            title="Restaurant"
            variant={loginRole === 'restaurant' ? 'primary' : 'secondary'}
            onPress={() => changeLoginRole('restaurant')}
            style={styles.roleButton}
          />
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
        <View style={styles.section}>
          <Text style={commonStyles.sectionTitle}>Create an account</Text>
          <Text style={commonStyles.sectionSubtitle}>
            Verify your email and enter your account details.
          </Text>
          <View style={styles.buttonRow}>
            <AppButton
              title="Customer"
              variant={registerRole === 'customer' ? 'primary' : 'secondary'}
              onPress={() => changeRegisterRole('customer')}
              style={styles.flexButton}
            />
            <AppButton
              title="Rider"
              variant={registerRole === 'rider' ? 'primary' : 'secondary'}
              onPress={() => changeRegisterRole('rider')}
              style={styles.flexButton}
            />
          </View>
          <AppButton
            title="Restaurant"
            variant={registerRole === 'restaurant' ? 'primary' : 'secondary'}
            onPress={() => changeRegisterRole('restaurant')}
            style={styles.roleButton}
          />
          {registerRole === 'restaurant' ? (
            <View style={styles.restaurantPicker}>
              <Text style={styles.restaurantLabel}>Restaurant</Text>
              <View style={styles.buttonRow}>
                {restaurantOptions.map(name => (
                  <AppButton
                    key={name}
                    title={name}
                    variant={registerRestaurantName === name ? 'primary' : 'secondary'}
                    onPress={() => setRegisterRestaurantName(name)}
                    style={styles.flexButton}
                  />
                ))}
              </View>
            </View>
          ) : null}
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
            onChangeText={value => {
              setRegisterEmail(value);
              resetSignupOtp();
            }}
            placeholder="you@example.com"
            keyboardType="email-address"
          />
          <Field
            label="Phone number (E.164)"
            value={registerPhone}
            onChangeText={value => {
              setRegisterPhone(value);
              resetSignupOtp();
            }}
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

          <View style={styles.otpSection}>
            <Text style={commonStyles.sectionTitle}>Email verification</Text>
            <Text style={commonStyles.sectionSubtitle}>
              A 6-digit code will be sent to your email address.
            </Text>
            <Field
              label="Verification code"
              value={otp}
              onChangeText={value => {
                setOtp(value);
                setOtpVerified(false);
                setError(null);
                setNotice(null);
              }}
              placeholder="Enter the 6-digit code"
              keyboardType="number-pad"
            />
            <AppButton
              title={otpSent ? 'Resend verification code' : 'Send verification code'}
              variant="secondary"
              onPress={handleOtpRequest}
              loading={busy === 'otpRequest'}
              disabled={isBusy}
              style={styles.actionButton}
            />
            <AppButton
              title="Verify email"
              variant="secondary"
              onPress={handleOtpVerify}
              loading={busy === 'otpVerify'}
              disabled={isBusy}
              style={styles.actionButton}
            />
            {otpVerified ? (
              <Text style={commonStyles.success}>Your email address is verified.</Text>
            ) : null}
          </View>

          <AppButton
            title={`Create ${registerRole} account`}
            onPress={handleRegister}
            loading={busy === 'register'}
            disabled={isBusy}
            style={styles.actionButton}
          />
        </View>
      )}
    </>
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
  buttonRow: {
    flexDirection: 'row',
    marginTop: 16,
  },
  flexButton: {
    flex: 1,
    marginHorizontal: 4,
  },
  roleButton: {
    marginTop: 8,
  },
  restaurantPicker: {
    marginTop: 12,
  },
  restaurantLabel: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  section: {
    marginTop: 24,
  },
  actionButton: {
    marginTop: 10,
  },
  otpSection: {
    borderTopColor: colors.line,
    borderTopWidth: 1,
    marginTop: 18,
    paddingTop: 16,
  },
  detailsCard: {
    backgroundColor: colors.card,
    borderColor: colors.line,
    borderRadius: radii.medium,
    borderWidth: 1,
    marginTop: 16,
    paddingHorizontal: 12,
  },
  detailRow: {
    borderBottomColor: colors.line,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 11,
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
    marginTop: 28,
  },
});

export default AuthScreen;
