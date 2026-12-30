export type Role = 'customer' | 'rider' | 'restaurant';

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  restaurant_name?: string | null;
  upi_id?: string | null;
}

export interface Dish {
  id: number;
  name: string;
  restaurantName: string;
  desc: string;
  price: number;
  category: string;
  image: string;
}

export interface Restaurant {
  name: string;
  type: string;
  googlePlaceId?: string;
}

export type Cart = Record<number, number>;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface DeliveryAddress {
  houseFlat: string;
  floorNumber: string;
  buildingStreet: string;
  areaLocality: string;
  landmark: string;
  instructions: string;
}

export interface DeliveryDetails extends DeliveryAddress {
  latitude: number | null;
  longitude: number | null;
}

export type OrderStatus =
  | 'PLACED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'OUT_FOR_DELIVERY'
  | 'ARRIVED'
  | 'DELIVERED';

export interface OrderItem {
  id: number;
  name: string;
  restaurantName: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface RiderLocation extends Coordinates {
  accuracy: number;
  timestamp: number;
}

export interface Order {
  id: string;
  account_id?: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  delivery_address?: string;
  delivery_details?: DeliveryDetails;
  items: OrderItem[];
  subtotal_paise: number;
  delivery_fee_paise: number;
  total_paise: number;
  status: OrderStatus;
  rider_id: string | null;
  restaurant_name: string;
  restaurant_names: string[];
  payment_status: string;
  rider_location?: RiderLocation;
  created_at: string;
  updated_at: string;
  picked_up_at?: string;
  arrived_at?: string;
  delivered_at?: string;
  delivery_distance_m?: number | null;
  rider_payout_paise?: number | null;
  estimated_rider_payout_paise?: number | null;
}

export interface OrderResult {
  orderId: string;
  paymentId: string;
  reference: string;
  merchantVpa: string;
  amountPaise: number;
  upiUri: string;
  paymentStatus: string;
  status: OrderStatus;
}

export interface AuthResponse {
  user: User;
  sessionToken?: string;
}
