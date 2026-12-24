export function MarketplaceRoleFlow({
  locale,
  kind,
}: {
  locale: string;
  kind: 'auction' | 'project' | 'service';
}) {
  const ar = locale !== 'en';
  const steps =
    kind === 'auction'
      ? ar
        ? [
            ['المالك ينشر', 'يضيف المزاد من مساحة العمل ويظهر في الدليل العام.'],
            ['المستخدم يزايد', 'الزائر يسجّل مزايدته من صفحة المزاد العامة.'],
            ['المالك يتابع', 'يستعرض المزايدات ويغلق المزاد عند الحاجة.'],
          ]
        : [
            ['Owner publishes', 'The owner adds the auction in the workspace and it appears publicly.'],
            ['User bids', 'Visitors place bids on the public auction page.'],
            ['Owner follows', 'The owner reviews bids and can close the auction.'],
          ]
      : kind === 'project'
        ? ar
          ? [
              ['المالك يعرض', 'ينشر المشروع ووحداته من مساحة العمل.'],
              ['العميل يطّلع', 'يتصفح الوحدات والأسعار في دليل التطوير.'],
              ['المالك يحدّث', 'يضيف وحدات ويغيّر حالة المشروع عند البيع.'],
            ]
          : [
              ['Owner publishes', 'The owner lists the project and its units from the workspace.'],
              ['Client reviews', 'Clients browse units and prices in the development directory.'],
              ['Owner updates', 'The owner adds units and updates status as sales progress.'],
            ]
        : ar
          ? [
              ['المقدّم يعرض', 'المكتب أو المثمّن أو شركة التأمين تنشر خدمتها.'],
              ['المحتاج يطلب', 'العميل يستعرض الدليل ويرسل طلب الخدمة.'],
              ['المقدّم يتابع', 'صاحب الخدمة يرى الطلبات الواردة ويتابعها.'],
            ]
          : [
              ['Provider lists', 'An office, appraiser or insurer publishes the service.'],
              ['Client requests', 'The client browses the directory and sends a request.'],
              ['Provider follows', 'The provider sees incoming requests and follows up.'],
            ];

  return (
    <ol className="marketplace-flow" aria-label={ar ? 'مسار العمل' : 'How this works'}>
      {steps.map(([title, text], index) => (
        <li key={title}>
          <span>{index + 1}</span>
          <div>
            <strong>{title}</strong>
            <p>{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
