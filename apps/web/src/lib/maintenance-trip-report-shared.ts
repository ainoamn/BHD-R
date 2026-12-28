import {
  maintenanceDistance,
  movementDate,
  type ActiveMaintenanceTrip,
  type MaintenanceMovement,
  type MaintenancePoint,
} from '@/lib/maintenance-tracking-shared';

export type MaintenanceRouteEstimate = {
  durationSeconds: number;
  distanceMeters: number;
  provider: 'google' | 'osrm';
  trafficAware: boolean;
  calculatedAt: string;
  timing: 'departure' | 'closure';
};

export type MaintenanceTripReportTrip = {
  id: string;
  technicianId: string;
  technicianName: string | null;
  startedAt: string;
  endedAt: string;
  arrived: boolean;
  durationSeconds: number;
  estimate: MaintenanceRouteEstimate | null;
  comparison: 'early' | 'on_time' | 'late' | 'unavailable';
  differenceSeconds: number | null;
  distanceMeters: number;
  averageSpeedKmh: number | null;
  movingSeconds: number;
  stoppedSeconds: number;
  unknownSeconds: number;
  stops: Array<{
    startedAt: string;
    endedAt: string;
    durationSeconds: number;
    latitude: number;
    longitude: number;
  }>;
  interruptions: Array<{
    startedAt: string;
    endedAt: string;
    durationSeconds: number;
  }>;
  closedCount: number;
  hiddenCount: number;
  offlineCount: number;
  resumedCount: number;
  delayedCount: number;
  pointCount: number;
  start: MaintenancePoint | null;
  end: MaintenancePoint | null;
  arrivalDistanceMeters: number | null;
  appointmentDifferenceSeconds: number | null;
};

export type MaintenanceTripReport = {
  id: string;
  requestId: string;
  reference: string;
  subject: string;
  cycle: number;
  technicianId: string | null;
  technicianName: string | null;
  generatedAt: string;
  updatedAt: string;
  closedAt: string;
  scheduledAt: string | null;
  workStartedAt: string | null;
  workSeconds: number | null;
  destination: MaintenancePoint | null;
  destinationAddress: string | null;
  trips: MaintenanceTripReportTrip[];
  summaryAr: string[];
  summaryEn: string[];
};

export type TechnicianTripReports = {
  reports: MaintenanceTripReport[];
  technicians: Array<{ id: string; name: string }>;
  active: ActiveMaintenanceTrip[];
  total: number;
  page: number;
  pageSize: number;
};

export type ReportTripInfo = {
  id: string;
  technicianId: string;
  technicianName: string | null;
  startedAt: string;
  endedAt: string | null;
  cycle?: number;
  estimate?: MaintenanceRouteEstimate | null;
  destination?: MaintenancePoint | null;
  destinationAddress?: string | null;
  scheduledAt?: string | null;
};

export function reportDuration(seconds: number | null | undefined, ar: boolean): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—';
  const value = Math.max(0, Math.round(Math.abs(seconds)));
  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = value % 60;
  const parts: string[] = [];
  if (h) parts.push(ar ? `${h} س` : `${h} h`);
  if (m) parts.push(ar ? `${m} د` : `${m} min`);
  if (s && !h) parts.push(ar ? `${s} ث` : `${s} s`);
  if (!parts.length) return ar ? '0 ث' : '0 s';
  return parts.join(' ');
}

export function reportDistance(meters: number | null | undefined, ar: boolean): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return '—';
  return meters < 1000
    ? `${Math.round(meters)} ${ar ? 'م' : 'm'}`
    : `${(meters / 1000).toFixed(1)} ${ar ? 'كم' : 'km'}`;
}

type Sample = MaintenancePoint & { time: number; accuracy: number | null };

const GAP_SECONDS = 90;
const STOP_SECONDS = 60;

