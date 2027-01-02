import {io, type Socket} from 'socket.io-client';
import {getSessionToken} from './api';
import {API_URL} from './config';
import type {Order, RiderLocation} from './types';

const sockets = new Set<Socket>();

export function disconnectRealtimeSockets() {
  for (const socket of sockets) socket.disconnect();
  sockets.clear();
}

export interface RealtimeHandlers {
  onOrderUpdated?: (order: Order) => void;
  onOrderAvailable?: (order: Order) => void;
  onNewOrder?: (order: Order) => void;
  onOrderUnavailable?: (value: {orderId: string}) => void;
  onRiderLocation?: (value: {orderId: string} & RiderLocation) => void;
  onStatusChange?: (connected: boolean) => void;
}

export function connectRealtime(handlers: RealtimeHandlers): Socket | null {
  const token = getSessionToken();
  if (!token) return null;
  const socket = io(API_URL, {
    auth: {token},
    reconnection: true,
    transports: ['websocket', 'polling'],
  });
  sockets.add(socket);
  socket.on('disconnect', reason => {
    if (reason === 'io client disconnect' || reason === 'io server disconnect') {
      sockets.delete(socket);
    }
  });
  if (handlers.onOrderUpdated) {
    socket.on('order_updated', handlers.onOrderUpdated);
  }
  if (handlers.onOrderAvailable) {
    socket.on('order_available', handlers.onOrderAvailable);
  }
  if (handlers.onNewOrder) {
    socket.on('new_order', handlers.onNewOrder);
  }
  if (handlers.onOrderUnavailable) {
    socket.on('order_unavailable', handlers.onOrderUnavailable);
  }
  if (handlers.onRiderLocation) {
    socket.on('rider_location_update', handlers.onRiderLocation);
  }
  socket.on('connect', () => handlers.onStatusChange?.(true));
  socket.on('disconnect', () => handlers.onStatusChange?.(false));
  socket.on('connect_error', () => handlers.onStatusChange?.(false));
  return socket;
}
