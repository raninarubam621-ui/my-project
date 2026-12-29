import AsyncStorage from '@react-native-async-storage/async-storage';
import {API_URL} from './config';
import {storageKeys} from './storage';

let sessionToken: string | null = null;

export async function restoreSessionToken() {
  sessionToken = await AsyncStorage.getItem(storageKeys.sessionToken);
  return sessionToken;
}

export async function saveSessionToken(token: string) {
  sessionToken = token;
  await AsyncStorage.setItem(storageKeys.sessionToken, token);
}

export async function clearSessionToken() {
  sessionToken = null;
  await AsyncStorage.removeItem(storageKeys.sessionToken);
}

export async function apiRequest<T>(
  path: string,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(
      'The ACHAPOT hosted service is unavailable. Check your internet connection and try again.',
    );
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error('The ACHAPOT service returned an invalid response.');
  }

  if (!response.ok) {
    const message =
      typeof result === 'object' &&
      result !== null &&
      'error' in result &&
      typeof result.error === 'string'
        ? result.error
        : 'The request failed.';
    throw new Error(message);
  }
  return result as T;
}
