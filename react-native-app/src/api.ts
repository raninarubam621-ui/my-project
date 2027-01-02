import AsyncStorage from '@react-native-async-storage/async-storage';
import {API_URL} from './config';
import {storageKeys} from './storage';

let sessionToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export class ApiRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export function shouldClearSessionOnRestoreError(error: unknown) {
  return !(error instanceof ApiRequestError) || error.status === 401;
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

export function getSessionToken() {
  return sessionToken;
}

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
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE',
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  const requestMethod = method ?? (body === undefined ? 'GET' : 'POST');
  if (body !== undefined && requestMethod !== 'GET') {
    headers['Content-Type'] = 'application/json';
  }
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: requestMethod,
      headers,
      body: body === undefined || requestMethod === 'GET'
        ? undefined
        : JSON.stringify(body),
    });
  } catch {
    throw new ApiRequestError(
      'The ACHAPOT hosted service is unavailable. Check your internet connection and try again.',
    );
  }

  if (response.status === 401 && sessionToken) {
    try {
      await clearSessionToken();
    } finally {
      unauthorizedHandler?.();
    }
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new ApiRequestError('The ACHAPOT service returned an invalid response.', response.status);
  }

  if (!response.ok) {
    const message =
      typeof result === 'object' &&
      result !== null &&
      'error' in result &&
      typeof result.error === 'string'
        ? result.error
        : 'The request failed.';
    throw new ApiRequestError(message, response.status);
  }
  return result as T;
}
