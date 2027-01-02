import {ApiRequestError, shouldClearSessionOnRestoreError} from '../src/api';

test('a network failure preserves the saved session during startup', () => {
  expect(shouldClearSessionOnRestoreError(new ApiRequestError('offline'))).toBe(false);
});

test('a definitive unauthorized response clears the saved session', () => {
  expect(shouldClearSessionOnRestoreError(new ApiRequestError('unauthorized', 401))).toBe(true);
});

test('an unexpected startup error fails safe', () => {
  expect(shouldClearSessionOnRestoreError(new Error('storage failure'))).toBe(true);
});
