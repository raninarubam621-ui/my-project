import type {DeliveryAddress, Dish, Restaurant} from './types';

export const restaurants: Restaurant[] = [
  {name: 'Luzmi Kitchen', type: 'Restaurant'},
  {name: 'Sakura Restaurant', type: 'Restaurant'},
  {name: 'Mellow', type: 'Restaurant'},
  {name: 'Forage', type: 'Restaurant'},
  {name: 'Spoon', type: 'Restaurant'},
  {name: 'JK & South Indian Fast Food', type: 'Indian'},
  {name: 'People s Cafe', type: 'Cafe'},
  {name: 'Luxmi Kitchen', type: 'Restaurant'},
  {name: 'Adventure Cafe', type: 'Cafe'},
  {name: 'Timber Cafe', type: 'Cafe'},
  {name: 'Chapati & Samosa', type: 'Restaurant'},
  {
    name: 'Laziz Pizza',
    type: 'Pizza',
    googlePlaceId: 'ChIJU6KO3UcmSTcRFms4lhN_wHo',
  },
  {name: 'Delicious Food Restaurant', type: 'Restaurant'},
  {name: 'Subway Imphal', type: 'Sandwiches'},
  {name: 'KFC (Kentucky Fried Chicken)', type: 'Fried chicken'},
  {name: 'D-Box Cafe', type: 'Cafe'},
];

export const dishes: Dish[] = [
  {
    id: 1,
    name: 'Chicken Biryani',
    restaurantName: 'Mellow',
    desc: 'Chicken and aromatic spiced rice.',
    price: 249,
    category: 'Biryani',
    image:
      'https://images.unsplash.com/photo-1631515242808-497c3fbd3972?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 2,
    name: 'Butter Chicken',
    restaurantName: 'Mellow',
    desc: 'Chicken in a creamy tomato-based sauce.',
    price: 299,
    category: 'Chicken',
    image:
      'https://images.unsplash.com/photo-1603894584373-5ac82b2ae398?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 3,
    name: 'Chilli Chicken',
    restaurantName: 'Mellow',
    desc: 'Tender chicken tossed in a spicy chilli sauce.',
    price: 229,
    category: 'Chicken',
    image:
      'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 4,
    name: 'Chicken Fried Rice',
    restaurantName: 'Mellow',
    desc: 'Fried rice with chicken.',
    price: 199,
    category: 'Rice',
    image:
      'https://images.unsplash.com/photo-1603133872878-684f208fb84b?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 5,
    name: 'Barbecued Pork Ribs',
    restaurantName: 'Mellow',
    desc: 'Smoky barbecue-glazed pork ribs.',
    price: 399,
    category: 'Pork',
    image:
      'https://images.unsplash.com/photo-1544025162-d76694265947?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 6,
    name: 'Chicken and Corn Soup',
    restaurantName: 'Mellow',
    desc: 'Chicken and corn soup.',
    price: 149,
    category: 'Soup',
    image:
      'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 7,
    name: 'Garlic Cheese Bread',
    restaurantName: 'Laziz Pizza',
    desc: 'Toasted garlic bread topped with melted cheese.',
    price: 149,
    category: 'Sides',
    image:
      'https://images.unsplash.com/photo-1573140247632-f8fd74997d5c?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 8,
    name: 'Peri Peri French Fries',
    restaurantName: 'Laziz Pizza',
    desc: 'French fries seasoned with peri peri.',
    price: 129,
    category: 'Sides',
    image:
      'https://images.unsplash.com/photo-1573080496219-bb080dd4f877?auto=format&fit=crop&w=700&q=82',
  },
  {
    id: 9,
    name: 'Chicken Nuggets',
    restaurantName: 'Laziz Pizza',
    desc: 'Crispy golden chicken nuggets.',
    price: 169,
    category: 'Snacks',
    image:
      'https://images.unsplash.com/photo-1562967914-608f82629710?auto=format&fit=crop&w=700&q=82',
  },
];

export const emptyDeliveryAddress: DeliveryAddress = {
  houseFlat: '',
  floorNumber: '',
  buildingStreet: '',
  areaLocality: '',
  landmark: '',
  instructions: '',
};