export function analyzeMaintenanceTrip(
  info: ReportTripInfo,
  all: MaintenanceMovement[],
  fallbackEnd: string,
  destination: MaintenancePoint | null,
  scheduledAt: string | null,
): MaintenanceTripReportTrip {
  const entries = all
    .filter((entry) => entry.tripId === info.id)
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const terminal = entries.find(
    (entry) => entry.kind === 'arrived' || entry.kind === 'stopped' || entry.kind === 'ended',
  );
  const endedAt = info.endedAt ?? terminal?.at ?? fallbackEnd;
  const startTime = new Date(info.startedAt).getTime();
  const endTime = Math.max(startTime, new Date(endedAt).getTime());
  const durationSeconds = Math.round((endTime - startTime) / 1000);
  const arrived = terminal?.kind === 'arrived';

  const samples: Sample[] = [];
  for (const entry of entries) {
    if (entry.latitude === null || entry.longitude === null) continue;
    if (entry.lastKnown && entry.kind !== 'started') continue;
    const time = new Date(entry.at).getTime();
    if (time < startTime - 1000 || time > endTime + 1000) continue;
    const sample = {
      latitude: entry.latitude,
      longitude: entry.longitude,
      time,
      accuracy: entry.accuracy,
    };
    const previous = samples[samples.length - 1];
    if (previous) {
      const seconds = Math.max(1, (time - previous.time) / 1000);
      const distance = maintenanceDistance(previous, sample);
      // Ignore impossible GPS jumps.
      if (distance > 1000 && distance / seconds > 70) continue;
    }
    samples.push(sample);
  }

  const interruptions: MaintenanceTripReportTrip['interruptions'] = [];
  const addGap = (from: number, to: number) => {
    if ((to - from) / 1000 >= GAP_SECONDS)
      interruptions.push({
        startedAt: new Date(from).toISOString(),
        endedAt: new Date(to).toISOString(),
        durationSeconds: Math.round((to - from) / 1000),
      });
  };
  if (samples.length) {
    addGap(startTime, samples[0]!.time);
    for (let i = 1; i < samples.length; i++) addGap(samples[i - 1]!.time, samples[i]!.time);
    addGap(samples[samples.length - 1]!.time, endTime);
  } else addGap(startTime, endTime);

  const stops: MaintenanceTripReportTrip['stops'] = [];
  let distanceMeters = 0;
  let anchorIndex = 0;

  const finishStop = (from: number, to: number) => {
    if (to <= from) return;
    const a = samples[from];
    const b = samples[to];
    if (!a || !b) return;
    const seconds = Math.round((b.time - a.time) / 1000);
    if (seconds >= STOP_SECONDS)
      stops.push({
        startedAt: new Date(a.time).toISOString(),
        endedAt: new Date(b.time).toISOString(),
        durationSeconds: seconds,
        latitude: a.latitude,
        longitude: a.longitude,
      });
  };

  let distanceAnchor: Sample | undefined = samples[0];
  for (let i = 1; i < samples.length; i++) {
    const previous = samples[i - 1]!;
    const current = samples[i]!;
    const gap = (current.time - previous.time) / 1000 >= GAP_SECONDS;
    const anchor = samples[anchorIndex]!;
    const radius = Math.max(
      30,
      Math.min(80, Math.max(anchor.accuracy ?? 0, current.accuracy ?? 0) * 0.5),
    );
    if (gap || maintenanceDistance(anchor, current) > radius) {
      finishStop(anchorIndex, i - 1);
      anchorIndex = i;
    }
    if (distanceAnchor) {
      const distance = maintenanceDistance(distanceAnchor, current);
      const noise = Math.max(
        15,
        Math.min(80, Math.max(distanceAnchor.accuracy ?? 0, current.accuracy ?? 0) * 0.5),
      );
      if (distance >= noise) {
        distanceMeters += distance;
        distanceAnchor = current;
      }
    }
  }
  finishStop(anchorIndex, samples.length - 1);

  const stoppedSeconds = Math.min(
    durationSeconds,
    stops.reduce((sum, stop) => sum + stop.durationSeconds, 0),
  );
  const unknownSeconds = Math.min(
    durationSeconds - stoppedSeconds,
    interruptions.reduce((sum, gap) => sum + gap.durationSeconds, 0),
  );
  const movingSeconds = Math.max(0, durationSeconds - stoppedSeconds - unknownSeconds);
  const estimate = info.estimate ?? null;
  let comparison: MaintenanceTripReportTrip['comparison'] = 'unavailable';
  let differenceSeconds: number | null = null;
  if (estimate && arrived) {
    differenceSeconds = Math.round(durationSeconds - estimate.durationSeconds);
    const tolerance = Math.max(120, Math.round(estimate.durationSeconds * 0.1));
    comparison =
      Math.abs(differenceSeconds) <= tolerance
        ? 'on_time'
        : differenceSeconds > 0
          ? 'late'
          : 'early';
  }
  const first = samples[0];
  const last = samples[samples.length - 1];
  const count = (kind: MaintenanceMovement['kind']) =>
    entries.filter((entry) => entry.kind === kind).length;
  return {
    id: info.id,
    technicianId: info.technicianId,
    technicianName: info.technicianName,
    startedAt: info.startedAt,
    endedAt,
    arrived,
    durationSeconds,
    estimate,
    comparison,
    differenceSeconds,
    distanceMeters: Math.round(distanceMeters),
    averageSpeedKmh:
      movingSeconds > 0
        ? Math.round((distanceMeters / 1000 / (movingSeconds / 3600)) * 10) / 10
        : null,
    movingSeconds,
    stoppedSeconds,
    unknownSeconds,
    stops,
    interruptions,
    closedCount: count('closed'),
    hiddenCount: count('hidden'),
    offlineCount: count('offline'),
    resumedCount: count('resumed'),
    delayedCount: entries.filter((entry) => entry.delayed).length,
    pointCount: samples.length,
    start: first ? { latitude: first.latitude, longitude: first.longitude } : null,
    end: last ? { latitude: last.latitude, longitude: last.longitude } : null,
    arrivalDistanceMeters:
      arrived && last && destination ? Math.round(maintenanceDistance(last, destination)) : null,
    appointmentDifferenceSeconds:
      arrived && scheduledAt
        ? Math.round((endTime - new Date(scheduledAt).getTime()) / 1000)
        : null,
  };
}

