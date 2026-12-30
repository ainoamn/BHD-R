import '../../app/marketplace.css';
import { Link } from '@/i18n/navigation';

const SERVICES = [
  {
    href: '/projects',
    icon: 'ش',
    ar: {
      title: 'مشاريع التطوير',
      text: 'مشاريع قيد البيع مع وحدات وخطط دفع ومراحل تنفيذ.',
      cta: 'استعرض المشاريع',
    },
    en: {
      title: 'Development projects',
      text: 'Off-plan projects with units, payment plans and milestones.',
      cta: 'Browse projects',
    },
  },
  {
    href: '/auctions',
    icon: 'ز',
    ar: {
      title: 'المزادات العقارية',
      text: 'مزادات نشطة وقادمة مع عدّ تنازلي وتقديم مزايدات.',
      cta: 'استعرض المزادات',
    },
    en: {
      title: 'Property auctions',
      text: 'Live and upcoming auctions with countdown and bidding.',
      cta: 'Browse auctions',
    },
  },
  {
    href: '/offices',
    icon: 'م',
    ar: {
      title: 'المكاتب العقارية',
      text: 'دليل مكاتب البيع والإيجار في أنحاء السلطنة.',
      cta: 'استعرض المكاتب',
    },
    en: {
      title: 'Real estate offices',
      text: 'Directory of sales and rental offices across Oman.',
      cta: 'Browse offices',
    },
  },
  {
    href: '/appraisers',
    icon: 'ث',
    ar: {
      title: 'المثمّنون العقاريون',
      text: 'مثمّنون موثّقون للتمويل والبيع والمنازعات.',
      cta: 'استعرض المثمّنين',
    },
    en: {
      title: 'Property appraisers',
      text: 'Verified valuers for finance, sale and disputes.',
      cta: 'Browse appraisers',
    },
  },
  {
    href: '/insurance',
    icon: 'ت',
    ar: {
      title: 'التأمين العقاري',
      text: 'شركاء تأمين للمباني والمحتويات ومحافظ الإيجار.',
      cta: 'تعرّف على التأمين',
    },
    en: {
      title: 'Property insurance',
      text: 'Insurance partners for buildings, contents and rental portfolios.',
      cta: 'Explore insurance',
    },
  },
  {
    href: '/valuation',
    icon: 'ق',
    ar: {
      title: 'طلب تثمين',
      text: 'أرسل طلب تثمين ونربطك بمثّمن مناسب في منطقتك.',
      cta: 'اطلب تثمين',
    },
    en: {
      title: 'Request valuation',
      text: 'Submit a valuation request and we match an appraiser near you.',
      cta: 'Request valuation',
    },
  },
] as const;

const SERVICE_PAGE = {
  '/projects': 'projects',
  '/auctions': 'auctions',
  '/offices': 'offices',
  '/appraisers': 'appraisers',
  '/insurance': 'insurance',
  '/valuation': 'valuation',
} as const;

export async function HomeServicesSection({ locale }: { locale: string }) {
  const ar = locale !== 'en';
  const { readSitePagesPublic, viewerCanPreviewDisabledPages } = await import('@/lib/site-control-neon');
  const { readClaims } = await import('@/lib/portal-ops-data');
  const [pagesView, preview] = await Promise.all([
    readSitePagesPublic().catch(() => null),
    readClaims()
      .then((claims) => viewerCanPreviewDisabledPages(claims))
      .catch(() => false),
  ]);
  const visible = SERVICES.filter((service) => {
    const page = SERVICE_PAGE[service.href];
    if (preview || !pagesView) return true;
    if (page !== 'projects' && page !== 'auctions' && pagesView.pages.services === false) return false;
    return pagesView.pages[page] !== false;
  });
  if (!visible.length) return null;
  return (
    <section
      id="marketplace-services"
      className="home-section home-services"
      aria-labelledby="home-services-title"
    >
      <div className="container">
        <header className="home-head">
          <div>
            <span className="home-head__kicker">
              <i aria-hidden="true" />
              {ar ? 'خدمات السوق' : 'Market services'}
            </span>
            <h2 id="home-services-title">
              {ar ? 'مشاريع · مزادات · مكاتب' : 'Projects · Auctions · Offices'}
            </h2>
            <p>
              {ar
                ? 'المالك ينشر المزادات والمشاريع، والمقدّم يعرض خدمته، والعميل يزايد أو يطّلع أو يطلب.'
                : 'Owners publish auctions and projects, providers list services, and clients bid, review or request.'}
            </p>
          </div>
          {visible.some((service) => service.href === '/offices') ? (
            <Link className="home-head__link" href="/offices">
              {ar ? 'كل الخدمات' : 'All services'}
            </Link>
          ) : null}
        </header>
        <div className="home-services__grid">
          {visible.map((service) => {
            const copy = ar ? service.ar : service.en;
            return (
              <Link key={service.href} className="home-service" href={service.href}>
                <span className="home-service__icon" aria-hidden="true">
                  {service.icon}
                </span>
                <strong>{copy.title}</strong>
                <p>{copy.text}</p>
                <span>{copy.cta} →</span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
