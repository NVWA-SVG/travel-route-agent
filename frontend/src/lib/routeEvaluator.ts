import type {
  ResolvedPOI,
  RouteEvaluation,
  RouteEvaluationCheck,
  RouteMetrics,
  TravelMode,
} from '../types';

export const MODE_LABELS: Record<TravelMode, string> = {
  walking: '步行',
  riding: '骑行',
  transit: '公交地铁',
  driving: '驾车',
  hybrid: '智能混合',
};

interface ModeThresholds {
  idealMinKm: number;
  idealMaxKm: number;
  maxTotalKm: number;
  maxLegKm: number;
  minRecKm: number;
  maxTransitMinutes: number;
}

const THRESHOLDS: Record<TravelMode, ModeThresholds> = {
  walking: {
    idealMinKm: 0.5,
    idealMaxKm: 4.5,
    maxTotalKm: 6.5,
    maxLegKm: 1.8,
    minRecKm: 0,
    maxTransitMinutes: 90,
  },
  riding: {
    idealMinKm: 2.0,
    idealMaxKm: 12.0,
    maxTotalKm: 18.0,
    maxLegKm: 5.0,
    minRecKm: 1.0,
    maxTransitMinutes: 75,
  },
  transit: {
    idealMinKm: 3.5,
    idealMaxKm: 22.0,
    maxTotalKm: 35.0,
    maxLegKm: 12.0,
    minRecKm: 1.5,
    maxTransitMinutes: 120,
  },
  driving: {
    idealMinKm: 4.0,
    idealMaxKm: 45.0,
    maxTotalKm: 80.0,
    maxLegKm: 30.0,
    minRecKm: 2.0,
    maxTransitMinutes: 120,
  },
  hybrid: {
    idealMinKm: 2.0,
    idealMaxKm: 28.0,
    maxTotalKm: 50.0,
    maxLegKm: 15.0,
    minRecKm: 0.8,
    maxTransitMinutes: 120,
  },
};

const PEDESTRIAN_KEYWORDS =
  /步行街|窄巷|小巷|胡同|古巷|台阶|阶梯|半山扶梯|骑楼街|禁行|老街内|巷弄/;

function isPedestrianOnly(stop: ResolvedPOI): boolean {
  if (stop.vehicle_access === 'pedestrian_only') return true;
  if (stop.vehicle_access === 'direct' || stop.vehicle_access === 'nearby_parking') {
    const text = `${stop.area_tag || ''} ${stop.access_note || ''}`;
    return PEDESTRIAN_KEYWORDS.test(text);
  }
  const combined = `${stop.name} ${stop.area_tag || ''} ${stop.highlight_tag} ${stop.tips}`;
  return PEDESTRIAN_KEYWORDS.test(combined);
}

function chooseRecommendedMode(
  totalKm: number,
  maxLegKm: number,
  pedestrianOnlyCount: number,
  stopCount: number,
): TravelMode {
  if (totalKm <= 4.5 && maxLegKm <= 1.8) {
    return 'walking';
  }
  if (pedestrianOnlyCount >= 2 && totalKm <= 6.2 && maxLegKm <= 2.2) {
    return 'walking';
  }
  if (pedestrianOnlyCount >= 1 && maxLegKm > 2.2 && totalKm <= 30.0) {
    return 'hybrid';
  }
  if (totalKm <= 12.0 && maxLegKm <= 4.5 && pedestrianOnlyCount <= 1) {
    return stopCount >= 5 ? 'riding' : 'transit';
  }
  if (pedestrianOnlyCount >= 2 || totalKm <= 25.0) {
    return 'transit';
  }
  return 'driving';
}

