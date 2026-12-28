/** Shared bilingual labels for task event types (safe for client + server). */

export const TASK_EVENT_LABEL: Record<string, { ar: string; en: string }> = {
  'task.created': { ar: 'أُنشئت المهمة', en: 'Task opened' },
  'task.reply': { ar: 'رد', en: 'Reply' },
  'task.status': { ar: 'تغيير الحالة', en: 'Status change' },
  'task.reassigned': { ar: 'تحويل', en: 'Reassigned' },
  'task.legal': { ar: 'فُتحت قضية', en: 'Legal case opened' },
  'task.roster': { ar: 'أُضيف متابع', en: 'Follower added' },
  'task.link': { ar: 'رُبطت المهمة', en: 'Task linked' },
  'task.file': { ar: 'مرفق', en: 'File' },
  'task.tags': { ar: 'تحديث الوسوم', en: 'Tags updated' },
  'task.dates': { ar: 'تحديث التواريخ', en: 'Dates updated' },
  'task.priority': { ar: 'تحديث الأولوية', en: 'Priority updated' },
  'task.reopen': { ar: 'إعادة فتح / متابعة', en: 'Reopened / follow-up' },
  'task.flow.created': { ar: 'سُجّلت المهمة في سير العمل', en: 'Task entered the workflow' },
  'task.flow.publish': { ar: 'إرسال للاعتماد', en: 'Sent for approval' },
  'task.flow.approve': { ar: 'اعتماد المهمة', en: 'Task approved' },
  'task.flow.reject': { ar: 'رفض المهمة', en: 'Task rejected' },
  'task.flow.schedule': { ar: 'تحديد الموعد والمسؤول', en: 'Schedule and assignee set' },
  'task.flow.receive': { ar: 'استلام المهمة', en: 'Task received' },
  'task.flow.start': { ar: 'بدء التنفيذ', en: 'Work started' },
  'task.flow.hold': { ar: 'تعليق المهمة', en: 'Task put on hold' },
  'task.flow.resume': { ar: 'استئناف التنفيذ', en: 'Work resumed' },
  'task.flow.submit': { ar: 'إرسال الإنجاز للمراجعة', en: 'Submitted for review' },
  'task.flow.accept': { ar: 'اعتماد الإنجاز وإغلاق المهمة', en: 'Completion approved and task closed' },
  'task.flow.return': { ar: 'إعادة المهمة للتنفيذ', en: 'Returned for rework' },
  'task.flow.cancel': { ar: 'إلغاء المهمة', en: 'Task cancelled' },
  'task.flow.reopen': { ar: 'إعادة فتح المهمة نفسها', en: 'Same task reopened' },
  'task.flow.rate': { ar: 'تقييم الإنجاز', en: 'Completion rated' },
  'task.flow.comment': { ar: 'تعليق', en: 'Comment' },
  'task.check_done': { ar: 'إنجاز مهمة فرعية', en: 'Subtask completed' },
  'task.check_undone': { ar: 'إعادة مهمة فرعية للتنفيذ', en: 'Subtask marked incomplete' },
  'task.check_added': { ar: 'إضافة مهام فرعية', en: 'Subtasks added' },
  'task.check_removed': { ar: 'حذف مهمة فرعية', en: 'Subtask removed' },
  'task.reminder': { ar: 'إرسال تذكير للمسؤول', en: 'Reminder sent to assignee' },
};

export function taskEventLabel(type: string, locale: 'ar' | 'en'): string {
  const row = TASK_EVENT_LABEL[type];
  if (!row) return type;
  return locale === 'ar' ? row.ar : row.en;
}