export function writeMaintenanceTripSummary(
  report: Omit<MaintenanceTripReport, 'summaryAr' | 'summaryEn'>,
  ar: boolean,
): string[] {
  const d = (seconds: number | null | undefined) => reportDuration(seconds, ar);
  const lines: string[] = [];
  if (!report.trips.length) {
    lines.push(
      ar
        ? 'أُغلق البلاغ دون تسجيل رحلة قيادة للفني، لذلك لا تتوفر مقارنة مع وقت الخريطة.'
        : 'The report was closed without a recorded driving trip, so no comparison with map time is available.',
    );
  }
  report.trips.forEach((trip, index) => {
    const name = trip.technicianName || (ar ? 'الفني' : 'The technician');
    const prefix =
      report.trips.length > 1 ? (ar ? `الرحلة ${index + 1}: ` : `Trip ${index + 1}: `) : '';
    lines.push(
      prefix +
        (ar
          ? `بدأ ${name} الرحلة في ${movementDate(trip.startedAt, true)}، ${trip.arrived ? 'وسجّل الوصول' : 'وانتهت الرحلة قبل تسجيل الوصول'} في ${movementDate(trip.endedAt, true)}. المدة الفعلية ${d(trip.durationSeconds)}.`
          : `${name} started the trip at ${movementDate(trip.startedAt, false)} and ${trip.arrived ? 'recorded arrival' : 'ended the trip before recording arrival'} at ${movementDate(trip.endedAt, false)}. Actual duration: ${d(trip.durationSeconds)}.`),
    );
    if (trip.estimate) {
      const source =
        trip.estimate.provider === 'google'
          ? ar
            ? 'خرائط Google مع احتساب حركة المرور'
            : 'Google Maps with traffic'
          : ar
            ? 'خرائط OpenStreetMap دون بيانات حركة المرور المباشرة'
            : 'OpenStreetMap without live traffic data';
      const when =
        trip.estimate.timing === 'departure'
          ? ar
            ? 'عند بدء الرحلة'
            : 'at departure'
          : ar
            ? 'عند إغلاق البلاغ، لعدم حفظ تقدير عند بدء هذه الرحلة'
            : 'when the report was closed, because no estimate was saved at departure';
      let comparison = '';
      if (trip.comparison === 'late')
        comparison = ar
          ? `استغرقت الرحلة وقتاً أطول بمقدار ${d(trip.differenceSeconds)}.`
          : `The trip took ${d(trip.differenceSeconds)} longer.`;
      else if (trip.comparison === 'early')
        comparison = ar
          ? `استغرقت الرحلة وقتاً أقل بمقدار ${d(trip.differenceSeconds)}.`
          : `The trip took ${d(trip.differenceSeconds)} less.`;
      else if (trip.comparison === 'on_time')
        comparison = ar
          ? 'المدة الفعلية مطابقة تقريباً لتقدير الخريطة.'
          : 'The actual duration closely matches the map estimate.';
      else
        comparison = ar
          ? 'لم تُجرَ مقارنة الوصول لأن الرحلة انتهت قبل الوصول.'
          : 'Arrival was not compared because the trip ended before arrival.';
      lines.push(
        ar
          ? `الوقت المتوقع على الخريطة ${d(trip.estimate.durationSeconds)}، حُسب ${when} باستخدام ${source}. ${comparison}`
          : `Map estimate: ${d(trip.estimate.durationSeconds)}, calculated ${when} using ${source}. ${comparison}`,
      );
    } else {
      lines.push(
        ar
          ? 'تعذّرت مقارنة المدة لأن تقدير طريق الخريطة غير متوفر.'
          : 'The duration could not be compared because a map route estimate is unavailable.',
      );
    }
    lines.push(
      ar
        ? `المسافة المسجّلة ${reportDistance(trip.distanceMeters, true)}${trip.estimate ? `، ومسافة طريق الخريطة ${reportDistance(trip.estimate.distanceMeters, true)}` : ''}. وقت الحركة ${d(trip.movingSeconds)}.`
        : `Recorded distance: ${reportDistance(trip.distanceMeters, false)}${trip.estimate ? `; map route distance: ${reportDistance(trip.estimate.distanceMeters, false)}` : ''}. Moving time: ${d(trip.movingSeconds)}.`,
    );
    lines.push(
      ar
        ? `عدد التوقفات لمدة دقيقة أو أكثر: ${trip.stops.length}، ومجموع مدتها ${d(trip.stoppedSeconds)}.`
        : `Stops lasting at least one minute: ${trip.stops.length}, totaling ${d(trip.stoppedSeconds)}.`,
    );
    if (trip.interruptions.length || trip.closedCount || trip.offlineCount) {
      lines.push(
        ar
          ? `أُغلق الموقع ${trip.closedCount} مرة، وسُجّل انقطاع الإنترنت ${trip.offlineCount} مرة. مجموع الفترات التي لم تصل فيها مواقع ${d(trip.unknownSeconds)}، ولم تُحتسب هذه الفترات ضمن التوقفات.`
          : `The site was closed ${trip.closedCount} time(s), and internet loss was recorded ${trip.offlineCount} time(s). Periods without location data totaled ${d(trip.unknownSeconds)} and were not counted as stops.`,
      );
    }
    if (trip.appointmentDifferenceSeconds !== null && report.scheduledAt) {
      const diff = trip.appointmentDifferenceSeconds;
      lines.push(
        Math.abs(diff) < 60
          ? ar
            ? 'وصل الفني في موعد الصيانة المحدد.'
            : 'The technician arrived at the scheduled maintenance time.'
          : ar
            ? `وصل الفني ${diff > 0 ? 'بعد' : 'قبل'} موعد الصيانة المحدد بمقدار ${d(diff)}.`
            : `The technician arrived ${d(diff)} ${diff > 0 ? 'after' : 'before'} the scheduled maintenance time.`,
      );
    }
    if (trip.arrivalDistanceMeters !== null) {
      lines.push(
        ar
          ? `كانت المسافة بين موقع تسجيل الوصول والعقار ${reportDistance(trip.arrivalDistanceMeters, true)}.`
          : `The recorded arrival location was ${reportDistance(trip.arrivalDistanceMeters, false)} from the property.`,
      );
    }
  });
  if (report.workSeconds !== null) {
    lines.push(
      ar
        ? `استغرق تنفيذ الصيانة من تسجيل بدء العمل حتى إغلاق البلاغ ${d(report.workSeconds)}.`
        : `Maintenance took ${d(report.workSeconds)} from the start of work until the report was closed.`,
    );
  }
  return lines;
}
