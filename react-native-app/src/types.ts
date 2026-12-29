export type Role = 'customer' | 'rider';

export interface CustomerProfile {
  firstName?: string;
  lastName?: string;
  dateOfBirth?: string;
  paymentDetails?: {
    bankAccountNumber?: string;
    ifscCode?: string;
    upiId?: string;
  };
  saved?: boolean;
}

export interface User {
  id?: string;
  name: string;
  email: string;
  phone: string;
  role: Role;
  isDemo?: boolean;
  profile?: CustomerProfile;
  profilePictureUri?: string;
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

export type RiderOrderStatus = 'Assigned' | 'Accepted' | 'Picked up' | 'Delivered';

export interface RiderOrder {
  id: string;
  restaurant: string;
  location: string;
  latitude: number;
  longitude: number;
  status: RiderOrderStatus;
  fee: number;
  tip?: number;
  deliveredAt?: string;
}

export interface OrderResult {
  orderId: string;
  paymentId: string;
  reference: string;
  merchantVpa: string;
  amountPaise: number;
  upiUri: string;
  paymentStatus: string;
}

export interface AuthResponse {
  user: User;
  sessionToken?: string;
}
