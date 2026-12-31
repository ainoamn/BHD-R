/** Electronic undertaking the tenant signs before a lease-cancellation request is sent. */

export const LEASE_CANCEL_UNDERTAKING_VERSION = 1;
export const LEASE_CANCEL_IDENTITY_PHOTOS = 3;

export type LeaseCancelSign = {
  signedAt: string;
  serial: string;
  moveOutOn: string;
  tenantName: string | null;
  version: number;
};

export function tenantCanWithdrawRequest(request: { type: string; status: string }): boolean {
  if (request.type === 'lease_cancel') {
    return request.status === 'pending' || request.status === 'on_hold' || request.status === 'in_progress';
  }
  return request.status === 'pending';
}

export function leaseCancelIdentityLabels(ar: boolean): [string, string, string] {
  return ar
    ? ['وجه البطاقة', 'ظهر البطاقة', 'صورة شخصية']
    : ['ID front', 'ID back', 'Selfie'];
}

function dayLabel(iso: string, ar: boolean): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  return ar ? `${match[3]}/${match[2]}/${match[1]}` : `${match[1]}-${match[2]}-${match[3]}`;
}

export function leaseCancelUndertaking(input: {
  ar: boolean;
  tenantName?: string | null;
  propertyLabel?: string | null;
  moveOutOn: string;
}): { title: string; subtitle: string; paragraphs: string[] } {
  const date = dayLabel(input.moveOutOn, input.ar);
  const tenant = input.tenantName?.trim() || (input.ar ? 'المستأجر المقر أدناه' : 'the undersigned tenant');
  const property =
    input.propertyLabel?.trim() || (input.ar ? 'العقار محل عقد الإيجار' : 'the leased property');
  if (input.ar) {
    return {
      title: 'إقرار وتعهد بإنهاء عقد الإيجار وإخلاء العقار والتنازل عن حقوق الانتفاع',
      subtitle: 'يُوقَّع إلكترونياً، ويُعد التأشير بالموافقة توقيعاً إلكترونياً صادراً من المستأجر',
      paragraphs: [
        `أنا المقر أدناه، ${tenant}، أقر بأنني مستأجر ${property}، بموجب عقد الإيجار المبرم مع مالك العقار، وبناءً على رغبتي في عدم الاستمرار في استئجار العقار، أطلب إنهاء عقد الإيجار اعتباراً من تاريخ ${date}، وأتعهد بإخلاء العقار وتسليمه في التاريخ المحدد، مع سداد جميع مستحقات الإيجار والكهرباء والمياه وسائر الالتزامات المالية حتى تاريخ الإخلاء والتسليم.`,
        `أولاً: أقر بأنه اعتباراً من تاريخ الإخلاء المحدد أعلاه، يحق للمالك أو وكيله أو من يمثله استلام العقار والدخول إليه وحيازته والتصرف فيه، دون الحاجة إلى الرجوع إليّ أو الحصول على موافقة إضافية مني، سواء قمت بتسليم المفاتيح والبطاقات الخاصة بالعقار أم تعذر عليّ تسليمها لأي سبب، وفي هذه الحالة أجيز للمالك أو من يمثله استبدال الأقفال وأنظمة الدخول وفتح العقار والدخول إليه دون الرجوع إليّ.`,
        `ثانياً: أقر بأن للمالك أو وكيله أو من يمثله، اعتباراً من تاريخ الإخلاء المحدد أعلاه، الحق الكامل في تأجير العقار لمن يشاء، وإجراء الصيانة والتعديلات اللازمة، والانتفاع به والتصرف فيه بكافة أوجه التصرف المشروعة، دون الرجوع إليّ أو الحاجة إلى موافقتي، وأتنازل عن حقي في الاعتراض أو المطالبة بأي حقوق إيجارية أو حقوق انتفاع أو حيازة بعد ذلك التاريخ.`,
        `ثالثاً: أقر وأوافق على أنه في حال عدم قيامي بإزالة جميع الأغراض والمنقولات والممتلكات الخاصة بي من العقار حتى تاريخ الإخلاء المحدد أعلاه، فإنني أمنح المالك أو وكيله أو من يمثله الحق الكامل في التصرف فيها، بما في ذلك إزالتها أو التخلص منها أو استخدامها أو بيعها، دون الحاجة إلى الرجوع إليّ أو الحصول على موافقة إضافية مني، وأتعهد بعدم مطالبته بأي تعويضات أو مستحقات مالية أو غيرها نتيجة ذلك.`,
        `رابعاً: أقر بأنه اعتباراً من تاريخ الإخلاء المحدد أعلاه، تنتهي جميع حقوقي والتزاماتي المتعلقة بالانتفاع بالعقار وإشغاله، باستثناء الالتزامات المالية أو المطالبات المستحقة عن فترة انتفاعي السابقة، وأتعهد بعدم دخول العقار أو إشغاله أو التعرض للمالك أو من يمثله في ممارسة حقوقه عليه بعد ذلك التاريخ.`,
        `وأقر بأن هذا الطلب والإقرار صادر مني بإرادتي، وأنني اطلعت على جميع بنوده وفهمت ما يترتب عليها، وأن تأشيري بالموافقة عليه في المنصة يُعد توقيعاً إلكترونياً صادراً مني، وأوافق على العمل بموجبه والاحتجاج به عند الحاجة دون حاجة إلى توقيع خطي إضافي.`,
      ],
    };
  }
  return {
    title: 'Acknowledgement and undertaking to end the lease, vacate the property and waive occupancy rights',
    subtitle: 'Signed electronically; ticking agreement is the tenant’s electronic signature',
    paragraphs: [
      `I, ${tenant}, acknowledge that I am the tenant of ${property} under the lease with the landlord. Because I no longer wish to continue the tenancy, I request that the lease end on ${date}, and I undertake to vacate and hand over the property on that date, after paying all rent, electricity, water and other financial obligations up to handover.`,
      `First: I acknowledge that from the vacate date above, the landlord, their agent or representative may take possession of the property, enter it and deal with it without referring back to me or obtaining any further consent, whether or not I am able to return the keys and access cards. In that case I authorise the landlord or representative to change the locks and access systems and to enter the property without referring to me.`,
      `Second: I acknowledge that from the vacate date above, the landlord, their agent or representative has the full right to lease the property to whom they choose, carry out maintenance and necessary alterations, and use and deal with it in every lawful way, without referring to me or needing my consent. I waive any right to object or to claim tenancy, occupancy or possession rights after that date.`,
      `Third: I acknowledge and agree that if I do not remove all of my belongings and property from the premises by the vacate date above, I grant the landlord, their agent or representative the full right to deal with them, including removing, disposing of, using or selling them, without referring to me or obtaining further consent, and I undertake not to claim any compensation or other sums as a result.`,
      `Fourth: I acknowledge that from the vacate date above, all of my rights and obligations relating to occupying and using the property end, except financial obligations or claims arising from my earlier occupancy. I undertake not to enter or occupy the property, or interfere with the landlord or representative in exercising their rights, after that date.`,
      `I acknowledge that this request and undertaking are issued by me of my own will, that I have read every clause and understood its effect, and that ticking agreement on the platform is my electronic signature. I agree that it may be relied on and invoked when needed, without a further handwritten signature.`,
    ],
  };
}

export function leaseCancelSignOf(value: unknown): LeaseCancelSign | null {
  const item = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (!item) return null;
  const signedAt = typeof item.signedAt === 'string' ? item.signedAt : '';
  const serial = typeof item.serial === 'string' ? item.serial : '';
  const moveOutOn = typeof item.moveOutOn === 'string' ? item.moveOutOn : '';
  if (!signedAt || !serial || !moveOutOn) return null;
  return {
    signedAt,
    serial,
    moveOutOn,
    tenantName: typeof item.tenantName === 'string' ? item.tenantName : null,
    version: typeof item.version === 'number' ? item.version : LEASE_CANCEL_UNDERTAKING_VERSION,
  };
}