export function evaluateRoute(
  mode: TravelMode,
  stops: ResolvedPOI[],
  metrics: RouteMetrics,
): RouteEvaluation | null {
  if (stops.length < 2 && metrics.distanceMeters <= 0) {
    return null;
  }

  const rule = THRESHOLDS[mode];
  const totalKm = metrics.distanceMeters / 1000;
  const totalMins = Math.round(metrics.durationSeconds / 60);
  const maxLeg = metrics.segments.reduce(
    (best, seg) => (seg.distanceMeters > best.distanceMeters ? seg : best),
    metrics.segments[0] || {
      fromId: '',
      toId: '',
      fromName: '',
      toName: '',
      distanceMeters: 0,
      durationSeconds: 0,
      isFallback: false,
    },
  );
  const maxLegKm = maxLeg.distanceMeters / 1000;

  const restrictedStops = stops.filter(isPedestrianOnly);
  const parkingStops = stops.filter((s) => s.vehicle_access === 'nearby_parking');
  const fallbackSegs = metrics.segments.filter((s) => s.isFallback);

  let score = 100;
  const checks: RouteEvaluationCheck[] = [];

  // 1. 通行可达性
  if (mode === 'driving') {
    if (restrictedStops.length > 0) {
      const penalty = Math.min(45, restrictedStops.length * 16);
      score -= penalty;
      checks.push({
        label: '车辆可达性',
        status: restrictedStops.length >= 2 ? 'bad' : 'warn',
        detail: `${restrictedStops.map((s) => s.name).join('、')} 位于步行街/窄巷，开车不可直达门口，需外围停车步行。`,
      });
    } else if (parkingStops.length > 0) {
      score -= 10;
      checks.push({
        label: '车辆可达性',
        status: 'warn',
        detail: `${parkingStops.map((s) => s.name).join('、')} 门前不便临停，需停附近公共车场。`,
      });
    } else {
      checks.push({
        label: '车辆可达性',
        status: 'ok',
        detail: '所选站点均支持驾车直达或周边方便停靠。',
      });
    }
  } else if (mode === 'riding') {
    if (restrictedStops.length >= 2) {
      score -= 22;
      checks.push({
        label: '骑行通行性',
        status: 'warn',
        detail: `${restrictedStops.map((s) => s.name).join('、')} 处于步行区/坡道，需路口锁车步行进入。`,
      });
    } else {
      checks.push({
        label: '骑行通行性',
        status: 'ok',
        detail: '路段适合骑行串联，遇步行街路段可短距推车或锁车。',
      });
    }
  } else {
    checks.push({
      label: '通行可达性',
      status: 'ok',
      detail:
        mode === 'walking'
          ? '步行可无障碍深入所有老城窄巷、骑楼与步行街门店。'
          : mode === 'hybrid'
            ? '短段自动步行进老街、长段自动公交接驳，兼顾灵活性与省力。'
            : '公交地铁可避开老城禁行与停车难题，末尾短距步行即可。',
    });
  }

  // 2. 总距离适宜度
  if (totalKm > rule.maxTotalKm) {
    score -= 32;
    checks.push({
      label: '总距离负荷',
      status: 'bad',
      detail: `全程 ${totalKm.toFixed(1)} km，超出${MODE_LABELS[mode]}推荐上限（${rule.maxTotalKm} km）。`,
    });
  } else if (totalKm > rule.idealMaxKm) {
    score -= 14;
    checks.push({
      label: '总距离负荷',
      status: 'warn',
      detail: `全程 ${totalKm.toFixed(1)} km，略超${MODE_LABELS[mode]}舒适区间（≤${rule.idealMaxKm} km）。`,
    });
  } else if (totalKm < rule.minRecKm) {
    score -= 18;
    checks.push({
      label: '总距离负荷',
      status: 'warn',
      detail: `全程仅 ${totalKm.toFixed(1)} km，短途点位密集，${MODE_LABELS[mode]}不如直接步行省时。`,
    });
  } else {
    checks.push({
      label: '总距离负荷',
      status: 'ok',
      detail: `全程 ${totalKm.toFixed(1)} km，处于${MODE_LABELS[mode]}舒适区间。`,
    });
  }

  // 3. 单段跨度
  if (maxLegKm > rule.maxLegKm) {
    score -= 18;
    checks.push({
      label: '单段跨度',
      status: maxLegKm > rule.maxLegKm * 1.4 ? 'bad' : 'warn',
      detail: `「${maxLeg.fromName} → ${maxLeg.toName}」单段达 ${maxLegKm.toFixed(1)} km，超出单段阈值（${rule.maxLegKm} km）。`,
    });
  } else if (maxLeg.distanceMeters > 0) {
    checks.push({
      label: '单段跨度',
      status: 'ok',
      detail: `最长单段 ${maxLegKm.toFixed(1)} km，各站衔接节奏流畅。`,
    });
  }

  // 4. 交通耗时与定位完整度
  if (totalMins > rule.maxTransitMinutes) {
    score -= 15;
    checks.push({
      label: '路途总耗时',
      status: 'warn',
      detail: `纯路途耗时约 ${totalMins} 分钟，建议精简站点或改用更快方式。`,
    });
  } else if (fallbackSegs.length > 0 && mode !== 'walking') {
    score -= 8;
    checks.push({
      label: '路网匹配度',
      status: 'warn',
      detail: `有 ${fallbackSegs.length} 段未能匹配标准行车/公交路网，已按直线估算显示。`,
    });
  } else {
    checks.push({
      label: '路途总耗时',
      status: 'ok',
      detail: `纯路途耗时约 ${Math.max(1, totalMins)} 分钟，预留充足逛吃时间。`,
    });
  }

  score = Math.max(20, Math.min(100, score));
  const recommendedMode = chooseRecommendedMode(
    totalKm,
    maxLegKm,
    restrictedStops.length,
    stops.length,
  );
  const level: 'good' | 'warn' | 'bad' =
    score >= 80 ? 'good' : score >= 58 ? 'warn' : 'bad';

  let headline = `${MODE_LABELS[mode]}适配 ${score} 分`;
  if (level === 'bad') {
    headline = `不建议${MODE_LABELS[mode]}（${score}分）· 建议改${MODE_LABELS[recommendedMode]}`;
  } else if (level === 'warn' && recommendedMode !== mode) {
    headline = `${MODE_LABELS[mode]}一般（${score}分）· 推荐${MODE_LABELS[recommendedMode]}`;
  }

  return {
    score,
    level,
    headline,
    recommendedMode,
    checks,
    restrictedPois: restrictedStops.map((s) => s.name),
  };
}
