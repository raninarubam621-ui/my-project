import React, {useEffect, useState} from 'react';
import {Image, ScrollView, StyleSheet, Text, View} from 'react-native';
import {launchImageLibrary} from 'react-native-image-picker';
import {apiRequest} from '../api';
import {AppButton, AppModal, Field, commonStyles} from '../components';
import {colors, radii} from '../theme';
import type {AuthResponse, CustomerProfile, Role, User} from '../types';
import {isE164Phone} from '../utils';

export interface AuthScreenProps {
  visible: boolean;
  user: User | null;
  onClose: () => void;
  onSession: (user: User, sessionToken?: string) => void;
  onUserChange: (user: User) => void;
  onLogout: () => void | Promise<void>;
}

type AuthMode = 'login' | 'register';
type PaymentDetails = NonNullable<CustomerProfile['paymentDetails']>;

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

type RiderVerificationFields = {
  aadhaar: string;
  pan: string;
  vehicleNumber: string;
  bankAccountNumber: string;
  ifscCode: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const aadhaarPattern = /^\d{12}$/;
const panPattern = /^[A-Z]{5}\d{4}[A-Z]$/i;
const bankAccountPattern = /^\d{9,18}$/;
const ifscPattern = /^[A-Z]{4}0[A-Z0-9]{6}$/i;
const maxProfileImageBytes = 5 * 1024 * 1024;

function isValidEmail(value: string) {
  return emailPattern.test(value.trim());
}

function createEmptyRiderVerification(): RiderVerificationFields {
  return {
    aadhaar: '',
    pan: '',
    vehicleNumber: '',
    bankAccountNumber: '',
    ifscCode: '',
  };
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'The request could not be completed. Please try again.';
}

function createDemoCustomer(): User {
  return {
    id: 'demo-customer',
    name: 'Demo Customer',
    email: 'demo.customer@achapot.test',
    phone: '+919999000001',
    role: 'customer',
    isDemo: true,
    profile: {},
  };
}

function createDemoRider(): User {
  return {
    id: 'demo-rider',
    name: 'Demo Rider',
    email: 'demo.rider@achapot.test',
    phone: '+919999000002',
    role: 'rider',
    isDemo: true,
  };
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
  onUserChange,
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
  const [otp, setOtp] = useState('');
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [draftUser, setDraftUser] = useState<User | null>(user);
  const [riderVerification, setRiderVerification] =
    useState<RiderVerificationFields>(createEmptyRiderVerification);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraftUser(user);
    setRiderVerification(createEmptyRiderVerification());
  }, [user]);

  useEffect(() => {
    if (visible) {
      setBusy(null);
      setError(null);
      setNotice(null);
    } else {
      setRiderVerification(createEmptyRiderVerification());
    }
  }, [visible]);

  const isBusy = busy !== null;

  const perform = async (key: string, action: () => Promise<void>) => {
    if (busy !== null) {
      return;
    }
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

  const changeRegisterEmail = (value: string) => {
    setRegisterEmail(value);
    resetSignupOtp();
    setError(null);
    setNotice(null);
  };

  const changeRegisterPhone = (value: string) => {
    setRegisterPhone(value);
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
      onSession(response.user, response.sessionToken);
    });
  };

  const handleOtpRequest = () => {
    const email = registerEmail.trim().toLowerCase();
    const phone = registerPhone.trim();
    if (!isValidEmail(email)) {
      setError('Enter a valid email address before requesting an OTP.');
      return;
    }
    if (!isE164Phone(phone)) {
      setError('Enter a phone number in E.164 format before requesting an OTP.');
      return;
    }
    setOtpChallengeId('');
    setOtpSent(false);
    setOtpVerified(false);
    perform('otpRequest', async () => {
      const response = await apiRequest<OtpRequestResponse>('/api/otp/request', {
        role: 'customer',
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
      setNotice(`An email OTP was sent to ${email}.`);
    });
  };

  const verifyOtpChallenge = async (challengeId: string, code: string) => {
    if (!challengeId) {
      throw new Error('Request an email OTP first.');
    }
    const normalizedCode = code.trim();
    if (!/^\d{6}$/.test(normalizedCode)) {
      throw new Error('Enter the 6-digit email OTP.');
    }
    const response = await apiRequest<OtpVerifyResponse>('/api/otp/verify', {
      challengeId,
      code: normalizedCode,
    });
    if (!response.verified) {
      throw new Error(response.message ?? 'The email OTP is not valid.');
    }
    setOtpVerified(true);
  };

  const handleOtpVerify = () => {
    perform('otpVerify', async () => {
      await verifyOtpChallenge(otpChallengeId, otp);
      setNotice('Email OTP verified.');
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
    if (registerRole === 'customer' && !otpChallengeId) {
      setError('Send and verify an email verification code before registering.');
      return;
    }
    const body: Record<string, unknown> = {
      name,
      email,
      phone,
      role: registerRole,
      password: registerPassword,
    };
    if (registerRole === 'customer') {
      body.otpChallengeId = otpChallengeId;
    }
    perform('register', async () => {
      if (registerRole === 'customer' && !otpVerified) {
        await verifyOtpChallenge(otpChallengeId, otp);
      }
      const response = await apiRequest<AuthResponse>('/api/register', body);
      onSession(response.user, response.sessionToken);
    });
  };

  const startDemoCustomer = () => {
    setError(null);
    setNotice(null);
    onSession(createDemoCustomer());
  };

  const startDemoRider = () => {
    setError(null);
    setNotice(null);
    onSession(createDemoRider());
  };

  const updateProfile = (changes: Partial<CustomerProfile>) => {
    setDraftUser(current =>
      current
        ? {
            ...current,
            profile: {...(current.profile ?? {}), ...changes},
          }
        : current,
    );
    setError(null);
    setNotice(null);
  };

  const updatePaymentDetails = (changes: Partial<PaymentDetails>) => {
    setDraftUser(current =>
      current
        ? {
            ...current,
            profile: {
              ...(current.profile ?? {}),
              paymentDetails: {
                ...(current.profile?.paymentDetails ?? {}),
                ...changes,
              },
            },
          }
        : current,
    );
    setError(null);
    setNotice(null);
  };

  const saveDemoCustomer = () => {
    if (!draftUser || draftUser.role !== 'customer') {
      return;
    }
    const firstName = draftUser.profile?.firstName?.trim() ?? '';
    const lastName = draftUser.profile?.lastName?.trim() ?? '';
    const fullName = `${firstName} ${lastName}`.trim();
    const updatedUser: User = {
      ...draftUser,
      name: fullName || draftUser.name,
      profile: {
        ...(draftUser.profile ?? {}),
        firstName,
        lastName,
        saved: true,
      },
    };
    setDraftUser(updatedUser);
    onUserChange(updatedUser);
    setError(null);
    setNotice('Demo customer profile saved.');
  };

  const handleProfilePhoto = () => {
    if (!draftUser || !draftUser.isDemo || draftUser.role !== 'customer') {
      return;
    }
    perform('photo', async () => {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        selectionLimit: 1,
      });
      if (result.didCancel) {
        return;
      }
      if (result.errorCode || result.errorMessage) {
        throw new Error(result.errorMessage ?? 'The image picker could not open.');
      }
      const asset = result.assets?.[0];
      if (!asset?.uri) {
        throw new Error('Choose a profile photo.');
      }
      const hasImageType = asset.type
        ? asset.type.startsWith('image/')
        : /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(
            asset.uri.split('?')[0],
          );
      if (!hasImageType) {
        throw new Error('Choose an image file.');
      }
      if (
        asset.fileSize !== undefined &&
        asset.fileSize > maxProfileImageBytes
      ) {
        throw new Error('Choose an image smaller than 5 MB.');
      }
      const updatedUser: User = {
        ...draftUser,
        profilePictureUri: asset.uri,
      };
      setDraftUser(updatedUser);
      onUserChange(updatedUser);
      setNotice('Profile photo selected for this session.');
    });
  };

  const updateRiderVerification = (
    field: keyof RiderVerificationFields,
    value: string,
  ) => {
    setRiderVerification(current => ({...current, [field]: value}));
    setError(null);
    setNotice(null);
  };

  const verifyRiderFormats = () => {
    if (!user?.isDemo || user.role !== 'rider') {
      return;
    }
    const checks = [
      {
        label: 'Aadhaar',
        valid: aadhaarPattern.test(riderVerification.aadhaar.trim()),
      },
      {label: 'PAN', valid: panPattern.test(riderVerification.pan.trim())},
      {
        label: 'vehicle number',
        valid: riderVerification.vehicleNumber.trim().length > 0,
      },
      {
        label: 'bank account number',
        valid: bankAccountPattern.test(
          riderVerification.bankAccountNumber.trim(),
        ),
      },
      {
        label: 'IFSC code',
        valid: ifscPattern.test(riderVerification.ifscCode.trim()),
      },
    ];
    const invalidLabels = checks
      .filter(check => !check.valid)
      .map(check => check.label);
    if (invalidLabels.length > 0) {
      setError(`Check these fields: ${invalidLabels.join(', ')}.`);
      setNotice(null);
      return;
    }
    setError(null);
    setNotice(
      'All fields pass basic format checks. Official identity and bank verification is not connected in this demo.',
    );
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
        Sign in to your account or create a customer or rider account.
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
          <Text style={commonStyles.sectionTitle}>Native login</Text>
          <Text style={commonStyles.sectionSubtitle}>
            Choose an account type and use your phone number or email.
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
          <Field
            label="Phone number or email"
            value={loginIdentifier}
            onChangeText={setLoginIdentifier}
            placeholder="+919876543210 or you@example.com"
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
            Choose the account type and enter your details.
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
          <Field
            label="Name"
            value={registerName}
            onChangeText={setRegisterName}
            placeholder="Your full name"
            autoCapitalize="words"
          />
          <Field
            label="Email"
            value={registerEmail}
            onChangeText={changeRegisterEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
          />
          <Field
            label="Phone (E.164)"
            value={registerPhone}
            onChangeText={changeRegisterPhone}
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

          {registerRole === 'customer' ? (
            <View style={styles.otpSection}>
              <Text style={commonStyles.sectionTitle}>Customer email OTP</Text>
              <Text style={commonStyles.sectionSubtitle}>
                Request and verify an OTP for the registration email and phone.
              </Text>
              <Field
                label="Email OTP"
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
                title={otpSent ? 'Resend email OTP' : 'Request email OTP'}
                variant="secondary"
                onPress={handleOtpRequest}
                loading={busy === 'otpRequest'}
                disabled={isBusy}
                style={styles.actionButton}
              />
              <AppButton
                title="Verify email OTP"
                variant="secondary"
                onPress={handleOtpVerify}
                loading={busy === 'otpVerify'}
                disabled={isBusy}
                style={styles.actionButton}
              />
              {otpVerified ? (
                <Text style={commonStyles.success}>
                  This email address has been verified for registration.
                </Text>
              ) : null}
            </View>
          ) : null}

          <AppButton
            title={`Register as ${registerRole}`}
            onPress={handleRegister}
            loading={busy === 'register'}
            disabled={isBusy}
            style={styles.actionButton}
          />
        </View>
      )}

      <View style={styles.section}>
        <Text style={commonStyles.sectionTitle}>Demo access</Text>
        <Text style={commonStyles.sectionSubtitle}>
          Open a ready-to-edit demo account without a password.
        </Text>
        <AppButton
          title="Demo customer access"
          variant="secondary"
          onPress={startDemoCustomer}
          disabled={isBusy}
          style={styles.actionButton}
        />
        <AppButton
          title="Demo rider access"
          variant="secondary"
          onPress={startDemoRider}
          disabled={isBusy}
          style={styles.actionButton}
        />
      </View>
    </>
  );

  const renderAccount = () => {
    if (!user) {
      return null;
    }
    return (
      <>
        <Text style={commonStyles.title}>Account details</Text>
        <Text style={commonStyles.subtitle}>
          {user.isDemo
            ? 'This is a demo account. Its editable details stay on the supplied user object.'
            : 'Your native account information is shown below.'}
        </Text>
        <View style={styles.detailsCard}>
          <DetailRow label="Name" value={user.name} />
          <DetailRow label="Email" value={user.email} />
          <DetailRow label="Phone" value={user.phone} />
          <DetailRow
            label="Role"
            value={user.role === 'customer' ? 'Customer' : 'Rider'}
          />
          <DetailRow label="Account type" value={user.isDemo ? 'Demo' : 'Native'} />
        </View>

        {user.isDemo && user.role === 'customer' && draftUser ? (
          <View style={styles.section}>
            <Text style={commonStyles.sectionTitle}>Demo customer profile</Text>
            <Text style={commonStyles.sectionSubtitle}>
              Edit the profile and choose a local photo, then save the profile.
            </Text>
            <Field
              label="First name"
              value={draftUser.profile?.firstName ?? ''}
              onChangeText={value => updateProfile({firstName: value})}
              placeholder="First name"
              autoCapitalize="words"
            />
            <Field
              label="Last name"
              value={draftUser.profile?.lastName ?? ''}
              onChangeText={value => updateProfile({lastName: value})}
              placeholder="Last name"
              autoCapitalize="words"
            />
            <Field
              label="Date of birth (YYYY-MM-DD)"
              value={draftUser.profile?.dateOfBirth ?? ''}
              onChangeText={value => updateProfile({dateOfBirth: value})}
              placeholder="1990-01-01"
            />
            <Field
              label="Bank account number"
              value={draftUser.profile?.paymentDetails?.bankAccountNumber ?? ''}
              onChangeText={value => updatePaymentDetails({bankAccountNumber: value})}
              placeholder="Bank account number"
              keyboardType="number-pad"
            />
            <Field
              label="IFSC code"
              value={draftUser.profile?.paymentDetails?.ifscCode ?? ''}
              onChangeText={value => updatePaymentDetails({ifscCode: value})}
              placeholder="IFSC code"
              autoCapitalize="characters"
            />
            <Field
              label="UPI ID"
              value={draftUser.profile?.paymentDetails?.upiId ?? ''}
              onChangeText={value => updatePaymentDetails({upiId: value})}
              placeholder="name@bank"
            />
            {draftUser.profilePictureUri ? (
              <Image
                source={{uri: draftUser.profilePictureUri}}
                style={styles.profilePreview}
                accessibilityLabel="Selected profile photo"
              />
            ) : null}
            <AppButton
              title={
                draftUser.profilePictureUri
                  ? 'Change profile photo'
                  : 'Choose profile photo'
              }
              variant="secondary"
              onPress={handleProfilePhoto}
              loading={busy === 'photo'}
              disabled={isBusy}
              style={styles.actionButton}
            />
            <Text style={commonStyles.muted}>
              Choose an image file up to 5 MB. The local photo URI is kept on the
              demo user.
            </Text>
            <AppButton
              title="Save demo profile"
              onPress={saveDemoCustomer}
              disabled={isBusy}
              style={styles.actionButton}
            />
          </View>
        ) : null}

        {user.isDemo && user.role === 'rider' ? (
          <View style={styles.section}>
            <Text style={commonStyles.sectionTitle}>Demo rider verification</Text>
            <Text style={commonStyles.sectionSubtitle}>
              Demo only: details are not saved. Verification checks formats only;
              no identity or bank records are checked.
            </Text>
            <Field
              label="Aadhaar number"
              value={riderVerification.aadhaar}
              onChangeText={value => updateRiderVerification('aadhaar', value)}
              placeholder="Enter 12-digit Aadhaar number"
              keyboardType="number-pad"
            />
            <Field
              label="PAN card number"
              value={riderVerification.pan}
              onChangeText={value => updateRiderVerification('pan', value)}
              placeholder="Enter PAN card number"
              autoCapitalize="characters"
            />
            <Field
              label="Two-wheeler vehicle number"
              value={riderVerification.vehicleNumber}
              onChangeText={value =>
                updateRiderVerification('vehicleNumber', value)
              }
              placeholder="Enter vehicle registration number"
              autoCapitalize="characters"
            />
            <Field
              label="Bank account number"
              value={riderVerification.bankAccountNumber}
              onChangeText={value =>
                updateRiderVerification('bankAccountNumber', value)
              }
              placeholder="Enter 9 to 18 digit account number"
              keyboardType="number-pad"
            />
            <Field
              label="IFSC code"
              value={riderVerification.ifscCode}
              onChangeText={value => updateRiderVerification('ifscCode', value)}
              placeholder="Enter IFSC code"
              autoCapitalize="characters"
            />
            <AppButton
              title="Verify rider formats"
              onPress={verifyRiderFormats}
              disabled={isBusy}
              style={styles.actionButton}
            />
          </View>
        ) : null}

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

  return (
    <AppModal
      visible={visible}
      title={user ? 'Your account' : 'Account access'}
      onClose={onClose}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={commonStyles.content}
        keyboardShouldPersistTaps="handled">
        {error ? <Text style={commonStyles.error}>{error}</Text> : null}
        {notice ? <Text style={commonStyles.success}>{notice}</Text> : null}
        {user ? renderAccount() : renderLoggedOut()}
      </ScrollView>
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
    fontSize: 12,
    marginRight: 12,
  },
  detailValue: {
    color: colors.ink,
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
  profilePreview: {
    alignSelf: 'center',
    backgroundColor: colors.orangeSoft,
    borderRadius: radii.large,
    height: 96,
    marginTop: 16,
    width: 96,
  },
  logoutButton: {
    marginTop: 28,
  },
});

export default AuthScreen;
