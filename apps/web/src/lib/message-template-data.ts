import type { MessageTemplateDefinition } from '@/lib/message-templates-shared';

export const MESSAGE_TEMPLATE_DATA: MessageTemplateDefinition[] = [
  {
    "id": "route-1",
    "category": "account",
    "nameAr": "طلب تقييم عقار جديد",
    "nameEn": "New property valuation request",
    "sourceAr": "طلبات تقييم العقارات",
    "sourceEn": "Property valuation requests",
    "sourceFile": "app/api/public/valuation-request/route.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "request",
    "phrases": [
      {
        "key": "afe4f15519",
        "field": "subject",
        "text": "Valuation request {v1} — {v2}"
      },
      {
        "key": "30eea7ce88",
        "field": "title",
        "text": "New property valuation request"
      },
      {
        "key": "f8671c7500",
        "field": "intro",
        "text": "A visitor submitted a valuation request from the public marketplace."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      }
    },
    "details": [
      "Reference",
      "Name",
      "Email",
      "Phone",
      "City",
      "Property type",
      "Notes",
      "Locale"
    ]
  },
  {
    "id": "accounting-send-neon-1",
    "category": "finance",
    "nameAr": "إرسال قيد يومية",
    "nameEn": "Journal entry",
    "sourceAr": "المحاسبة",
    "sourceEn": "Accounting",
    "sourceFile": "lib/accounting-send-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "invoice",
    "phrases": [
      {
        "key": "ce192be310",
        "field": "intro",
        "text": "قيد محاسبي {v2} بتاريخ {v3}."
      },
      {
        "key": "33b4ca22b2",
        "field": "intro",
        "text": "Journal {v2} dated {v3}."
      },
      {
        "key": "3e4c63f8c4",
        "field": "button",
        "text": "عرض المستند الرسمي"
      },
      {
        "key": "3b4a8d7b82",
        "field": "button",
        "text": "View official document"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "المرجع",
      "المبلغ",
      "البيان"
    ]
  },
  {
    "id": "accounting-send-neon-2",
    "category": "finance",
    "nameAr": "إرسال مستند محاسبي",
    "nameEn": "Accounting document",
    "sourceAr": "المحاسبة",
    "sourceEn": "Accounting",
    "sourceFile": "lib/accounting-send-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "invoice",
    "phrases": [
      {
        "key": "7bfe0906be",
        "field": "intro",
        "text": "{v1} {v2} بمبلغ {v3}."
      },
      {
        "key": "e883d0dcd8",
        "field": "intro",
        "text": "{v1} {v2} for {v3}."
      },
      {
        "key": "3e4c63f8c4",
        "field": "button",
        "text": "عرض المستند الرسمي"
      },
      {
        "key": "3b4a8d7b82",
        "field": "button",
        "text": "View official document"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v3": {
        "label": "المبلغ",
        "sample": "50.000 ر.ع"
      }
    },
    "details": [
      "المرجع",
      "المبلغ",
      "الطرف"
    ]
  },
  {
    "id": "accounting-send-neon-3",
    "category": "finance",
    "nameAr": "إرسال تقرير محاسبي",
    "nameEn": "Accounting report",
    "sourceAr": "المحاسبة",
    "sourceEn": "Accounting",
    "sourceFile": "lib/accounting-send-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "invoice",
    "phrases": [
      {
        "key": "51b6ee23a0",
        "field": "button",
        "text": "فتح التقارير"
      },
      {
        "key": "3b1bb4d541",
        "field": "button",
        "text": "Open reports"
      }
    ],
    "variables": {},
    "details": [
      "الملخص"
    ]
  },
  {
    "id": "badges-engine-neon-1",
    "category": "account",
    "nameAr": "منح شارة للمستخدم",
    "nameEn": "تم منحكم شارة «الاسم»",
    "sourceAr": "الشارات",
    "sourceEn": "Badges",
    "sourceFile": "lib/badges-engine-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "reward",
    "phrases": [
      {
        "key": "ee6257adf0",
        "field": "subject",
        "text": "مبروك! حصلت{v1} على شارة «{v2}»"
      },
      {
        "key": "ead5c85ff6",
        "field": "title",
        "text": "تم منحكم شارة «{v2}»"
      },
      {
        "key": "3c04940bb8",
        "field": "intro",
        "text": "استحق عقارك «{v3}» شارة جديدة تظهر لكل من يزوره على المنصة."
      },
      {
        "key": "2dea35e6a0",
        "field": "intro",
        "text": "استحققت شارة جديدة تقديراً لأدائك، وتظهر في ملفك على المنصة."
      },
      {
        "key": "d289b58c76",
        "field": "button",
        "text": "عرض الشهادة"
      }
    ],
    "variables": {
      "v1": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v3": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "الشارة",
      "رقم الشهادة"
    ]
  },
  {
    "id": "cheque-match-return-neon-1",
    "category": "contract",
    "nameAr": "شيك معاد من المحاسب",
    "nameEn": "شيك معاد من المحاسب",
    "sourceAr": "مطابقة الشيكات",
    "sourceEn": "Cheque matching",
    "sourceFile": "lib/cheque-match-return-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "06b986cacb",
        "field": "subject",
        "text": "المحاسب أعاد شيك التجديد {v1}"
      },
      {
        "key": "7bd2746dc4",
        "field": "title",
        "text": "شيك معاد من المحاسب"
      },
      {
        "key": "fe4927e2eb",
        "field": "intro",
        "text": "أعاد المحاسب الشيك {v2} إلى الإدارة. الملاحظة: {v3}"
      },
      {
        "key": "33a8c420b9",
        "field": "button",
        "text": "مراجعة ملاحظة المحاسب"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "تفاصيل"
      },
      "v3": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      }
    },
    "details": []
  },
  {
    "id": "cheque-match-return-neon-2",
    "category": "contract",
    "nameAr": "الشيك عاد إلى المحاسب",
    "nameEn": "الشيك عاد إلى المحاسب",
    "sourceAr": "مطابقة الشيكات",
    "sourceEn": "Cheque matching",
    "sourceFile": "lib/cheque-match-return-neon.ts",
    "recipientAr": "فريق العمل المختص",
    "tone": "contract",
    "phrases": [
      {
        "key": "649e02b2ba",
        "field": "subject",
        "text": "الإدارة أعادت شيك التجديد للمحاسب"
      },
      {
        "key": "4f5a42fad2",
        "field": "title",
        "text": "الشيك عاد إلى المحاسب"
      },
      {
        "key": "dbfd8d498a",
        "field": "intro",
        "text": "راجعت الإدارة الشيك {v1} وأعادته للمطابقة. الملاحظة: {v2}"
      },
      {
        "key": "d4dcd41eaf",
        "field": "button",
        "text": "فتح المحاسبة"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      }
    },
    "details": []
  },
  {
    "id": "cheque-match-return-neon-3",
    "category": "contract",
    "nameAr": "أعد رفع صورة الشيك",
    "nameEn": "أعد رفع صورة الشيك",
    "sourceAr": "مطابقة الشيكات",
    "sourceEn": "Cheque matching",
    "sourceFile": "lib/cheque-match-return-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "50450adb32",
        "field": "subject",
        "text": "مطلوب تصحيح صورة الشيك · {v1}"
      },
      {
        "key": "85a94ace63",
        "field": "title",
        "text": "أعد رفع صورة الشيك"
      },
      {
        "key": "ab1be79a60",
        "field": "intro",
        "text": "طلبت الإدارة تصحيح صورة الشيك {v2}. الملاحظة: {v3}"
      },
      {
        "key": "6fb3cc1463",
        "field": "button",
        "text": "إعادة رفع صورة الشيك"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "تفاصيل"
      },
      "v3": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      }
    },
    "details": []
  },
  {
    "id": "create-property-neon-1",
    "category": "viewing",
    "nameAr": "تم نشر إعلانك",
    "nameEn": "تم نشر إعلانك",
    "sourceAr": "نشر العقارات",
    "sourceEn": "Property publishing",
    "sourceFile": "lib/create-property-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "listing",
    "phrases": [
      {
        "key": "c216a481e7",
        "field": "subject",
        "text": "إعلانك «{v1}» منشور الآن"
      },
      {
        "key": "0895b10e81",
        "field": "title",
        "text": "تم نشر إعلانك"
      },
      {
        "key": "8db08f662d",
        "field": "intro",
        "text": "نُشر عقارك «{v1}» ويستطيع الباحثون عن سكن رؤيته وطلب الحجز الآن."
      },
      {
        "key": "f98e35774e",
        "field": "button",
        "text": "إدارة العقار"
      }
    ],
    "variables": {
      "v1": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "العقار",
      "الوحدات المنشورة",
      "الموقع"
    ]
  },
  {
    "id": "email-otp-neon-1",
    "category": "account",
    "nameAr": "رمز التحقق من البريد الإلكتروني",
    "nameEn": "Email verification code",
    "sourceAr": "التحقق من البريد",
    "sourceEn": "Email verification",
    "sourceFile": "lib/email-otp-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "alert",
    "phrases": [
      {
        "key": "442acac3a9",
        "field": "subject",
        "text": "رمز التحقق لبريدك الإلكتروني"
      },
      {
        "key": "75920a9eea",
        "field": "subject",
        "text": "Your email verification code"
      },
      {
        "key": "124083ab00",
        "field": "title",
        "text": "أكمل التحقق من بريدك"
      },
      {
        "key": "c676bb7a4b",
        "field": "title",
        "text": "Verify your email address"
      },
      {
        "key": "efa5bc4844",
        "field": "intro",
        "text": "رمز التحقق الخاص بك هو {v1}. ينتهي خلال 15 دقيقة. لا تشارك الرمز مع أي شخص؛ لن يطلب منك فريق BHD R إرساله عبر الهاتف أو واتساب."
      },
      {
        "key": "d946939b91",
        "field": "intro",
        "text": "Your verification code is {v1}. It expires in 15 minutes. Never share this code; BHD R support will not ask you to send it by phone or WhatsApp."
      },
      {
        "key": "a430f46db4",
        "field": "lines",
        "text": "إذا لم تطلب هذا الرمز، فتجاهل الرسالة وأمّن حسابك عند الحاجة."
      },
      {
        "key": "2b5beee255",
        "field": "lines",
        "text": "If you did not request it, ignore this message and secure your account if needed."
      },
      {
        "key": "0ce9d85b96",
        "field": "footnote",
        "text": "أدخل الرمز في صفحة التحقق على المنصة."
      },
      {
        "key": "91973b839a",
        "field": "footnote",
        "text": "Enter the code on the verification page."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرمز",
        "sample": "123456"
      }
    },
    "details": [
      "الرمز",
      "ينتهي"
    ]
  },
  {
    "id": "email-reminders-neon-1",
    "category": "reminder",
    "nameAr": "تذكير بمبالغ مستحقة",
    "nameEn": "تذكير بمبالغ مستحقة",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "arrears",
    "phrases": [
      {
        "key": "2db7357ca9",
        "field": "subject",
        "text": "تذكير بمستحقات متأخرة على {v1}"
      },
      {
        "key": "be690fc680",
        "field": "title",
        "text": "تذكير بمبالغ مستحقة"
      },
      {
        "key": "fdca176dc0",
        "field": "intro",
        "text": "نود تذكيركم بأن أقدم مبلغ مستحق على حسابكم متأخر منذ {v2}. تجدون أدناه تفاصيل المبالغ المطلوب سدادها."
      },
      {
        "key": "a546496efd",
        "field": "lines",
        "text": "يمكنكم تنزيل فاتورة المطالبة من هذه الرسالة، والاطلاع على كشف الحساب الكامل من حساب المستأجر."
      },
      {
        "key": "4b5a14b0f2",
        "field": "button",
        "text": "تحميل فاتورة المطالبة"
      },
      {
        "key": "0c40e9d7ce",
        "field": "footnote",
        "text": "إذا تم السداد مؤخراً، يرجى تجاهل هذا التذكير."
      }
    ],
    "variables": {
      "v1": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "3 أيام"
      }
    },
    "details": [
      "العقار",
      "إجمالي المتأخرات",
      "أقدم تاريخ استحقاق"
    ]
  },
  {
    "id": "email-reminders-neon-2",
    "category": "reminder",
    "nameAr": "موعد السداد يقترب",
    "nameEn": "موعد السداد يقترب",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "reminder",
    "phrases": [
      {
        "key": "27cc55e658",
        "field": "subject",
        "text": "دفعة {v1} تستحق بعد {v2}"
      },
      {
        "key": "4945495872",
        "field": "title",
        "text": "موعد السداد يقترب"
      },
      {
        "key": "62233474d9",
        "field": "intro",
        "text": "نود تذكيركم بأن لديكم دفعة تستحق يوم {v3}."
      },
      {
        "key": "4b5a14b0f2",
        "field": "button",
        "text": "تحميل فاتورة المطالبة"
      }
    ],
    "variables": {
      "v1": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v2": {
        "label": "التاريخ أو الموعد",
        "sample": "3 أيام"
      },
      "v3": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": [
      "العقار",
      "الدفعة",
      "عن شهر",
      "المبلغ",
      "تاريخ الاستحقاق"
    ]
  },
  {
    "id": "email-reminders-neon-3",
    "category": "reminder",
    "nameAr": "تذكير بمدة عقد الإيجار",
    "nameEn": "تذكير بمدة عقد الإيجار",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "fff77c2d6e",
        "field": "subject",
        "text": "تبقّى {v1} على عقدك في {v2}"
      },
      {
        "key": "3bae4e75ba",
        "field": "title",
        "text": "تذكير بمدة عقد الإيجار"
      },
      {
        "key": "ddde0598b3",
        "field": "intro",
        "text": "يتبقّى على عقدك {v3}. يُفتح باب التجديد الإلكتروني عند بقاء {v4}، يرجى تجهيز المستندات المطلوبة مسبقاً لإتمام التجديد في موعده."
      },
      {
        "key": "f751a00e2a",
        "field": "lines",
        "text": "عند فتح نافذة التجديد ستصلك رسالة لإكمال التوقيع ورفع المستندات المطلوبة."
      },
      {
        "key": "f563723c0a",
        "field": "button",
        "text": "عرض عقدك"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "3 أيام"
      },
      "v2": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "3 أيام"
      },
      "v4": {
        "label": "متغير 4",
        "sample": "3 أيام"
      }
    },
    "details": []
  },
  {
    "id": "email-reminders-neon-4",
    "category": "reminder",
    "nameAr": "عقدك انتهى — التجديد مطلوب",
    "nameEn": "عقدك انتهى — التجديد مطلوب",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "64bca14acf",
        "field": "subject",
        "text": "عقدك في {v1} انتهى — أكمل التجديد"
      },
      {
        "key": "61be5bdcd5",
        "field": "subject",
        "text": "جدّد عقدك في {v1} — متبقٍ {v2}"
      },
      {
        "key": "0789bc9b35",
        "field": "title",
        "text": "عقدك انتهى — التجديد مطلوب"
      },
      {
        "key": "80178d6b74",
        "field": "title",
        "text": "حان وقت تجديد عقد الإيجار"
      },
      {
        "key": "adc83f62e3",
        "field": "intro",
        "text": "انتهت مدة العقد. أكمل التوقيع ورفع المستندات المطلوبة فوراً لاستمرار الإيجار."
      },
      {
        "key": "24e29c9bf6",
        "field": "intro",
        "text": "نافذة التجديد مفتوحة (متبقٍ {v2}). أكمل التوقيع ورفع المستندات حتى يُعتمد التجديد."
      },
      {
        "key": "5d90c1f16c",
        "field": "lines",
        "text": "ستصلك تذكيرات يومية بالبريد وواتساب حتى يكتمل التجديد مع كل المستندات المطلوبة."
      },
      {
        "key": "f291e27839",
        "field": "button",
        "text": "إكمال التجديد"
      }
    ],
    "variables": {
      "v1": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "3 أيام"
      }
    },
    "details": []
  },
  {
    "id": "email-reminders-neon-5",
    "category": "reminder",
    "nameAr": "عقد الإيجار يقترب من تاريخ الانتهاء",
    "nameEn": "عقد الإيجار يقترب من تاريخ الانتهاء",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "d9f53d6e50",
        "field": "subject",
        "text": "عقدك في {v1} ينتهي بعد {v2}"
      },
      {
        "key": "95bfc22903",
        "field": "title",
        "text": "عقد الإيجار يقترب من تاريخ الانتهاء"
      },
      {
        "key": "83ae98f63e",
        "field": "intro",
        "text": "يرجى إبلاغ المالك برغبتكم في تجديد العقد أو إنهائه، لترتيب إجراءات التجديد أو تسليم الوحدة."
      },
      {
        "key": "d3e0e9e165",
        "field": "button",
        "text": "عرض العقد"
      }
    ],
    "variables": {
      "v1": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "3 أيام"
      }
    },
    "details": []
  },
  {
    "id": "email-reminders-neon-6",
    "category": "reminder",
    "nameAr": "عقد على وشك الانتهاء",
    "nameEn": "عقد على وشك الانتهاء",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "57ec822651",
        "field": "subject",
        "text": "عقد {v1} ينتهي بعد {v2}"
      },
      {
        "key": "a764d1fa52",
        "field": "title",
        "text": "عقد على وشك الانتهاء"
      },
      {
        "key": "c02ba9c11f",
        "field": "intro",
        "text": "يرجى التواصل مع المستأجر لتحديد رغبته في تجديد العقد، أو البدء في تجهيز الوحدة للتسليم."
      },
      {
        "key": "9d2ff6f556",
        "field": "button",
        "text": "فتح العقد"
      }
    ],
    "variables": {
      "v1": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "3 أيام"
      }
    },
    "details": []
  },
  {
    "id": "email-reminders-neon-7",
    "category": "reminder",
    "nameAr": "تحصيل مستحق اليوم",
    "nameEn": "تحصيل مستحق اليوم",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "reminder",
    "phrases": [
      {
        "key": "96b3752e89",
        "field": "subject",
        "text": "شيكات واجبة التحصيل {v1}"
      },
      {
        "key": "bb2dd42057",
        "field": "title",
        "text": "تحصيل مستحق اليوم"
      },
      {
        "key": "6cfc679e8f",
        "field": "title",
        "text": "تحصيل يستحق {v1}"
      },
      {
        "key": "657c6381b0",
        "field": "intro",
        "text": "تنبيه للمحاسب والمدير: هناك أقساط أو شيكات يجب استلامها. بعد القبض أكّد الاستلام من الصفحة الرئيسية للمحاسبة."
      },
      {
        "key": "abaaab6d62",
        "field": "button",
        "text": "فتح التحصيل"
      }
    ],
    "variables": {
      "v1": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": [
      "عدد البنود"
    ]
  },
  {
    "id": "email-reminders-neon-8",
    "category": "reminder",
    "nameAr": "ملخّصك الأسبوعي",
    "nameEn": "ملخّصك الأسبوعي",
    "sourceAr": "التذكيرات اليومية",
    "sourceEn": "Daily reminders",
    "sourceFile": "lib/email-reminders-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "vacancy",
    "phrases": [
      {
        "key": "df8917ab14",
        "field": "subject",
        "text": "ملخص الأسبوع لـ {v1} — الشواغر: {v2} · عقود متأخرة: {v3}"
      },
      {
        "key": "06f6cf2375",
        "field": "title",
        "text": "ملخّصك الأسبوعي"
      },
      {
        "key": "d65e6f97e2",
        "field": "intro",
        "text": "نرسل إليكم ملخص الشواغر والعقود المتأخرة لهذا الأسبوع."
      },
      {
        "key": "5a1ed63f39",
        "field": "lines",
        "text": "الوحدات الشاغرة:"
      },
      {
        "key": "fbf91d1273",
        "field": "button",
        "text": "فتح لوحة التحكم"
      },
      {
        "key": "0d792db9a0",
        "field": "footnote",
        "text": "يصلك هذا الملخص صباح كل أحد."
      }
    ],
    "variables": {
      "v1": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "وحدات شاغرة",
      "شاغرة وغير معلنة",
      "عقود عليها متأخرات",
      "إجمالي المتأخرات"
    ]
  },
  {
    "id": "greeting-campaigns-neon-1",
    "category": "account",
    "nameAr": "رسالة تهنئة",
    "nameEn": "Greeting message",
    "sourceAr": "حملات التهنئة",
    "sourceEn": "Greeting campaigns",
    "sourceFile": "lib/greeting-campaigns-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "reward",
    "phrases": [
      {
        "key": "74355c4747",
        "field": "button",
        "text": "زيارة المنصة"
      },
      {
        "key": "eef7fb2e8a",
        "field": "button",
        "text": "Visit BHD R"
      },
      {
        "key": "a8de734a2d",
        "field": "footnote",
        "text": "بطاقة تهنئة من منصة BHD R · يمكنك حفظ الصورة من الرابط"
      },
      {
        "key": "bc9c1df6c8",
        "field": "footnote",
        "text": "A greeting card from BHD R · you can save the image from the link"
      }
    ],
    "variables": {},
    "details": [
      "المناسبة",
      "التاريخ"
    ]
  },
  {
    "id": "lease-renewal-automation-neon-1",
    "category": "contract",
    "nameAr": "المستأجر يطلب مدة تجديد مختلفة",
    "nameEn": "المستأجر يطلب مدة تجديد مختلفة",
    "sourceAr": "متابعة تجديد العقود",
    "sourceEn": "Renewal automation",
    "sourceFile": "lib/lease-renewal-automation-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "479c6127dc",
        "field": "subject",
        "text": "طلب تعديل مدة التجديد — {v1}"
      },
      {
        "key": "d115bcf8a2",
        "field": "title",
        "text": "المستأجر يطلب مدة تجديد مختلفة"
      },
      {
        "key": "53ff74d7f1",
        "field": "intro",
        "text": "اقترح المستأجر نهاية جديدة للتجديد: {v2}. يظهر الطلب في الاعتمادات المعلقة — راجع الملحق واعتمد أو ارفض."
      },
      {
        "key": "ab5efe7dce",
        "field": "button",
        "text": "فتح الملحق"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-automation-neon-2",
    "category": "contract",
    "nameAr": "مدة التجديد محدّثة",
    "nameEn": "مدة التجديد محدّثة",
    "sourceAr": "متابعة تجديد العقود",
    "sourceEn": "Renewal automation",
    "sourceFile": "lib/lease-renewal-automation-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "fa46c23634",
        "field": "subject",
        "text": "اعتُمدت مدة التجديد — {v1}"
      },
      {
        "key": "0225fe2c04",
        "field": "title",
        "text": "مدة التجديد محدّثة"
      },
      {
        "key": "394bc71518",
        "field": "intro",
        "text": "نهاية الملحق أصبحت {v2}. أكمل التوقيع والمستندات من حسابك."
      },
      {
        "key": "ab5efe7dce",
        "field": "button",
        "text": "فتح الملحق"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-automation-neon-3",
    "category": "contract",
    "nameAr": "المالك اعتمد تاريخ نهاية معدّل",
    "nameEn": "المالك اعتمد تاريخ نهاية معدّل",
    "sourceAr": "متابعة تجديد العقود",
    "sourceEn": "Renewal automation",
    "sourceFile": "lib/lease-renewal-automation-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "99b288ce89",
        "field": "subject",
        "text": "اعتمد المالك تاريخ تجديد معدّل — {v1}"
      },
      {
        "key": "fa46c23634",
        "field": "subject",
        "text": "اعتُمدت مدة التجديد — {v1}"
      },
      {
        "key": "fa429a695b",
        "field": "title",
        "text": "المالك اعتمد تاريخ نهاية معدّل"
      },
      {
        "key": "742295261d",
        "field": "title",
        "text": "المالك اعتمد مدة التجديد"
      },
      {
        "key": "07ca9e5ad1",
        "field": "intro",
        "text": "اقترحتَ {v2} واعتمد المالك {v3}{v4}. أكمل المستندات والتوقيع."
      },
      {
        "key": "7f61391d74",
        "field": "intro",
        "text": "نهاية الملحق أصبحت {v3}. أكمل المستندات والتوقيع."
      },
      {
        "key": "ab5efe7dce",
        "field": "button",
        "text": "فتح الملحق"
      },
      {
        "key": "fa49505c4e",
        "field": "subject",
        "text": "رُفض تعديل مدة التجديد — {v1}"
      },
      {
        "key": "26a58c5d65",
        "field": "title",
        "text": "المالك رفض المدة المقترحة"
      },
      {
        "key": "e9eaeb68a3",
        "field": "intro",
        "text": "السبب: {v5}. التاريخ الأصلي {v6} ما زال سارياً للمتابعة."
      },
      {
        "key": "eaf515aaa6",
        "field": "intro",
        "text": "التاريخ الأصلي {v6} ما زال سارياً — يمكنك التوقيع عليه أو اقتراح مدة أخرى."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      },
      "v3": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      },
      "v4": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      },
      "v5": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      },
      "v6": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-1",
    "category": "contract",
    "nameAr": "ملحق تجديد الإيجار جاهز للتوقيع (1)",
    "nameEn": "ملحق تجديد الإيجار جاهز لتوقيعك",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "b3d003ea5a",
        "field": "subject",
        "text": "ملحق التجديد {v1} بانتظار توقيعك"
      },
      {
        "key": "86fa54b4fd",
        "field": "title",
        "text": "ملحق تجديد الإيجار جاهز لتوقيعك"
      },
      {
        "key": "7371ef9c59",
        "field": "intro",
        "text": "وقّع المالك ملحق التجديد، وبقي توقيعك ومرفق المستندات المطلوبة ليصبح سارياً."
      },
      {
        "key": "39e1eb8789",
        "field": "lines",
        "text": "المستندات المطلوبة: {v2}."
      },
      {
        "key": "c76be39e3a",
        "field": "lines",
        "text": "راجع الملحق ثم وقّع إلكترونياً من حسابك."
      },
      {
        "key": "57a2149744",
        "field": "lines",
        "text": "افتح الملحق من حساب المستأجر، ارفع المستندات، ثم وقّع."
      },
      {
        "key": "50f760a45b",
        "field": "button",
        "text": "مراجعة الملحق وتوقيعه"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-2",
    "category": "contract",
    "nameAr": "المستأجر عبّأ ملحق تجديد",
    "nameEn": "المستأجر عبّأ ملحق تجديد",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "97c3bd3997",
        "field": "subject",
        "text": "طلب تجديد من المستأجر — {v1}"
      },
      {
        "key": "3bedffe77f",
        "field": "title",
        "text": "المستأجر عبّأ ملحق تجديد"
      },
      {
        "key": "f2794cb7df",
        "field": "intro",
        "text": "أرسل المستأجر مسودة تجديد للعقد. راجع الحقول من صفحة التأجير ثم اعتمد أو عدّل وأرسل للتوقيع."
      },
      {
        "key": "badbc77cfc",
        "field": "button",
        "text": "مراجعة طلب التجديد"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "رقم الملحق",
      "العقار",
      "نهاية التجديد المقترحة",
      "الإيجار الشهري"
    ]
  },
  {
    "id": "lease-renewal-neon-3",
    "category": "contract",
    "nameAr": "ملحق تجديد الإيجار جاهز للتوقيع (2)",
    "nameEn": "ملحق تجديد الإيجار جاهز لتوقيعك",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "b3d003ea5a",
        "field": "subject",
        "text": "ملحق التجديد {v1} بانتظار توقيعك"
      },
      {
        "key": "86fa54b4fd",
        "field": "title",
        "text": "ملحق تجديد الإيجار جاهز لتوقيعك"
      },
      {
        "key": "fd62effd8d",
        "field": "intro",
        "text": "وقّع المالك ملحق التجديد، وبقي توقيعك ومرفق المستندات المطلوبة."
      },
      {
        "key": "39e1eb8789",
        "field": "lines",
        "text": "المستندات المطلوبة: {v2}."
      },
      {
        "key": "da05c35c6c",
        "field": "lines",
        "text": "راجع الملحق ثم وقّع إلكترونياً."
      },
      {
        "key": "50f760a45b",
        "field": "button",
        "text": "مراجعة الملحق وتوقيعه"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "رقم الملحق",
      "العقار",
      "بداية التجديد",
      "نهاية التجديد",
      "الإيجار الشهري"
    ]
  },
  {
    "id": "lease-renewal-neon-4",
    "category": "contract",
    "nameAr": "مستند تجديد بانتظار المراجعة",
    "nameEn": "مستند تجديد بانتظار المراجعة",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "dc2a49c0ae",
        "field": "subject",
        "text": "أُعيد رفع مستند التجديد {v1}"
      },
      {
        "key": "005adc10f9",
        "field": "title",
        "text": "مستند تجديد بانتظار المراجعة"
      },
      {
        "key": "0229719924",
        "field": "intro",
        "text": "أعاد المستأجر رفع مستند مطلوب. راجعه ثم اعتمده أو ارفضه من شاشة المعاينة."
      },
      {
        "key": "ab5efe7dce",
        "field": "button",
        "text": "فتح الملحق"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-5",
    "category": "contract",
    "nameAr": "تم توثيق ملحق التجديد",
    "nameEn": "تم توثيق ملحق التجديد",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "75c4a0fb77",
        "field": "subject",
        "text": "ملحق التجديد {v1} موثّق إلكترونياً"
      },
      {
        "key": "d6f645a479",
        "field": "title",
        "text": "تم توثيق ملحق التجديد"
      },
      {
        "key": "d2797ec325",
        "field": "intro",
        "text": "اعتمد النظام الملحق إلكترونياً بعد استلام مستنداتك وتوقيعك. يمكنك فتح النسخة الموثّقة من حسابك. ستراجع الإدارة المستندات."
      },
      {
        "key": "11883ed9e2",
        "field": "button",
        "text": "عرض الملحق الموثّق"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-6",
    "category": "contract",
    "nameAr": "تجديد موثّق إلكترونياً — مراجعة المستندات",
    "nameEn": "تجديد موثّق إلكترونياً — مراجعة المستندات",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "8ba97e3cb6",
        "field": "subject",
        "text": "ملحق تجديد موثّق — راجع المستندات · {v1}"
      },
      {
        "key": "8075515f78",
        "field": "title",
        "text": "تجديد موثّق إلكترونياً — مراجعة المستندات"
      },
      {
        "key": "4da92e3cbf",
        "field": "intro",
        "text": "أكمل المستأجر الحزمة ووثّق النظام الملحق آلياً. راجع المستندات واعتمد الطلب، أو ألغِ الملحق إن اختلفت المستندات. بعد الاعتماد ينتقل طلب مطابقة الشيك واستلامه إلى المحاسب."
      },
      {
        "key": "3fcd0a9590",
        "field": "button",
        "text": "مراجعة المستندات واعتماد الطلب"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-7",
    "category": "contract",
    "nameAr": "أُلغي ملحق التجديد",
    "nameEn": "أُلغي ملحق التجديد",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "b0110cd9d2",
        "field": "subject",
        "text": "أُلغي ملحق التجديد {v1} لاختلاف المستندات"
      },
      {
        "key": "9a2d381951",
        "field": "title",
        "text": "أُلغي ملحق التجديد"
      },
      {
        "key": "598bbf02cd",
        "field": "intro",
        "text": "ألغت الإدارة الملحق بسبب اختلاف المستندات: {v2}. تتحمل المسؤولية الإدارية والقانونية وفق إقرار التوثيق الإلكتروني."
      },
      {
        "key": "4882b18e61",
        "field": "intro",
        "text": "ألغت الإدارة الملحق بسبب اختلاف المستندات المرفقة. تتحمل المسؤولية الإدارية والقانونية وفق إقرار التوثيق الإلكتروني."
      },
      {
        "key": "6ffa65b70c",
        "field": "button",
        "text": "حساب المستأجر"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-8",
    "category": "contract",
    "nameAr": "اعتماد مستندات التجديد (1)",
    "nameEn": "مستندات التجديد معتمدة",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "3beaf3e9b1",
        "field": "subject",
        "text": "اعتُمدت مستندات التجديد {v1} — طابق الشيكات"
      },
      {
        "key": "05e83a9b85",
        "field": "title",
        "text": "مستندات التجديد معتمدة"
      },
      {
        "key": "bc6ded8c08",
        "field": "intro",
        "text": "راجعت الإدارة مستندات المستأجر واعتمدت كل مرفق على حدة. على المحاسب مطابقة شيكات الإيجار وتأكيد استلامها."
      },
      {
        "key": "d4dcd41eaf",
        "field": "button",
        "text": "فتح المحاسبة"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-9",
    "category": "contract",
    "nameAr": "اعتماد مستندات التجديد (2)",
    "nameEn": "مستندات التجديد معتمدة",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "3beaf3e9b1",
        "field": "subject",
        "text": "اعتُمدت مستندات التجديد {v1} — طابق الشيكات"
      },
      {
        "key": "05e83a9b85",
        "field": "title",
        "text": "مستندات التجديد معتمدة"
      },
      {
        "key": "bc6ded8c08",
        "field": "intro",
        "text": "راجعت الإدارة مستندات المستأجر واعتمدت كل مرفق على حدة. على المحاسب مطابقة شيكات الإيجار وتأكيد استلامها."
      },
      {
        "key": "d4dcd41eaf",
        "field": "button",
        "text": "فتح المحاسبة"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-10",
    "category": "contract",
    "nameAr": "مستند مرفوض — أعد رفعه",
    "nameEn": "مستند مرفوض — أعد رفعه",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "7c2e47705e",
        "field": "subject",
        "text": "مطلوب إعادة رفع مستند التجديد · {v1}"
      },
      {
        "key": "917a511d56",
        "field": "title",
        "text": "مستند مرفوض — أعد رفعه"
      },
      {
        "key": "175e08f602",
        "field": "intro",
        "text": "رُفض مستند «{v2}». السبب: {v3}\nيرجى رفع نسخة صحيحة من حسابكم."
      },
      {
        "key": "9939e1b446",
        "field": "button",
        "text": "إعادة رفع المستند"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      },
      "v3": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      }
    },
    "details": []
  },
  {
    "id": "lease-renewal-neon-11",
    "category": "contract",
    "nameAr": "مستند إضافي مطلوب",
    "nameEn": "مستند إضافي مطلوب",
    "sourceAr": "تجديد العقود",
    "sourceEn": "Contract renewal",
    "sourceFile": "lib/lease-renewal-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "7a6effcfaf",
        "field": "subject",
        "text": "مستند إضافي مطلوب لتجديد العقد · {v1}"
      },
      {
        "key": "43e9531a5e",
        "field": "title",
        "text": "مستند إضافي مطلوب"
      },
      {
        "key": "1a074a31ff",
        "field": "intro",
        "text": "طلبت الإدارة رفع مستند إضافي: «{v2}». ارفعه من حسابك لمتابعة مراجعة التجديد."
      },
      {
        "key": "615ac226b5",
        "field": "button",
        "text": "رفع المستند"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      }
    },
    "details": []
  },
  {
    "id": "lease-reservation-lifecycle-neon-1",
    "category": "booking",
    "nameAr": "أُلغي الحجز",
    "nameEn": "أُلغي الحجز",
    "sourceAr": "الحجوزات وتسليم الوحدات",
    "sourceEn": "Reservations and handover",
    "sourceFile": "lib/lease-reservation-lifecycle-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "alert",
    "phrases": [
      {
        "key": "407285c286",
        "field": "title",
        "text": "أُلغي الحجز"
      },
      {
        "key": "9a38ff308c",
        "field": "intro",
        "text": "أُلغي حجزك لأن متطلباته لم تكتمل في الوقت المحدد. يسعدنا أن تحجز من جديد متى شئت."
      },
      {
        "key": "e1b043bed4",
        "field": "button",
        "text": "تصفّح العقارات المتاحة"
      }
    ],
    "variables": {},
    "details": [
      "رقم الحجز",
      "الحالة"
    ]
  },
  {
    "id": "lease-reservation-lifecycle-neon-2",
    "category": "booking",
    "nameAr": "تحديث الحجز للعميل",
    "nameEn": "Reservation update for customer",
    "sourceAr": "الحجوزات وتسليم الوحدات",
    "sourceEn": "Reservations and handover",
    "sourceFile": "lib/lease-reservation-lifecycle-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "446ac53b26",
        "field": "button",
        "text": "متابعة الحجز"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "رقم الحجز",
      "العقار"
    ]
  },
  {
    "id": "lease-reservation-lifecycle-neon-3",
    "category": "booking",
    "nameAr": "تحديث الحجز للمالك",
    "nameEn": "Reservation update for owner",
    "sourceAr": "الحجوزات وتسليم الوحدات",
    "sourceEn": "Reservations and handover",
    "sourceFile": "lib/lease-reservation-lifecycle-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [
      {
        "key": "fe7ec6631f",
        "field": "button",
        "text": "فتح الحجز"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "رقم الحجز",
      "العقار"
    ]
  },
  {
    "id": "lease-reservation-lifecycle-neon-4",
    "category": "booking",
    "nameAr": "توقيعك وصل، والعقد ساري المفعول",
    "nameEn": "توقيعك وصل، والعقد ساري المفعول",
    "sourceAr": "الحجوزات وتسليم الوحدات",
    "sourceEn": "Reservations and handover",
    "sourceFile": "lib/lease-reservation-lifecycle-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "14d42b6aac",
        "field": "subject",
        "text": "شكراً لتوقيعك — {v1} {v2} ساري الآن"
      },
      {
        "key": "96b0c7de9d",
        "field": "title",
        "text": "توقيعك وصل، والعقد ساري المفعول"
      },
      {
        "key": "118397c13a",
        "field": "intro",
        "text": "اكتمل رفع المستندات والشيكات بعد توقيعك على {v1}، ونسخته محفوظة في حسابك متى احتجتها."
      },
      {
        "key": "446ac53b26",
        "field": "button",
        "text": "متابعة الحجز"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "رقم العقد",
      "رقم الحجز",
      "العقار"
    ]
  },
  {
    "id": "lease-reservation-lifecycle-neon-5",
    "category": "booking",
    "nameAr": "إشعارات الحجز الإضافية",
    "nameEn": "Additional reservation notices",
    "sourceAr": "الحجوزات وتسليم الوحدات",
    "sourceEn": "Reservations and handover",
    "sourceFile": "lib/lease-reservation-lifecycle-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "fe7ec6631f",
        "field": "button",
        "text": "فتح الحجز"
      }
    ],
    "variables": {},
    "details": [
      "رقم الحجز"
    ]
  },
  {
    "id": "maintenance-deadlines-neon-1",
    "category": "finance",
    "nameAr": "تمديد مهلة سداد فاتورة الصيانة",
    "nameEn": "تمديد مهلة سداد فاتورة الصيانة رقم الفاتورة",
    "sourceAr": "مهل سداد الصيانة",
    "sourceEn": "Maintenance deadlines",
    "sourceFile": "lib/maintenance-deadlines-neon.ts",
    "recipientAr": "المستأجر",
    "tone": "maintenance",
    "phrases": [
      {
        "key": "c8b94fd3e9",
        "field": "subject",
        "text": "تمديد مهلة سداد فاتورة الصيانة {v1}"
      }
    ],
    "variables": {
      "v1": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "maintenance-payment-core-1",
    "category": "finance",
    "nameAr": "إلغاء طلب الصيانة",
    "nameEn": "أُلغي طلب الصيانة الرقم المرجعي",
    "sourceAr": "مدفوعات الصيانة",
    "sourceEn": "Maintenance payments",
    "sourceFile": "lib/maintenance-payment-core.ts",
    "recipientAr": "المستأجر",
    "tone": "maintenance",
    "phrases": [
      {
        "key": "9eaff7da32",
        "field": "subject",
        "text": "أُلغي طلب الصيانة {v1}"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "maintenance-payment-core-3",
    "category": "finance",
    "nameAr": "تأكيد سداد فاتورة الصيانة",
    "nameEn": "تم سداد فاتورة الصيانة رقم الفاتورة",
    "sourceAr": "مدفوعات الصيانة",
    "sourceEn": "Maintenance payments",
    "sourceFile": "lib/maintenance-payment-core.ts",
    "recipientAr": "المستأجر",
    "tone": "maintenance",
    "phrases": [
      {
        "key": "a25e4f20bc",
        "field": "subject",
        "text": "تم سداد فاتورة الصيانة {v1}"
      },
      {
        "key": "bdd3b6dea9",
        "field": "button",
        "text": "عرض إيصال الاستلام"
      }
    ],
    "variables": {
      "v1": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "maintenance-payment-links-1",
    "category": "finance",
    "nameAr": "رابط دفع فاتورة الصيانة",
    "nameEn": "Maintenance invoice payment link",
    "sourceAr": "روابط دفع الصيانة",
    "sourceEn": "Maintenance payment links",
    "sourceFile": "lib/maintenance-payment-links.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "invoice",
    "phrases": [
      {
        "key": "a7f6a25264",
        "field": "subject",
        "text": "رابط دفع فاتورة الصيانة {v2}"
      },
      {
        "key": "0207deb7f9",
        "field": "subject",
        "text": "تم اعتماد طلب الصيانة — فاتورة {v2}"
      },
      {
        "key": "0c80642dd0",
        "field": "subject",
        "text": "Payment link for maintenance invoice {v2}"
      },
      {
        "key": "f76c1c3a6e",
        "field": "subject",
        "text": "Maintenance request approved — invoice {v2}"
      },
      {
        "key": "147e79ab99",
        "field": "intro",
        "text": "نرسل إليكم فاتورة الصيانة الصادرة من {v3}. يرجى مراجعة تفاصيل الفاتورة وإتمام السداد قبل الموعد المحدد."
      },
      {
        "key": "07b9537faf",
        "field": "intro",
        "text": "تم اعتماد طلب الصيانة الخاص بكم. نرسل إليكم فاتورة الصيانة الصادرة من {v3}. يرجى مراجعة تفاصيل الفاتورة وإتمام السداد قبل الموعد المحدد."
      },
      {
        "key": "841239e9bd",
        "field": "intro",
        "text": "Please find below the maintenance invoice issued by {v3}. Please review the invoice and complete payment before the deadline."
      },
      {
        "key": "d9f8366a6b",
        "field": "intro",
        "text": "Your maintenance request has been approved. Please find below the maintenance invoice issued by {v3}. Please review the invoice and complete payment before the deadline."
      },
      {
        "key": "b45014f679",
        "field": "lines",
        "text": "ملاحظة الإدارة: «{v1}»"
      },
      {
        "key": "cc28c9d7da",
        "field": "lines",
        "text": "Management note: {v1}"
      },
      {
        "key": "a645e58017",
        "field": "button",
        "text": "ادفع الآن عبر الإنترنت"
      },
      {
        "key": "93cefc96dc",
        "field": "button",
        "text": "Pay online now"
      }
    ],
    "variables": {
      "v1": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      },
      "v2": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      },
      "v3": {
        "label": "جهة إصدار الفاتورة",
        "sample": "شركة بن حمود للتطوير"
      }
    },
    "details": []
  },
  {
    "id": "maintenance-payment-neon-1",
    "category": "finance",
    "nameAr": "دفعة بالبطاقة تحتاج إلى مراجعة",
    "nameEn": "دفعة بالبطاقة تحتاج إلى مراجعة",
    "sourceAr": "متابعة مدفوعات الصيانة",
    "sourceEn": "Maintenance payment review",
    "sourceFile": "lib/maintenance-payment-neon.ts",
    "recipientAr": "فريق العمل المختص",
    "tone": "alert",
    "phrases": [
      {
        "key": "1ca1c7e817",
        "field": "subject",
        "text": "دفعة بالبطاقة تحتاج إلى مراجعة — {v1}"
      },
      {
        "key": "46f68758bc",
        "field": "title",
        "text": "دفعة بالبطاقة تحتاج إلى مراجعة"
      },
      {
        "key": "bc254d7940",
        "field": "lines",
        "text": "وصل دفع بالبطاقة بقيمة {v2} للفاتورة {v1}، ويحتاج إلى مراجعة أو استرداد."
      }
    ],
    "variables": {
      "v1": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      },
      "v2": {
        "label": "المبلغ",
        "sample": "50.000 ر.ع"
      }
    },
    "details": []
  },
  {
    "id": "maintenance-payment-neon-2",
    "category": "finance",
    "nameAr": "مراجعة إيصال التحويل البنكي",
    "nameEn": "مراجعة إيصال التحويل — رقم الفاتورة",
    "sourceAr": "متابعة مدفوعات الصيانة",
    "sourceEn": "Maintenance payment review",
    "sourceFile": "lib/maintenance-payment-neon.ts",
    "recipientAr": "المستأجر",
    "tone": "maintenance",
    "phrases": [
      {
        "key": "453b7e6ae0",
        "field": "subject",
        "text": "مراجعة إيصال التحويل — {v1}"
      },
      {
        "key": "95be3be2b5",
        "field": "lines",
        "text": "آخر موعد للسداد: {v2} (بتوقيت عُمان)."
      }
    ],
    "variables": {
      "v1": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      },
      "v2": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": []
  },
  {
    "id": "maintenance-payment-neon-3",
    "category": "finance",
    "nameAr": "إشعار المالك باستلام تحويل بنكي",
    "nameEn": "Bank transfer notice to owner",
    "sourceAr": "متابعة مدفوعات الصيانة",
    "sourceEn": "Maintenance payment review",
    "sourceFile": "lib/maintenance-payment-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "invoice",
    "phrases": [
      {
        "key": "6cbe7a972c",
        "field": "button",
        "text": "فتح الطلب"
      }
    ],
    "variables": {},
    "details": []
  },
  {
    "id": "maintenance-payment-neon-4",
    "category": "finance",
    "nameAr": "إشعار المالية باستلام تحويل بنكي",
    "nameEn": "Bank transfer notice to finance",
    "sourceAr": "متابعة مدفوعات الصيانة",
    "sourceEn": "Maintenance payment review",
    "sourceFile": "lib/maintenance-payment-neon.ts",
    "recipientAr": "فريق العمل المختص",
    "tone": "invoice",
    "phrases": [
      {
        "key": "d4dcd41eaf",
        "field": "button",
        "text": "فتح المحاسبة"
      }
    ],
    "variables": {},
    "details": []
  },
  {
    "id": "owner-booking-invite-neon-1",
    "category": "booking",
    "nameAr": "دعوة لإكمال الحجز (1)",
    "nameEn": "Complete your  booking —",
    "sourceAr": "دعوات الحجز",
    "sourceEn": "Booking invitations",
    "sourceFile": "lib/owner-booking-invite-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "c4dde6c3aa",
        "field": "subject",
        "text": "دعوة لإكمال حجز {v1} — {v2}"
      },
      {
        "key": "cfb302386a",
        "field": "subject",
        "text": "Complete your {v1} booking — {v2}"
      },
      {
        "key": "7a778cc5af",
        "field": "title",
        "text": "أكمل حجزك على BHD R"
      },
      {
        "key": "2d6cc96f1f",
        "field": "title",
        "text": "Complete your booking on BHD R"
      },
      {
        "key": "84c899cf77",
        "field": "intro",
        "text": "دعوة من المؤجر لإكمال حجز «{v2}»: الموافقة على الشروط، دفع العربون، ورفع المستندات."
      },
      {
        "key": "9b66fa1956",
        "field": "intro",
        "text": "Your landlord invited you to complete “{v2}”: accept terms, pay the deposit, and upload documents."
      },
      {
        "key": "6a2d7c4d97",
        "field": "button",
        "text": "متابعة الحجز والدفع"
      },
      {
        "key": "aa561b6008",
        "field": "button",
        "text": "Continue booking & pay"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      }
    },
    "details": [
      "المرجع",
      "المستأجر"
    ]
  },
  {
    "id": "owner-booking-invite-neon-2",
    "category": "booking",
    "nameAr": "دعوة لإكمال الحجز (2)",
    "nameEn": "Complete your  booking —",
    "sourceAr": "دعوات الحجز",
    "sourceEn": "Booking invitations",
    "sourceFile": "lib/owner-booking-invite-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "c4dde6c3aa",
        "field": "subject",
        "text": "دعوة لإكمال حجز {v1} — {v2}"
      },
      {
        "key": "cfb302386a",
        "field": "subject",
        "text": "Complete your {v1} booking — {v2}"
      },
      {
        "key": "7a778cc5af",
        "field": "title",
        "text": "أكمل حجزك على BHD R"
      },
      {
        "key": "2d6cc96f1f",
        "field": "title",
        "text": "Complete your booking on BHD R"
      },
      {
        "key": "1eac8e8209",
        "field": "intro",
        "text": "تذكير بدعوة المؤجر لإكمال الحجز (مرجع {v3}): الموافقة على الشروط، دفع العربون، ورفع المستندات."
      },
      {
        "key": "e3ea180337",
        "field": "intro",
        "text": "Reminder to complete your landlord invite (ref {v3}): accept terms, pay the deposit, and upload documents."
      },
      {
        "key": "6a2d7c4d97",
        "field": "button",
        "text": "متابعة الحجز والدفع"
      },
      {
        "key": "aa561b6008",
        "field": "button",
        "text": "Continue booking & pay"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v3": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "المرجع",
      "المستأجر"
    ]
  },
  {
    "id": "owner-stay-cancel-neon-1",
    "category": "booking",
    "nameAr": "التواريخ المطلوبة غير متاحة",
    "nameEn": "التواريخ المطلوبة غير متاحة",
    "sourceAr": "إلغاء الإقامات",
    "sourceEn": "Stay cancellations",
    "sourceFile": "lib/owner-stay-cancel-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "1e85250f69",
        "field": "subject",
        "text": "عن طلب حجزك {v1} في {v2}"
      },
      {
        "key": "03cb6b7026",
        "field": "subject",
        "text": "إلغاء حجزك {v1} في {v2}"
      },
      {
        "key": "537f1ec3fb",
        "field": "title",
        "text": "التواريخ المطلوبة غير متاحة"
      },
      {
        "key": "9b0749ae43",
        "field": "title",
        "text": "تم إلغاء حجزك"
      },
      {
        "key": "5569e5e64d",
        "field": "intro",
        "text": "اعتذر المضيف عن قبول طلب حجزك في {v2}."
      },
      {
        "key": "8e7fb0d22b",
        "field": "intro",
        "text": "أُلغي حجزك في {v2}."
      },
      {
        "key": "5a115000d2",
        "field": "lines",
        "text": "يمكنكم الاطلاع على الإقامات الأخرى المتاحة واختيار الموعد المناسب لكم."
      },
      {
        "key": "4d62472d53",
        "field": "lines",
        "text": "يسعدنا أن نستضيفك في وقت يناسبك — تصفّح الإقامات المتاحة."
      },
      {
        "key": "25eb65b621",
        "field": "button",
        "text": "تصفّح أماكن أخرى"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "رقم الحجز",
      "تاريخ الوصول",
      "تاريخ المغادرة",
      "ملاحظة المضيف",
      "المبلغ"
    ]
  },
  {
    "id": "owner-stay-cancel-neon-2",
    "category": "booking",
    "nameAr": "طلب إرجاع مبلغ حجز ملغى",
    "nameEn": "طلب إرجاع مبلغ حجز ملغى",
    "sourceAr": "إلغاء الإقامات",
    "sourceEn": "Stay cancellations",
    "sourceFile": "lib/owner-stay-cancel-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [
      {
        "key": "2814a27afe",
        "field": "subject",
        "text": "طلب إرجاع مبلغ حجز {v1}"
      },
      {
        "key": "053d688b1e",
        "field": "title",
        "text": "طلب إرجاع مبلغ حجز ملغى"
      },
      {
        "key": "8ac94ee5a7",
        "field": "intro",
        "text": "أُلغي الحجز {v1} ويحتاج المحاسب إلى إرجاع المبلغ المدفوع للضيف."
      },
      {
        "key": "d095930b91",
        "field": "lines",
        "text": "افتح صفحة الحسابات ← أمانات التأمين لتسجيل التحويل."
      },
      {
        "key": "7a3c046c4e",
        "field": "button",
        "text": "فتح الحسابات"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "العقار",
      "المبلغ",
      "سبب الإلغاء"
    ]
  },
  {
    "id": "property-contracts-neon-1",
    "category": "contract",
    "nameAr": "عقد عقار بانتظار التوقيع",
    "nameEn": "بانتظار توقيعك",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "458c50ae28",
        "field": "subject",
        "text": "{v1} {v2} جاهز لتوقيعك"
      },
      {
        "key": "b9b141c073",
        "field": "title",
        "text": "{v1} بانتظار توقيعك"
      },
      {
        "key": "152912c857",
        "field": "intro",
        "text": "وقّع المالك {v1}، وبقي توقيعك ليصبح سارياً."
      },
      {
        "key": "e15fb3b5a4",
        "field": "lines",
        "text": "يرجى مراجعة جميع بنود العقد، ثم توقيعه إلكترونياً من حسابكم."
      },
      {
        "key": "fd6063b258",
        "field": "button",
        "text": "مراجعة العقد وتوقيعه"
      },
      {
        "key": "c36faff0d6",
        "field": "subject",
        "text": "{v1} {v2} أصبح سارياً"
      },
      {
        "key": "6559dcf904",
        "field": "title",
        "text": "{v1} موقّع وساري المفعول"
      },
      {
        "key": "3dd3f10bb0",
        "field": "intro",
        "text": "اكتملت التواقيع على {v1}، وهذه أبرز تفاصيله:"
      },
      {
        "key": "d3e0e9e165",
        "field": "button",
        "text": "عرض العقد"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "property-contracts-neon-2",
    "category": "contract",
    "nameAr": "إصدار مستند جديد للعقار",
    "nameEn": "صدر جديد على عقارك",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "874a2c8c79",
        "field": "subject",
        "text": "{v1} جديد {v2} — {v3}"
      },
      {
        "key": "846cbbfad1",
        "field": "subject",
        "text": "{v1} {v2} بانتظار اعتمادك"
      },
      {
        "key": "1dda10ee94",
        "field": "title",
        "text": "صدر {v1} جديد على عقارك"
      },
      {
        "key": "973ab4a9e9",
        "field": "title",
        "text": "{v1} ينتظر اعتمادك"
      },
      {
        "key": "e8f57e019c",
        "field": "intro",
        "text": "صدر {v1} مع {v3}{v4}."
      },
      {
        "key": "6f62d8bdcb",
        "field": "intro",
        "text": "أنشأ {v5} {v1} مع {v3}، ويحتاج اعتماد صاحب الصلاحية."
      },
      {
        "key": "9d2ff6f556",
        "field": "button",
        "text": "فتح العقد"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v3": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v4": {
        "label": "متغير 4",
        "sample": "تفاصيل"
      },
      "v5": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      }
    },
    "details": []
  },
  {
    "id": "property-contracts-neon-3",
    "category": "contract",
    "nameAr": "تم تأكيد حجزك",
    "nameEn": "تم تأكيد حجزك",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "94bc523f07",
        "field": "subject",
        "text": "تأكّد حجزك {v1} في {v2}"
      },
      {
        "key": "c8215c453a",
        "field": "title",
        "text": "تم تأكيد حجزك"
      },
      {
        "key": "27f93af1b2",
        "field": "intro",
        "text": "وافق المضيف على حجزك في {v2}."
      },
      {
        "key": "8ec12e5e9b",
        "field": "button",
        "text": "تفاصيل الحجز"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "رقم الحجز",
      "العقار",
      "العقد",
      "الوصول",
      "المغادرة",
      "الإجمالي"
    ]
  },
  {
    "id": "property-contracts-neon-4",
    "category": "contract",
    "nameAr": "اعتماد عقد العقار وسريانه",
    "nameEn": "معتمد وساري المفعول",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "ed8c01a12d",
        "field": "subject",
        "text": "اعتُمد {v1} {v2} وأصبح سارياً"
      },
      {
        "key": "b3e94bf5d3",
        "field": "title",
        "text": "{v1} معتمد وساري المفعول"
      },
      {
        "key": "67475f1279",
        "field": "intro",
        "text": "اعتمد {v3} {v1} ووقّعه، فأصبح سارياً."
      },
      {
        "key": "d3e0e9e165",
        "field": "button",
        "text": "عرض العقد"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v3": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      }
    },
    "details": [
      "رقم العقد",
      "العقار"
    ]
  },
  {
    "id": "property-contracts-neon-5",
    "category": "contract",
    "nameAr": "توقيع أحد أطراف عقد العقار",
    "nameEn": "توقيع الاسم وصل على",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "f66ed04106",
        "field": "subject",
        "text": "وقّع {v1} {v2} {v3} — بانتظار المستندات"
      },
      {
        "key": "884112e1a4",
        "field": "title",
        "text": "توقيع {v1} وصل على {v2}"
      },
      {
        "key": "511f59cb29",
        "field": "intro",
        "text": "وقّع {v1} {v2} إلكترونياً. الخطوة التالية رفع المستندات والشيكات ثم مراجعتكم."
      },
      {
        "key": "fe7ec6631f",
        "field": "button",
        "text": "فتح الحجز"
      }
    ],
    "variables": {
      "v1": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "طلب"
      },
      "v3": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "property-contracts-neon-6",
    "category": "contract",
    "nameAr": "توقيعك وصل — أكمل المستندات",
    "nameEn": "توقيعك وصل — أكمل المستندات",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "18a78deafd",
        "field": "subject",
        "text": "تم استلام توقيعك على {v1} {v2}"
      },
      {
        "key": "40271b8b21",
        "field": "title",
        "text": "توقيعك وصل — أكمل المستندات"
      },
      {
        "key": "abebc92ea7",
        "field": "intro",
        "text": "شكراً لتوقيعك. لإكمال {v1} ارفع المستندات والشيكات المطلوبة من صفحة الحجز، ثم أكّد الإرسال. يصل إشعار سريان العقد بعد ذلك."
      },
      {
        "key": "5df01e1b33",
        "field": "button",
        "text": "رفع المستندات"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "property-contracts-neon-7",
    "category": "contract",
    "nameAr": "اكتمال توقيعات عقد العقار",
    "nameEn": "اكتملت التواقيع على",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "contract",
    "phrases": [
      {
        "key": "f3fdfe82f1",
        "field": "subject",
        "text": "وقّع {v1} {v2} {v3} — العقد ساري الآن"
      },
      {
        "key": "3499ccc5cb",
        "field": "title",
        "text": "اكتملت التواقيع على {v2}"
      },
      {
        "key": "4793e95b23",
        "field": "intro",
        "text": "وقّع {v1} {v2} إلكترونياً، فاكتمل وأصبح سارياً{v4}."
      },
      {
        "key": "d3e0e9e165",
        "field": "button",
        "text": "عرض العقد"
      }
    ],
    "variables": {
      "v1": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "طلب"
      },
      "v3": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v4": {
        "label": "متغير 4",
        "sample": "تفاصيل"
      }
    },
    "details": []
  },
  {
    "id": "property-contracts-neon-8",
    "category": "contract",
    "nameAr": "توقيعك وصل، والعقد ساري المفعول",
    "nameEn": "توقيعك وصل، والعقد ساري المفعول",
    "sourceAr": "عقود العقارات",
    "sourceEn": "Property contracts",
    "sourceFile": "lib/property-contracts-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "contract",
    "phrases": [
      {
        "key": "14d42b6aac",
        "field": "subject",
        "text": "شكراً لتوقيعك — {v1} {v2} ساري الآن"
      },
      {
        "key": "96b0c7de9d",
        "field": "title",
        "text": "توقيعك وصل، والعقد ساري المفعول"
      },
      {
        "key": "0e733e4204",
        "field": "intro",
        "text": "اكتمل {v1} بتوقيعك، ونسخته محفوظة في حسابك متى احتجتها."
      },
      {
        "key": "d3e0e9e165",
        "field": "button",
        "text": "عرض العقد"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  },
  {
    "id": "public-lease-booking-neon-1",
    "category": "booking",
    "nameAr": "تم دفع عربون الحجز",
    "nameEn": "تم دفع عربون الحجز",
    "sourceAr": "حجز الإيجار والبيع",
    "sourceEn": "Lease and sale bookings",
    "sourceFile": "lib/public-lease-booking-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [
      {
        "key": "ff53b1ea93",
        "field": "subject",
        "text": "عربون مدفوع — حجز {v1} {v2}"
      },
      {
        "key": "4b0eaa92d0",
        "field": "title",
        "text": "تم دفع عربون الحجز"
      },
      {
        "key": "b0613e951f",
        "field": "intro",
        "text": "دفع {v3} عربون حجز {v1} برقم {v2}. العقار محجوز الآن — راجع الحجز وأكمل الخطوات التالية."
      },
      {
        "key": "fe7ec6631f",
        "field": "button",
        "text": "فتح الحجز"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v3": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      }
    },
    "details": [
      "رقم الحجز",
      "النوع"
    ]
  },
  {
    "id": "rent-collection-neon-1",
    "category": "finance",
    "nameAr": "تم استلام الدفعة بالكامل",
    "nameEn": "تم استلام الدفعة بالكامل",
    "sourceAr": "تحصيل الإيجار",
    "sourceEn": "Rent collection",
    "sourceFile": "lib/rent-collection-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "invoice",
    "phrases": [
      {
        "key": "63afff9494",
        "field": "subject",
        "text": "إيصال قبض: {v1} عن {v2} — {v3}"
      },
      {
        "key": "1e0faae4e1",
        "field": "title",
        "text": "تم استلام الدفعة بالكامل"
      },
      {
        "key": "a37384b752",
        "field": "title",
        "text": "تم تسجيل دفعة على حسابك"
      },
      {
        "key": "662288f03e",
        "field": "intro",
        "text": "نؤكد استلام دفعتكم وتسجيلها لدى إدارة العقار. يمكنكم تنزيل إيصال القبض من هذه الرسالة."
      },
      {
        "key": "8d1670f658",
        "field": "lines",
        "text": "تم سداد هذا البند بالكامل. يرجى الاحتفاظ بإيصال القبض للرجوع إليه عند الحاجة."
      },
      {
        "key": "b7cc0e4e46",
        "field": "lines",
        "text": "بقي جزء من المبلغ، وستجد فاتورة المطالبة بالمتبقي في كشف حسابك."
      },
      {
        "key": "325582f598",
        "field": "button",
        "text": "تحميل الإيصال"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      },
      "v3": {
        "label": "الرقم المرجعي",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "رقم الإيصال",
      "البند",
      "عن شهر",
      "المبلغ المستلم",
      "إجمالي المدفوع على البند",
      "المتبقي",
      "طريقة السداد",
      "تاريخ الاستلام"
    ]
  },
  {
    "id": "security-recovery-1",
    "category": "account",
    "nameAr": "استعادة الحساب المقفول",
    "nameEn": "Your BHD R account recovery code",
    "sourceAr": "استعادة الحساب",
    "sourceEn": "Account recovery",
    "sourceFile": "lib/security-recovery.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "alert",
    "phrases": [
      {
        "key": "d7a37318fa",
        "field": "subject",
        "text": "رمز التحقق لاستعادة حسابك — BHD R"
      },
      {
        "key": "76e07678ba",
        "field": "subject",
        "text": "Your BHD R account recovery code"
      },
      {
        "key": "ab2deb6ec1",
        "field": "title",
        "text": "استعادة الحساب المقفول"
      },
      {
        "key": "9556577567",
        "field": "title",
        "text": "Unlock your secured account"
      },
      {
        "key": "e8cf165366",
        "field": "intro",
        "text": "رمز التحقق بالبريد هو {v1}. ينتهي خلال 15 دقيقة."
      },
      {
        "key": "acd70f34b8",
        "field": "intro",
        "text": "Your email verification code is {v1}. It expires in 15 minutes."
      },
      {
        "key": "19eba295a3",
        "field": "lines",
        "text": "أدخل الرمز في صفحة استعادة الحماية. لا تشاركه مع أحد."
      },
      {
        "key": "84759d39c0",
        "field": "lines",
        "text": "قناة واتساب غير مفعّلة بعد؛ يكفي رمز البريد حالياً."
      },
      {
        "key": "c449b448a2",
        "field": "lines",
        "text": "سيصلك رمز واتساب منفصل إن كانت القناة مفعّلة."
      },
      {
        "key": "488aaa134a",
        "field": "lines",
        "text": "Enter the code on the security unlock page. Do not share it."
      },
      {
        "key": "c84a03627e",
        "field": "lines",
        "text": "WhatsApp is not enabled yet; the email code alone is enough for now."
      },
      {
        "key": "e0d990cbac",
        "field": "lines",
        "text": "A separate WhatsApp code is sent when that channel is enabled."
      },
      {
        "key": "9c421a0b7b",
        "field": "footnote",
        "text": "بعد التحقق يمكنك إعادة تعيين كلمة المرور عبر استعادة كلمة المرور."
      },
      {
        "key": "879f7d89a4",
        "field": "footnote",
        "text": "After verification you can reset your password via password recovery."
      }
    ],
    "variables": {
      "v1": {
        "label": "البريد الإلكتروني",
        "sample": "customer@example.com"
      }
    },
    "details": [
      "الرمز"
    ]
  },
  {
    "id": "site-admin-neon-1",
    "category": "account",
    "nameAr": "الترحيب بالاشتراك في باقة",
    "nameEn": "أهلاً بك في باقة «الاسم»",
    "sourceAr": "إدارة الموقع",
    "sourceEn": "Site administration",
    "sourceFile": "lib/site-admin-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "upgrade",
    "phrases": [
      {
        "key": "2f9c88347d",
        "field": "subject",
        "text": "باقة {v1} الآن: {v2}"
      },
      {
        "key": "0dae23f744",
        "field": "subject",
        "text": "تحديث على اشتراك {v1}"
      },
      {
        "key": "56abe53ef5",
        "field": "title",
        "text": "أهلاً بك في باقة «{v2}»"
      },
      {
        "key": "7352af6fd2",
        "field": "title",
        "text": "تحدّث اشتراك منشأتك"
      },
      {
        "key": "830cf217e8",
        "field": "intro",
        "text": "انتقلت منشأتك «{v1}» إلى باقة «{v2}» بمزاياها وحدودها الجديدة."
      },
      {
        "key": "80e113d4e7",
        "field": "intro",
        "text": "تحدّثت حالة اشتراك منشأتك «{v1}»."
      },
      {
        "key": "fbf91d1273",
        "field": "button",
        "text": "فتح لوحة التحكم"
      }
    ],
    "variables": {
      "v1": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      }
    },
    "details": [
      "الباقة السابقة",
      "الباقة الحالية",
      "حالة الاشتراك",
      "ينتهي في"
    ]
  },
  {
    "id": "site-admin-users-neon-1",
    "category": "account",
    "nameAr": "رابط إعادة ضبط كلمة المرور",
    "nameEn": "رابط إعادة ضبط كلمة المرور",
    "sourceAr": "إدارة المستخدمين",
    "sourceEn": "User administration",
    "sourceFile": "lib/site-admin-users-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "alert",
    "phrases": [
      {
        "key": "17155575c2",
        "field": "subject",
        "text": "إعادة ضبط كلمة مرور حسابك في BHD R"
      },
      {
        "key": "1e41241807",
        "field": "title",
        "text": "رابط إعادة ضبط كلمة المرور"
      },
      {
        "key": "98e50ee2e8",
        "field": "intro",
        "text": "طلب مسؤول الموقع إرسال رابط لإعادة ضبط كلمة مرور حساب «{v1}». الرابط صالح لمرة واحدة ولمدة 30 دقيقة."
      },
      {
        "key": "b9ceb1e346",
        "field": "button",
        "text": "تعيين كلمة مرور جديدة"
      }
    ],
    "variables": {
      "v1": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      }
    },
    "details": [
      "البريد"
    ]
  },
  {
    "id": "site-admin-users-neon-2",
    "category": "account",
    "nameAr": "ترحيب المستخدم الجديد بالباقة",
    "nameEn": "أهلاً بك في باقة «الاسم»",
    "sourceAr": "إدارة المستخدمين",
    "sourceEn": "User administration",
    "sourceFile": "lib/site-admin-users-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "upgrade",
    "phrases": [
      {
        "key": "2f9c88347d",
        "field": "subject",
        "text": "باقة {v1} الآن: {v2}"
      },
      {
        "key": "0dae23f744",
        "field": "subject",
        "text": "تحديث على اشتراك {v1}"
      },
      {
        "key": "56abe53ef5",
        "field": "title",
        "text": "أهلاً بك في باقة «{v2}»"
      },
      {
        "key": "7352af6fd2",
        "field": "title",
        "text": "تحدّث اشتراك منشأتك"
      },
      {
        "key": "61432f2f6f",
        "field": "intro",
        "text": "حدّث مسؤول الموقع باقة منشأتك «{v1}» إلى «{v2}»."
      },
      {
        "key": "c74997d7c3",
        "field": "intro",
        "text": "حدّث مسؤول الموقع حالة اشتراك منشأتك «{v1}»."
      },
      {
        "key": "fbf91d1273",
        "field": "button",
        "text": "فتح لوحة التحكم"
      }
    ],
    "variables": {
      "v1": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      }
    },
    "details": [
      "الباقة السابقة",
      "الباقة الحالية",
      "حالة الاشتراك",
      "ينتهي في",
      "ملاحظة"
    ]
  },
  {
    "id": "stay-checkin-neon-1",
    "category": "booking",
    "nameAr": "تذكير الدخول والخروج",
    "nameEn": "Check-in and check-out reminder",
    "sourceAr": "الدخول والخروج للإقامات",
    "sourceEn": "Stay check-in",
    "sourceFile": "lib/stay-checkin-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [],
    "variables": {},
    "details": [
      "المرجع",
      "العقار",
      "الوحدة",
      "الوصول",
      "المغادرة"
    ]
  },
  {
    "id": "stay-deposit-claims-neon-1",
    "category": "finance",
    "nameAr": "بلاغ: لم يصل مبلغ التأمين المحوَّل",
    "nameEn": "بلاغ: لم يصل مبلغ التأمين المحوَّل",
    "sourceAr": "مطالبات التأمين",
    "sourceEn": "Deposit claims",
    "sourceFile": "lib/stay-deposit-claims-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [
      {
        "key": "1fd2b48bb5",
        "field": "subject",
        "text": "بلاغ ضيف: لم يصل مبلغ التأمين — {v1}"
      },
      {
        "key": "6599a5db3f",
        "field": "title",
        "text": "بلاغ: لم يصل مبلغ التأمين المحوَّل"
      },
      {
        "key": "d83bea07e1",
        "field": "intro",
        "text": "أبلغ الضيف أن تحويل استرداد التأمين للحجز {v1} لم يصله. المطلوب تحقق المحاسب ثم قبول البلاغ لإعادة التحويل، أو رفضه إن تبيّن أن المبلغ وصل."
      },
      {
        "key": "f329a8bd55",
        "field": "lines",
        "text": "افتح أمانات التأمين في الحسابات للتحقق من إيصال التحويل والمعاملة."
      },
      {
        "key": "b946f56a90",
        "field": "lines",
        "text": "إن تأكد عدم الوصول: اقبل البلاغ مع ملاحظة — يُلغى التحويل الأخير ويعود للمحاسب للتحويل مجدداً."
      },
      {
        "key": "317c3823c1",
        "field": "lines",
        "text": "إن تأكد وصول المبلغ: ارفض البلاغ مع ملاحظة توضح ذلك للضيف."
      },
      {
        "key": "1953ebab76",
        "field": "button",
        "text": "فتح أمانات التأمين"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "الحجز",
      "المبلغ",
      "ملاحظة الضيف"
    ]
  },
  {
    "id": "team-neon-1",
    "category": "team",
    "nameAr": "دعوة للانضمام إلى الفريق",
    "nameEn": "أنت مدعو لفريق",
    "sourceAr": "إدارة الفريق",
    "sourceEn": "Team management",
    "sourceFile": "lib/team-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "team",
    "phrases": [
      {
        "key": "560bc26be6",
        "field": "title",
        "text": "أنت مدعو لفريق {v1}"
      },
      {
        "key": "64577840b2",
        "field": "intro",
        "text": "دعاكم {v2} للانضمام إلى فريق «{v1}» على منصة BHD R بصفة {v3}."
      },
      {
        "key": "0249416c8c",
        "field": "lines",
        "text": "إن لم يكن لديك حساب بعد، اضغط الزر أدناه وسجّل أو فعّل حسابك بنفس هذا البريد، ثم ستظهر لك أعمال الفريق حسب صلاحياتك."
      },
      {
        "key": "8660224f94",
        "field": "lines",
        "text": "إن كان حسابك في BHD ببريد آخر، اطلب من مدير الفريق إضافتك بذلك البريد."
      },
      {
        "key": "e79847b671",
        "field": "lines",
        "text": "{v2} has invited you to join the “{v1}” team on BHD R as {v3}."
      },
      {
        "key": "ad9541418d",
        "field": "lines",
        "text": "Use the button below to sign in or activate your account with this same email ({v4}). Your team workspace opens right away."
      },
      {
        "key": "576c3ea685",
        "field": "lines",
        "text": "If your BHD account uses a different email, ask your team admin to invite that address instead."
      },
      {
        "key": "1dd571d0a8",
        "field": "button",
        "text": "تفعيل الحساب والدخول · Activate & sign in"
      },
      {
        "key": "e3ddcaf1c4",
        "field": "footnote",
        "text": "وصلت هذه الدعوة لأن أحد مديري الفريق أضاف بريدك في BHD R. · You received this because a team admin added your email in BHD R."
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "تفاصيل"
      },
      "v4": {
        "label": "البريد الإلكتروني",
        "sample": "customer@example.com"
      }
    },
    "details": [
      "الفريق / Team",
      "الدور / Role",
      "البريد / Email"
    ]
  },
  {
    "id": "tenant-charges-neon-1",
    "category": "finance",
    "nameAr": "مطالبة مالية جديدة",
    "nameEn": "مطالبة مالية جديدة",
    "sourceAr": "مطالبات المستأجر",
    "sourceEn": "Tenant charges",
    "sourceFile": "lib/tenant-charges-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "invoice",
    "phrases": [
      {
        "key": "4cc7f52074",
        "field": "subject",
        "text": "مطالبة جديدة: {v1} — {v2}"
      },
      {
        "key": "481ed94d9d",
        "field": "title",
        "text": "مطالبة مالية جديدة"
      },
      {
        "key": "33783fb634",
        "field": "intro",
        "text": "أصدرت إدارة العقار مطالبة جديدة على عقد إيجارك، وهذه تفاصيلها:"
      },
      {
        "key": "7f784bdd7c",
        "field": "lines",
        "text": "يمكنكم مراجعة تفاصيل المطالبة في كشف الحساب. يرجى السداد قبل تاريخ الاستحقاق."
      },
      {
        "key": "ee9e53506f",
        "field": "button",
        "text": "فتح كشف الحساب"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      }
    },
    "details": [
      "رقم الفاتورة",
      "النوع",
      "البيان",
      "المبلغ",
      "تاريخ الاستحقاق"
    ]
  },
  {
    "id": "tenant-charges-neon-2",
    "category": "finance",
    "nameAr": "تم سداد الفاتورة بالكامل",
    "nameEn": "تم سداد الفاتورة بالكامل",
    "sourceAr": "مطالبات المستأجر",
    "sourceEn": "Tenant charges",
    "sourceFile": "lib/tenant-charges-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "invoice",
    "phrases": [
      {
        "key": "40c8046d3c",
        "field": "subject",
        "text": "استلمنا دفعتك — {v1}"
      },
      {
        "key": "72302afaf0",
        "field": "title",
        "text": "تم سداد الفاتورة بالكامل"
      },
      {
        "key": "a37384b752",
        "field": "title",
        "text": "تم تسجيل دفعة على حسابك"
      },
      {
        "key": "0fda3ae47b",
        "field": "intro",
        "text": "سُجّلت دفعتك في حسابك لدى إدارة العقار."
      },
      {
        "key": "523554c135",
        "field": "lines",
        "text": "تم سداد هذه الفاتورة بالكامل. شكراً لالتزامكم بالسداد."
      },
      {
        "key": "78c471f1ca",
        "field": "lines",
        "text": "يرجى سداد المبلغ المتبقي الموضح في تفاصيل الفاتورة."
      },
      {
        "key": "ee9e53506f",
        "field": "button",
        "text": "فتح كشف الحساب"
      }
    ],
    "variables": {
      "v1": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      }
    },
    "details": [
      "رقم الفاتورة",
      "إجمالي ما سُدد",
      "المتبقي",
      "طريقة السداد"
    ]
  },
  {
    "id": "tenant-requests-neon-2",
    "category": "maintenance",
    "nameAr": "طلب جديد من المستأجر",
    "nameEn": "جديد وصلك من المستأجر",
    "sourceAr": "طلبات المستأجر",
    "sourceEn": "Tenant requests",
    "sourceFile": "lib/tenant-requests-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "alert",
    "phrases": [
      {
        "key": "dfd3d5076e",
        "field": "subject",
        "text": "{v1}{v2} جديد من المستأجر: {v3} ({v4})"
      },
      {
        "key": "84e9200f1b",
        "field": "title",
        "text": "{v2} جديد وصلك من المستأجر"
      },
      {
        "key": "afe17d5061",
        "field": "lines",
        "text": "أرسل المستأجر {v5} {v2}اً جديداً: {v3}."
      },
      {
        "key": "d29db5b94b",
        "field": "lines",
        "text": "أرسل المستأجر {v2}اً جديداً: {v3}."
      },
      {
        "key": "91bad778e4",
        "field": "lines",
        "text": "وصفه المستأجر بأنه مستعجل: {v6}. تحقّق من صحة الحالة."
      },
      {
        "key": "fe73838995",
        "field": "lines",
        "text": "الموضوع: {v7}"
      },
      {
        "key": "19bdf59bf9",
        "field": "lines",
        "text": "الموظف المعني: {v8}"
      },
      {
        "key": "cad70ef8c2",
        "field": "lines",
        "text": "الشيك رقم {v9} المستحق في {v10}."
      },
      {
        "key": "162b570c3b",
        "field": "lines",
        "text": "التاريخ المقترح: {v11}"
      },
      {
        "key": "e810c71702",
        "field": "lines",
        "text": "أرفق {v12} صورة."
      },
      {
        "key": "776fa5255e",
        "field": "lines",
        "text": "أرفق {v13} ملف إضافي."
      },
      {
        "key": "4e327228c9",
        "field": "lines",
        "text": "افتحه في BHD R للرد عليه."
      },
      {
        "key": "fdb1b9aaa1",
        "field": "button",
        "text": "فتح بلاغات الصيانة"
      },
      {
        "key": "3e21a38895",
        "field": "button",
        "text": "فتح طلبات وبلاغات المستأجرين"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "تفاصيل"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "طلب"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "تفاصيل"
      },
      "v4": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v5": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v6": {
        "label": "متغير 6",
        "sample": "تفاصيل"
      },
      "v7": {
        "label": "متغير 7",
        "sample": "تفاصيل"
      },
      "v8": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v9": {
        "label": "الرقم المرجعي",
        "sample": "تفاصيل"
      },
      "v10": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      },
      "v11": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      },
      "v12": {
        "label": "متغير 12",
        "sample": "تفاصيل"
      },
      "v13": {
        "label": "متغير 13",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "رقم الطلب",
      "النوع",
      "التصنيف",
      "المستأجر",
      "الأولوية"
    ]
  },
  {
    "id": "tenant-requests-neon-3",
    "category": "maintenance",
    "nameAr": "تأكيد استلام طلب المستأجر",
    "nameEn": "تم استلام طلب جديد",
    "sourceAr": "طلبات المستأجر",
    "sourceEn": "Tenant requests",
    "sourceFile": "lib/tenant-requests-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "request",
    "phrases": [
      {
        "key": "4fd4368cd4",
        "field": "subject",
        "text": "استلمنا {v1}ك {v2}: {v3}"
      },
      {
        "key": "8c8e1c075c",
        "field": "title",
        "text": "تم استلام {v1}ك"
      },
      {
        "key": "c382a4b2a8",
        "field": "lines",
        "text": "تم استلام {v1}ك وإحالته إلى المسؤولين عن العقار. سنرسل إليكم إشعاراً عند كل تحديث."
      },
      {
        "key": "3766d91760",
        "field": "lines",
        "text": "عدد الصور المرفقة: {v4}."
      },
      {
        "key": "ce16d7684c",
        "field": "button",
        "text": "متابعة طلباتي"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "تفاصيل"
      },
      "v4": {
        "label": "متغير 4",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "رقم المرجع",
      "النوع",
      "الموضوع",
      "الحالة"
    ]
  },
  {
    "id": "tenant-requests-neon-4",
    "category": "maintenance",
    "nameAr": "سحب المستأجر لطلبه",
    "nameEn": "سحب المستأجر طلبه الرقم المرجعي",
    "sourceAr": "طلبات المستأجر",
    "sourceEn": "Tenant requests",
    "sourceFile": "lib/tenant-requests-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "request",
    "phrases": [
      {
        "key": "4f6da87d77",
        "field": "subject",
        "text": "سحب المستأجر طلبه {v1}"
      },
      {
        "key": "13a89ff76c",
        "field": "subject",
        "text": "رد جديد من المستأجر على الطلب {v1}"
      },
      {
        "key": "bb3bed5b2c",
        "field": "lines",
        "text": "سحب المستأجر {v2} طلبه ({v3})."
      },
      {
        "key": "b20cb1b5ad",
        "field": "lines",
        "text": "أضاف المستأجر {v2} رداً على الطلب ({v3})."
      },
      {
        "key": "fdb1b9aaa1",
        "field": "button",
        "text": "فتح بلاغات الصيانة"
      },
      {
        "key": "3794e00c99",
        "field": "button",
        "text": "فتح طلبات المستأجرين"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "تفاصيل"
      },
      "v4": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      }
    },
    "details": [
      "رقم الطلب",
      "المستأجر"
    ]
  },
  {
    "id": "tenant-requests-neon-5",
    "category": "maintenance",
    "nameAr": "فاتورة صيانة مطلوبة من المستأجر",
    "nameEn": "فاتورة صيانة مطلوبة من المستأجر",
    "sourceAr": "طلبات المستأجر",
    "sourceEn": "Tenant requests",
    "sourceFile": "lib/tenant-requests-neon.ts",
    "recipientAr": "فريق العمل المختص",
    "tone": "invoice",
    "phrases": [
      {
        "key": "798a39379f",
        "field": "subject",
        "text": "مطلوب الدفع من المستأجر — فاتورة الصيانة {v1}"
      },
      {
        "key": "80d8365a5d",
        "field": "title",
        "text": "فاتورة صيانة مطلوبة من المستأجر"
      },
      {
        "key": "9a0de5cf83",
        "field": "lines",
        "text": "صدرت فاتورة الصيانة {v1} للطلب {v2} بقيمة {v3}، والمطلوب دفعها من قبل المستأجر."
      },
      {
        "key": "766689c51e",
        "field": "lines",
        "text": "آخر موعد للسداد {v4} (بتوقيت عُمان)."
      },
      {
        "key": "d4dcd41eaf",
        "field": "button",
        "text": "فتح المحاسبة"
      }
    ],
    "variables": {
      "v1": {
        "label": "رقم الفاتورة",
        "sample": "INV-2026-000001"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v3": {
        "label": "المبلغ",
        "sample": "50.000 ر.ع"
      },
      "v4": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": []
  },
  {
    "id": "tenant-requests-neon-6",
    "category": "maintenance",
    "nameAr": "تم إنجاز أعمال الصيانة",
    "nameEn": "تم إنجاز أعمال الصيانة",
    "sourceAr": "طلبات المستأجر",
    "sourceEn": "Tenant requests",
    "sourceFile": "lib/tenant-requests-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "maintenance",
    "phrases": [
      {
        "key": "124c261613",
        "field": "subject",
        "text": "تم إصلاح المشكلة — طلبك {v1}"
      },
      {
        "key": "7bbd43cf14",
        "field": "subject",
        "text": "تحديث على طلبك {v1}: {v2}"
      },
      {
        "key": "dc0c76e5ff",
        "field": "title",
        "text": "تم إنجاز أعمال الصيانة"
      },
      {
        "key": "cd94140f73",
        "field": "title",
        "text": "تحديث على طلبك"
      },
      {
        "key": "a7db375fe0",
        "field": "lines",
        "text": "أنهى فريق الصيانة العمل، وأرفق صورة بعد الإصلاح وصورة سيلفي لمن أنجزه؛ تجدها في صفحة طلباتك."
      },
      {
        "key": "9c0f8a6b6c",
        "field": "lines",
        "text": "ملاحظة الإدارة: «{v3}»"
      },
      {
        "key": "b94bbff64a",
        "field": "button",
        "text": "فتح طلباتي"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "متغير 2",
        "sample": "تفاصيل"
      },
      "v3": {
        "label": "الملاحظة أو السبب",
        "sample": "يرجى مراجعة التفاصيل."
      }
    },
    "details": [
      "رقم المرجع",
      "النوع",
      "الحالة",
      "أنجز العمل",
      "تكلفة الصيانة"
    ]
  },
  {
    "id": "tenant-requests-neon-7",
    "category": "maintenance",
    "nameAr": "أرسل المستأجر مقطع فيديو يوضّح المشكلة",
    "nameEn": "أرسل المستأجر مقطع فيديو يوضّح المشكلة",
    "sourceAr": "طلبات المستأجر",
    "sourceEn": "Tenant requests",
    "sourceFile": "lib/tenant-requests-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "request",
    "phrases": [
      {
        "key": "9e601e8090",
        "field": "subject",
        "text": "{v1} على الطلب {v2}"
      },
      {
        "key": "108df37c32",
        "field": "title",
        "text": "أرسل المستأجر مقطع فيديو يوضّح المشكلة"
      },
      {
        "key": "bb840db604",
        "field": "title",
        "text": "أرسل المستأجر صورة إضافية"
      },
      {
        "key": "f0603fa15d",
        "field": "lines",
        "text": "يرجى فتح الطلب للاطلاع على المرفقات الجديدة."
      },
      {
        "key": "6cbe7a972c",
        "field": "button",
        "text": "فتح الطلب"
      }
    ],
    "variables": {
      "v1": {
        "label": "متغير 1",
        "sample": "طلب"
      },
      "v2": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": [
      "رقم الطلب",
      "المستأجر"
    ]
  },
  {
    "id": "verification-neon-1",
    "category": "account",
    "nameAr": "نتيجة توثيق الحساب",
    "nameEn": "Account verification result",
    "sourceAr": "توثيق الحساب",
    "sourceEn": "Account verification",
    "sourceFile": "lib/verification-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "general",
    "phrases": [
      {
        "key": "fdad5ff8af",
        "field": "button",
        "text": "فتح حسابي"
      }
    ],
    "variables": {},
    "details": [
      "رقم الطلب",
      "النوع",
      "الرسوم"
    ]
  },
  {
    "id": "viewing-requests-neon-1",
    "category": "viewing",
    "nameAr": "طلب معاينة جديد",
    "nameEn": "طلب معاينة جديد",
    "sourceAr": "طلبات المعاينة",
    "sourceEn": "Viewing requests",
    "sourceFile": "lib/viewing-requests-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [
      {
        "key": "9c808ae611",
        "field": "subject",
        "text": "طلب معاينة جديد — {v1}"
      },
      {
        "key": "a0d1fe9c79",
        "field": "title",
        "text": "طلب معاينة جديد"
      },
      {
        "key": "da13620355",
        "field": "intro",
        "text": "{v2} طلب معاينة الوحدة {v3} في {v4}."
      },
      {
        "key": "d2f43f3621",
        "field": "intro",
        "text": "وصل طلب معاينة للوحدة {v3} في {v4}."
      },
      {
        "key": "98e438706f",
        "field": "button",
        "text": "فتح طلب المعاينة"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v3": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v4": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "المرجع",
      "العقار",
      "الوحدة"
    ]
  },
  {
    "id": "viewing-requests-neon-2",
    "category": "viewing",
    "nameAr": "استلمنا طلب المعاينة",
    "nameEn": "استلمنا طلب المعاينة",
    "sourceAr": "طلبات المعاينة",
    "sourceEn": "Viewing requests",
    "sourceFile": "lib/viewing-requests-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "2ad6c52004",
        "field": "subject",
        "text": "استلمنا طلب المعاينة — {v1} · Viewing request received"
      },
      {
        "key": "de1cc571ee",
        "field": "title",
        "text": "استلمنا طلب المعاينة · Viewing request received"
      },
      {
        "key": "b19ebc6b84",
        "field": "intro",
        "text": "وصل طلبك لمعاينة الوحدة {v2} في {v3}. سنخطرك عند اعتماد الموعد مع بيانات الدخول والموقع."
      },
      {
        "key": "6154bc5d9f",
        "field": "lines",
        "text": "We received your request to view unit {v2} at {v3}. We will notify you when the appointment is confirmed, with access details and directions."
      },
      {
        "key": "24dfeb9aa3",
        "field": "button",
        "text": "حجوزاتي · My bookings"
      },
      {
        "key": "9e97240b4d",
        "field": "footnote",
        "text": "أُرسلت لأنك قدّمت طلب معاينة. · Sent because you submitted a viewing request."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v3": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "المرجع / Ref",
      "العقار / Property",
      "الوحدة / Unit"
    ]
  },
  {
    "id": "viewing-requests-neon-3",
    "category": "viewing",
    "nameAr": "تمت الموافقة على موعد المعاينة",
    "nameEn": "تمت الموافقة على موعد المعاينة",
    "sourceAr": "طلبات المعاينة",
    "sourceEn": "Viewing requests",
    "sourceFile": "lib/viewing-requests-neon.ts",
    "recipientAr": "أطراف العملية",
    "tone": "booking",
    "phrases": [
      {
        "key": "f94048472a",
        "field": "subject",
        "text": "موافقة المعاينة — {v1} · Viewing confirmed"
      },
      {
        "key": "37c73c632e",
        "field": "title",
        "text": "تمت الموافقة على موعد المعاينة · Viewing confirmed"
      },
      {
        "key": "c67d6b6639",
        "field": "intro",
        "text": "وافق المالك على معاينة الوحدة {v2} في {v3}. احفظ بطاقة الزيارة وبيانات الدخول أدناه، واتصل بالحارس عند الحاجة، واستخدم رابط الخريطة للوصول."
      },
      {
        "key": "1fac8aaefa",
        "field": "lines",
        "text": "Your viewing of unit {v2} at {v3} is confirmed. Keep the visit pass ready, call the guard if needed, and use the map link to reach the property."
      },
      {
        "key": "194c835c6f",
        "field": "button",
        "text": "بطاقة المعاينة والباركود · Visit pass"
      },
      {
        "key": "8a9924a6ec",
        "field": "footnote",
        "text": "أُرسلت لأن موعد معاينتك اعتُمد. · Sent because your viewing appointment was confirmed."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v3": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "المرجع / Ref",
      "الموعد / When",
      "اسم المستخدم / Username",
      "الرقم السري / PIN",
      "الحارس / Guard",
      "هاتف الحارس / Guard phone",
      "الموقع / Location",
      "خريطة الوصول / Map",
      "ملاحظة / Note"
    ]
  },
  {
    "id": "viewing-requests-neon-4",
    "category": "viewing",
    "nameAr": "زائر معاينة في الطريق",
    "nameEn": "زائر معاينة في الطريق",
    "sourceAr": "طلبات المعاينة",
    "sourceEn": "Viewing requests",
    "sourceFile": "lib/viewing-requests-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "team",
    "phrases": [
      {
        "key": "9172ac9278",
        "field": "subject",
        "text": "معاينة قادمة — {v1} · Upcoming viewing"
      },
      {
        "key": "5523f0bfa0",
        "field": "title",
        "text": "زائر معاينة في الطريق · A viewing guest is coming"
      },
      {
        "key": "d0824da4c1",
        "field": "intro",
        "text": "{v2} سيزور الوحدة {v3} في {v4}. عند الوصول: امسح الباركود من بوابة المسح، أو أدخل اسم المستخدم والرقم السري يدوياً."
      },
      {
        "key": "27ac45d8c2",
        "field": "lines",
        "text": "{v2} will visit unit {v3} at {v4}. On arrival: scan the visit-pass barcode at the gate, or enter the username and PIN manually."
      },
      {
        "key": "3da0dda569",
        "field": "button",
        "text": "فتح بوابة المسح · Open scan gate"
      },
      {
        "key": "f35e0a0f6f",
        "field": "footnote",
        "text": "أُرسلت لأنك مسؤول المعاينة لهذا العقار. · Sent because you are the viewing contact for this property."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v3": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v4": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      }
    },
    "details": [
      "المرجع / Ref",
      "الزائر / Guest",
      "الموعد / When",
      "اسم المستخدم / Username",
      "الرقم السري / PIN"
    ]
  },
  {
    "id": "viewing-requests-neon-5",
    "category": "viewing",
    "nameAr": "قرار العميل بعد المعاينة",
    "nameEn": "قرار العميل بعد المعاينة",
    "sourceAr": "طلبات المعاينة",
    "sourceEn": "Viewing requests",
    "sourceFile": "lib/viewing-requests-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "listing",
    "phrases": [
      {
        "key": "8e6ed0e8c0",
        "field": "subject",
        "text": "قرار المعاينة — {v1}"
      },
      {
        "key": "1def8cb8f4",
        "field": "title",
        "text": "قرار العميل بعد المعاينة · Guest decision after viewing"
      },
      {
        "key": "ad13db440b",
        "field": "intro",
        "text": "{v2} سجّل قراره لمعاينة الوحدة {v3} في {v4}: {v5}."
      },
      {
        "key": "95e5c11f2e",
        "field": "lines",
        "text": "{v2} recorded a decision for unit {v3} at {v4}: {v5}."
      },
      {
        "key": "17978d1bb4",
        "field": "button",
        "text": "فتح طلب المعاينة · Open viewing"
      },
      {
        "key": "85757b9cb1",
        "field": "footnote",
        "text": "أُرسلت لأن العميل سجّل قراره من بطاقة المعاينة بعد الوصول. · Sent because the guest recorded a decision from the viewing pass after check-in."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v3": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v4": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v5": {
        "label": "متغير 5",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "المرجع / Ref",
      "القرار / Decision",
      "ملاحظة العميل / Guest note"
    ]
  },
  {
    "id": "viewing-requests-neon-6",
    "category": "viewing",
    "nameAr": "طلب تغيير موعد المعاينة",
    "nameEn": "طلب تغيير موعد المعاينة",
    "sourceAr": "طلبات المعاينة",
    "sourceEn": "Viewing requests",
    "sourceFile": "lib/viewing-requests-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [
      {
        "key": "6eb9d43d91",
        "field": "subject",
        "text": "طلب تغيير موعد معاينة — {v1}"
      },
      {
        "key": "43a1ee9164",
        "field": "title",
        "text": "طلب تغيير موعد المعاينة · Reschedule requested"
      },
      {
        "key": "1c81467dc6",
        "field": "intro",
        "text": "{v2} يطلب نقل معاينة الوحدة {v3} في {v4} إلى {v5}."
      },
      {
        "key": "1521761c8c",
        "field": "lines",
        "text": "{v2} asked to move the viewing of unit {v3} at {v4} to {v5}."
      },
      {
        "key": "17978d1bb4",
        "field": "button",
        "text": "فتح طلب المعاينة · Open viewing"
      },
      {
        "key": "69e33623cc",
        "field": "footnote",
        "text": "أُرسلت لأن العميل طلب تغيير موعد المعاينة من بطاقة الزيارة. · Sent because the guest requested a new viewing time from the visit pass."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v3": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v4": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v5": {
        "label": "التاريخ أو الموعد",
        "sample": "2026-12-28"
      }
    },
    "details": [
      "المرجع / Ref",
      "الموعد المقترح / Proposed",
      "ملاحظة / Note"
    ]
  },
  {
    "id": "viewing-requests-neon-7",
    "category": "viewing",
    "nameAr": "العميل لن يحضر",
    "nameEn": "العميل لن يحضر",
    "sourceAr": "طلبات المعاينة",
    "sourceEn": "Viewing requests",
    "sourceFile": "lib/viewing-requests-neon.ts",
    "recipientAr": "المالك أو إدارة العقار",
    "tone": "booking",
    "phrases": [
      {
        "key": "7d8c97277e",
        "field": "subject",
        "text": "عدم حضور معاينة — {v1}"
      },
      {
        "key": "94ea20f609",
        "field": "subject",
        "text": "إلغاء معاينة — {v1}"
      },
      {
        "key": "4fd14873be",
        "field": "title",
        "text": "العميل لن يحضر · Guest will not attend"
      },
      {
        "key": "5af28354c7",
        "field": "title",
        "text": "أُلغي موعد المعاينة · Viewing cancelled"
      },
      {
        "key": "434659d7f7",
        "field": "intro",
        "text": "{v2} {v3} معاينة الوحدة {v4} في {v5}."
      },
      {
        "key": "bc6be3de7a",
        "field": "lines",
        "text": "{v2} {v6} the viewing of unit {v4} at {v5}."
      },
      {
        "key": "ff7f944271",
        "field": "button",
        "text": "فتح الطلب · Open request"
      },
      {
        "key": "94c4757546",
        "field": "footnote",
        "text": "أُرسلت لأن العميل حدّث الموعد من بطاقة الزيارة. · Sent because the guest updated the appointment from the visit pass."
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      },
      "v2": {
        "label": "الاسم",
        "sample": "عبد الحميد الرواحي"
      },
      "v3": {
        "label": "متغير 3",
        "sample": "تفاصيل"
      },
      "v4": {
        "label": "العقار أو الوحدة",
        "sample": "U-01"
      },
      "v5": {
        "label": "العقار أو الوحدة",
        "sample": "مبنى النور"
      },
      "v6": {
        "label": "متغير 6",
        "sample": "تفاصيل"
      }
    },
    "details": [
      "المرجع / Ref",
      "الزائر / Guest",
      "ملاحظة / Note"
    ]
  },
  {
    "id": "work-task-neon-1",
    "category": "team",
    "nameAr": "أُضيفت إلى مهمة في فريقك",
    "nameEn": "أُضيفت إلى مهمة في فريقك",
    "sourceAr": "مهام الفريق",
    "sourceEn": "Team tasks",
    "sourceFile": "lib/work-task-neon.ts",
    "recipientAr": "المستلم المحدد في العملية",
    "tone": "team",
    "phrases": [
      {
        "key": "03694b1c6d",
        "field": "subject",
        "text": "مهمة {v1} · Task {v1}"
      },
      {
        "key": "545f1d1833",
        "field": "title",
        "text": "أُضيفت إلى مهمة في فريقك"
      },
      {
        "key": "f2b14999db",
        "field": "intro",
        "text": "أُضيفتَ إلى مهمة {v1} في BHD R."
      },
      {
        "key": "518eee11ed",
        "field": "lines",
        "text": "You were added to task {v1} on BHD R."
      },
      {
        "key": "83e16d789d",
        "field": "button",
        "text": "فتح المهمة · Open task"
      }
    ],
    "variables": {
      "v1": {
        "label": "الرقم المرجعي",
        "sample": "CTR-2026-000001"
      }
    },
    "details": []
  }
];
