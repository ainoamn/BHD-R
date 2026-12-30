import { PAYMENT_METHOD_IDS, type PaymentMethodId } from '@/lib/payment-gateways-catalog';

export type PaymentProviderState = {
  id: string;
  active: boolean;
  endpoint: string;
  hasCredentials: boolean;
  ready: boolean;
  credentialsMasked: Record<string, string>;
  credentialsStored: boolean;
};

export type PaymentGatewaysView = {
  providers: PaymentProviderState[];
  methods: Record<PaymentMethodId, boolean>;
  updatedAt: string | null;
};

export const SITE_PAGE_IDS = [
  'home',
  'properties',
  'propertiesRent',
  'propertiesSale',
  'propertiesAll',
  'propertiesApartment',
  'propertiesVilla',
  'propertiesBuilding',
  'propertiesHotel',
  'propertiesFarm',
  'propertiesOffice',
  'propertiesShop',
  'propertiesLand',
  'projects',
  'projectsAll',
  'projectsOpportunities',
  'projectsFinancing',
  'projectsPartners',
  'auctions',
  'auctionsActive',
  'auctionsUpcoming',
  'auctionsMine',
  'auctionsNew',
  'stays',
  'badges',
  'services',
  'offices',
  'appraisers',
  'insurance',
  'valuation',
  'trust',
  'terms',
  'privacy',
  'accessibility',
  'login',
  'portal',
] as const;
export type SitePageId = (typeof SITE_PAGE_IDS)[number];

export const SITE_PAGE_META: Record<SitePageId, { path: string; ar: string; en: string }> = {
  home: { path: '/', ar: 'الصفحة الرئيسية', en: 'Home' },
  properties: { path: '/properties', ar: 'العقارات', en: 'Properties' },
  propertiesRent: { path: '/properties?purpose=rent', ar: 'عقار للإيجار', en: 'For rent' },
  propertiesSale: { path: '/properties?purpose=sale', ar: 'عقار للبيع', en: 'For sale' },
  propertiesAll: { path: '/properties', ar: 'جميع العقارات', en: 'All properties' },
  propertiesApartment: { path: '/properties?category=apartment', ar: 'شقق', en: 'Apartments' },
  propertiesVilla: { path: '/properties?category=villa', ar: 'فيلات', en: 'Villas' },
  propertiesBuilding: { path: '/properties?category=building', ar: 'مبانٍ', en: 'Buildings' },
  propertiesHotel: { path: '/properties?category=hotel', ar: 'فنادق', en: 'Hotels' },
  propertiesFarm: { path: '/properties?category=farm', ar: 'مزارع', en: 'Farms' },
  propertiesOffice: { path: '/properties?category=office', ar: 'مكاتب', en: 'Offices' },
  propertiesShop: { path: '/properties?category=shop', ar: 'محلات', en: 'Shops' },
  propertiesLand: { path: '/properties?category=land', ar: 'أراضٍ', en: 'Land' },
  projects: { path: '/projects', ar: 'التطوير العقاري', en: 'Real estate development' },
  projectsAll: { path: '/projects', ar: 'المشاريع', en: 'Projects' },
  projectsOpportunities: { path: '/projects/opportunities', ar: 'الفرص الاستثمارية', en: 'Investment opportunities' },
  projectsFinancing: { path: '/projects/financing', ar: 'التمويل', en: 'Financing' },
  projectsPartners: { path: '/projects/partners', ar: 'الشركاء', en: 'Partners' },
  auctions: { path: '/auctions', ar: 'المزادات', en: 'Auctions' },
  auctionsActive: { path: '/auctions?status=active', ar: 'المزادات الحالية', en: 'Current auctions' },
  auctionsUpcoming: { path: '/auctions?status=upcoming', ar: 'مزادات قادمة', en: 'Upcoming auctions' },
  auctionsMine: { path: '/auctions/my', ar: 'مزاداتي', en: 'My auctions' },
  auctionsNew: { path: '/auctions/new', ar: 'إنشاء مزاد', en: 'Create auction' },
  stays: { path: '/stays', ar: 'الإقامات اليومية', en: 'Daily stays' },
  badges: { path: '/badges', ar: 'الشارات', en: 'Badges' },
  services: { path: '/services', ar: 'الخدمات', en: 'Services' },
  offices: { path: '/offices', ar: 'المكاتب العقارية', en: 'Real estate offices' },
  appraisers: { path: '/appraisers', ar: 'المثمّنون', en: 'Appraisers' },
  insurance: { path: '/insurance', ar: 'التأمين العقاري', en: 'Property insurance' },
  valuation: { path: '/valuation', ar: 'طلب تثمين', en: 'Valuation request' },
  trust: { path: '/trust', ar: 'الثقة والأمان', en: 'Trust & safety' },
  terms: { path: '/terms', ar: 'الشروط', en: 'Terms' },
  privacy: { path: '/privacy', ar: 'الخصوصية', en: 'Privacy' },
  accessibility: { path: '/accessibility', ar: 'إمكانية الوصول', en: 'Accessibility' },
  login: { path: '/login', ar: 'تسجيل الدخول', en: 'Login' },
  portal: { path: '/portal', ar: 'بوابة الحساب', en: 'Account portal' },
};

/** Main public pages and the submenu entries that can be turned off under each one. */
export const SITE_PAGE_GROUPS: Array<{ id: SitePageId; children: SitePageId[] }> = [
  { id: 'home', children: [] },
  {
    id: 'properties',
    children: [
      'propertiesRent',
      'propertiesSale',
      'stays',
      'propertiesAll',
      'propertiesApartment',
      'propertiesVilla',
      'propertiesBuilding',
      'propertiesHotel',
      'propertiesFarm',
      'propertiesOffice',
      'propertiesShop',
      'propertiesLand',
    ],
  },
  {
    id: 'auctions',
    children: ['auctionsActive', 'auctionsUpcoming', 'auctionsMine', 'auctionsNew'],
  },
  {
    id: 'projects',
    children: ['projectsAll', 'projectsOpportunities', 'projectsFinancing', 'projectsPartners'],
  },
  { id: 'services', children: ['offices', 'appraisers', 'insurance', 'valuation'] },
  { id: 'trust', children: [] },
  { id: 'badges', children: [] },
];

export const SITE_PAGE_EXTRAS: SitePageId[] = ['terms', 'privacy', 'accessibility', 'login', 'portal'];

export const PROPERTY_CATEGORY_PAGES = {
  apartment: 'propertiesApartment',
  villa: 'propertiesVilla',
  building: 'propertiesBuilding',
  hotel: 'propertiesHotel',
  farm: 'propertiesFarm',
  office: 'propertiesOffice',
  shop: 'propertiesShop',
  land: 'propertiesLand',
} as const;

export const SECTION_TAB_PAGES: Record<string, SitePageId> = {
  '/auctions?status=active': 'auctionsActive',
  '/auctions?status=upcoming': 'auctionsUpcoming',
  '/auctions/my': 'auctionsMine',
  '/auctions/new': 'auctionsNew',
  '/projects': 'projectsAll',
  '/projects/opportunities': 'projectsOpportunities',
  '/projects/financing': 'projectsFinancing',
  '/projects/partners': 'projectsPartners',
};

export type SitePagesView = {
  pages: Record<SitePageId, boolean>;
  updatedAt: string | null;
};

export type MaintenanceView = {
  enabled: boolean;
  mode: 'banner' | 'hard';
  messageAr: string;
  messageEn: string;
  updatedAt: string | null;
};

export { PAYMENT_METHOD_IDS };
export type { PaymentMethodId };
