export interface IndiaRestrosRestaurantListResponse {
  results: IndiaRestrosRestaurantHit[];
  count: number;
  offset: number;
  next_offset?: number;
  kinds_breakdown?: Record<string, number>;
  total?: number;
  note?: string;
}

export interface IndiaRestrosRestaurantHit {
  id: string;
  name: string;
  kind: string;
  cuisines: string[];
  diet?: string | null;
  locality?: string;
  city: string;
  state: string;
  photo_count: number;
  price_band: number;
  confidence: number;
  brand_slug?: string | null;
  brand?: string | null;
  lat: number;
  lon: number;
  phone?: string;
  service?: {
    dine_in?: boolean | null;
    takeaway?: boolean | null;
    delivery?: boolean | null;
    delivery_only?: boolean | null;
    kiosk?: boolean | null;
    src?: Record<string, string>;
  };
  cost_for_two?: number;
  url: string;
  kind_label: string;
  address: string;
  open_now?: boolean;
  hours?: string;
  rating_external?: {
    src: string;
    value: number;
    count: number;
  };
  ratings_external?: Array<{
    src: string;
    value: number;
    count: number;
  }>;
  menu_items?: unknown;
  photo?: string;
  photos?: Array<{
    thumb: string;
    alt: string;
  }>;
}

export interface IndiaRestrosRestaurantDetail {
  id: string;
  path: string;
  slug: string;
  name: string;
  names: string[];
  kind: string;
  cuisines: string[];
  diet?: string | null;
  brand?: string | null;
  geo: {
    type: 'Point';
    coordinates: [number, number];
  };
  address: {
    street: string;
    locality: string;
    city: string;
    district: string;
    state: string;
    pincode: string;
  };
  city_slug: string;
  state_slug: string;
  locality_slug: string;
  district_slug: string;
  phones: Array<{
    v: string;
    src: string;
  }>;
  website?: {
    v: string;
    src: string;
  };
  emails: string[];
  socials: string[];
  hours?: {
    raw: string;
    src: string;
  } | null;
  amenities: string[];
  sources: Array<{
    src: string;
    id: string;
    url: string;
  }>;
  cost_for_two?: {
    v: number | null;
    src: string;
  } | null;
  price_band: number;
  service: {
    dine_in: boolean;
    takeaway: boolean | null;
    delivery: boolean | null;
    delivery_only: boolean | null;
    kiosk: boolean | null;
    src: Record<string, string>;
  };
  scores: {
    confidence: number;
    completeness: number;
  };
  rank: number;
  status: string;
  updated: string;
  ratings?: {
    external: Array<{
      src: string;
      value: number;
      count: number;
      url: string;
    }>;
  } | null;
  photos?: Array<{
    url: string;
    thumb: string;
    src: string;
    src_url: string;
    alt: string;
    w: number;
    h: number;
    kind: string;
  }>;
  url: string;
  kind_label: string;
  cuisine_labels: string[];
  open_now: boolean;
  hours_parsed: number[][][];
  lat: number;
  lon: number;
  contact_direct: string;
}

export interface IndiaRestrosPlacesResponse {
  results: Array<{
    id: string;
    type: string;
    name: string;
    slug: string;
    state: string;
    state_slug: string;
    city_slug?: string;
    count: number;
    count_with_subareas?: number;
  }>;
}