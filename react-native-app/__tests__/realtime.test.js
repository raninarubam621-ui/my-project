import {io} from 'socket.io-client';
import {getSessionToken} from '../src/api';
import {connectRealtime, disconnectRealtimeSockets} from '../src/realtime';

jest.mock('socket.io-client', () => ({io: jest.fn()}));
jest.mock('../src/api', () => ({getSessionToken: jest.fn()}));
jest.mock('../src/config', () => ({API_URL: 'https://achapot.example.test'}));

function createSocket() {
  const handlers = new Map();
  const emit = (event, ...args) => {
    for (const handler of handlers.get(event) || []) handler(...args);
  };
  const socket = {
    on: jest.fn((event, handler) => {
      const eventHandlers = handlers.get(event) || [];
      eventHandlers.push(handler);
      handlers.set(event, eventHandlers);
      return socket;
    }),
    disconnect: jest.fn(() => emit('disconnect', 'io client disconnect')),
  };
  return {socket, emit};
}

beforeEach(() => {
  jest.clearAllMocks();
  getSessionToken.mockReturnValue('session-token');
});

afterEach(() => {
  disconnectRealtimeSockets();
});

test('temporary disconnects remain registered for logout cleanup', () => {
  const temporary = createSocket();
  io.mockReturnValueOnce(temporary.socket);
  connectRealtime({});
  temporary.emit('disconnect', 'transport close');

  const explicit = createSocket();
  io.mockReturnValueOnce(explicit.socket);
  connectRealtime({});
  explicit.emit('disconnect', 'io client disconnect');

  disconnectRealtimeSockets();

  expect(temporary.socket.disconnect).toHaveBeenCalledTimes(1);
  expect(explicit.socket.disconnect).not.toHaveBeenCalled();
});
