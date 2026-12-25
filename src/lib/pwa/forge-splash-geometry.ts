export const DURATION_MS = 1650;
export const HOLD_MS = 140;
export const FADE_MS = 220;
export const FAILSAFE_UNMOUNT_MS = 2350;
export const LAUNCH_ROUTE_REDIRECT_MS = 1680;
export const LAUNCH_ROUTE_FALLBACK_MS = 2200;
export const FORGE_SPLASH_SESSION_KEY = 'ff_forge_boot_v13_1';

export const SPARK_STYLE = 'ripple' as const;
export const SPARK_PEAK_RADIUS = 132;
export const RESTING_DOT_RADIUS = 105;
export const ANVIL_SPLIT_RECOIL = 18;
export const REVEAL_WORDMARK = false;

export const HAMMER_LOCAL_STRIKE_FACE = { x: -260, y: 58 } as const;

export const HAMMER_HEAD_PATH =
  'M -288 -56 L -232 -56 L -224 -44 L -224 48 L -230 58 L -290 58 L -296 48 L -296 -44 Z';

export const ANALYTIC_LEFT_F_PATH =
  'M 188 240 L 240 188 L 738 188 L 634 292 L 292 292 L 292 450 L 352.2 450 A 156 156 0 0 0 352.2 550 L 292 550 L 292 708 L 188 812 Z';

export const ANALYTIC_RIGHT_F_PATH =
  'M 812 760 L 760 812 L 262 812 L 366 708 L 708 708 L 708 550 L 647.8 550 A 156 156 0 0 0 647.8 450 L 708 450 L 708 292 L 812 188 Z';

export type Point2D = readonly [number, number];

export const SOURCE_UPPER_LEFT_ANVIL: readonly Point2D[] = [
  [344, 478],
  [356, 470],
  [595, 470],
  [576, 489],
  [556, 509],
  [536, 529],
  [520, 545],
  [505, 560],
  [492, 573],
  [479, 586],
  [465, 600],
  [450, 615],
  [434, 631],
  [414, 651],
  [392, 673],
  [370, 695],
  [355, 668],
  [412, 588],
  [340, 534],
  [248, 488],
];

export const TARGET_LEFT_F: readonly Point2D[] = [
  [188, 240],
  [240, 188],
  [738, 188],
  [634, 292],
  [292, 292],
  [292, 450],
  [352.2, 450],
  [347.6, 466.7],
  [344.9, 483.3],
  [344, 500],
  [344.9, 516.7],
  [347.6, 533.3],
  [352.2, 550],
  [292, 550],
  [292, 708],
  [188, 812],
  [188, 665],
  [188, 530],
  [188, 410],
  [188, 315],
];

export const SOURCE_LOWER_RIGHT_ANVIL: readonly Point2D[] = [
  [645, 695],
  [500, 682],
  [370, 695],
  [392, 673],
  [414, 651],
  [434, 631],
  [450, 615],
  [465, 600],
  [479, 586],
  [492, 573],
  [505, 560],
  [520, 545],
  [536, 529],
  [556, 509],
  [576, 489],
  [595, 470],
  [748, 470],
  [748, 514],
  [588, 568],
  [645, 665],
];

export const TARGET_RIGHT_F: readonly Point2D[] = [
  [812, 760],
  [760, 812],
  [262, 812],
  [366, 708],
  [708, 708],
  [708, 550],
  [647.8, 550],
  [652.4, 533.3],
  [655.1, 516.7],
  [656, 500],
  [655.1, 483.3],
  [652.4, 466.7],
  [647.8, 450],
  [708, 450],
  [708, 292],
  [812, 188],
  [812, 335],
  [812, 470],
  [812, 590],
  [812, 685],
];

export interface HammerPose {
  gx: number;
  gy: number;
  deg: number;
  opacity: number;
  sweepArcOpacity: number;
  anvilTranslateY: number;
  anvilScaleY: number;
  strikeFaceWorldX: number;
  strikeFaceWorldY: number;
  y_striking_face: number;
  visible: boolean;
}

export interface AnvilMorphFrame {
  upperLeftVertices: readonly Point2D[];
  lowerRightVertices: readonly Point2D[];
  leftPath: string;
  rightPath: string;
  fractureOpacity: number;
  morphProgress: number;
  showSeamStroke: boolean;
  useAnalyticPaths: boolean;
  recoilMagnitudePx: number;
  kickAxisOffsetPx: number;
}

export interface SparkState {
  visible: boolean;
  cx: number;
  cy: number;
  radius: number;
  coreRadius: number;
  coreOpacity: number;
  rippleRadius: number;
  rippleStrokeWidth: number;
  rippleOpacity: number;
}

const ANVIL_FACE_Y = 470;
const SPARK_START_RADIUS = 18;

function clamp(value: number, min: number, max: number): number {
  if (value <= min) return min;
  if (value >= max) return max;
  return value;
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function lerp(start: number, end: number, u: number): number {
  return start + (end - start) * u;
}

function easeOutCubic(u: number): number {
  const c = clamp01(u);
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function easeInOutCubic(u: number): number {
  const c = clamp01(u);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function formatCoord(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

export function verticesToPolygonPoints(vertices: readonly Point2D[]): string {
  return vertices.map(([x, y]) => `${formatCoord(x)},${formatCoord(y)}`).join(' ');
}

export function verticesToPathD(vertices: readonly Point2D[]): string {
  if (vertices.length === 0) return '';
  return `M ${vertices.map(([x, y]) => `${formatCoord(x)} ${formatCoord(y)}`).join(' L ')} Z`;
}

export function computeHammerPose(t: number): HammerPose {
  const clampedT = clamp01(t);

  let gx = 795;
  let gy = 325;
  let deg = 42;
  let opacity = 0;
  let sweepArcOpacity = 0;
  let anvilTranslateY = 0;
  let anvilScaleY = 1;

  if (clampedT < 0.24) {
    const u = easeOutCubic(clampedT / 0.24);
    gx = lerp(748, 735, u);
    gy = lerp(342, 312, u);
    deg = lerp(34, 58, u);
    opacity = lerp(0.85, 1, clamp01(clampedT / 0.07));
  } else if (clampedT < 0.36) {
    const u = Math.pow((clampedT - 0.24) / 0.12, 2.8);
    gx = lerp(735, 760, u);
    gy = lerp(312, 412, u);
    deg = lerp(58, 0, u);
    opacity = 1;
    if (clampedT >= 0.26) {
      sweepArcOpacity = 0.1 * Math.sin(Math.PI * ((clampedT - 0.26) / 0.1));
    }
  } else if (clampedT < 0.395) {
    const u = (clampedT - 0.36) / 0.035;
    const pulse = Math.sin(Math.PI * u);
    gx = 760;
    gy = 412;
    deg = 0;
    opacity = 1;
    anvilTranslateY = 7 * pulse;
    anvilScaleY = 1 - 0.032 * pulse;
  } else if (clampedT < 0.54) {
    const u = 1 - Math.pow(1 - (clampedT - 0.395) / 0.145, 2.4);
    gx = lerp(760, 795, u);
    gy = lerp(412, 325, u);
    deg = lerp(0, 42, u);
    opacity = clampedT <= 0.44 ? 1 : clamp01(1 - (clampedT - 0.44) / 0.1);
  }

  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const strikeFaceWorldX =
    gx + (HAMMER_LOCAL_STRIKE_FACE.x * cos - HAMMER_LOCAL_STRIKE_FACE.y * sin);
  let strikeFaceWorldY =
    gy + (HAMMER_LOCAL_STRIKE_FACE.x * sin + HAMMER_LOCAL_STRIKE_FACE.y * cos);

  if (strikeFaceWorldY > ANVIL_FACE_Y) {
    gy -= strikeFaceWorldY - ANVIL_FACE_Y;
    strikeFaceWorldY = ANVIL_FACE_Y;
  }

  return {
    gx,
    gy,
    deg,
    opacity,
    sweepArcOpacity,
    anvilTranslateY,
    anvilScaleY,
    strikeFaceWorldX,
    strikeFaceWorldY,
    y_striking_face: strikeFaceWorldY,
    visible: opacity > 0,
  };
}

export function computeAnvilMorphFrame(t: number): AnvilMorphFrame {
  const clampedT = clamp01(t);
  const fractureOpacity =
    clampedT >= 0.36 && clampedT <= 0.48
      ? 0.9 * (1 - clamp01((clampedT - 0.36) / 0.12))
      : 0;

  if (clampedT < 0.4) {
    return {
      upperLeftVertices: SOURCE_UPPER_LEFT_ANVIL,
      lowerRightVertices: SOURCE_LOWER_RIGHT_ANVIL,
      leftPath: verticesToPathD(SOURCE_UPPER_LEFT_ANVIL),
      rightPath: verticesToPathD(SOURCE_LOWER_RIGHT_ANVIL),
      fractureOpacity,
      morphProgress: 0,
      showSeamStroke: true,
      useAnalyticPaths: false,
      recoilMagnitudePx: 0,
      kickAxisOffsetPx: 0,
    };
  }

  if (clampedT < 0.42) {
    return {
      upperLeftVertices: SOURCE_UPPER_LEFT_ANVIL,
      lowerRightVertices: SOURCE_LOWER_RIGHT_ANVIL,
      leftPath: verticesToPathD(SOURCE_UPPER_LEFT_ANVIL),
      rightPath: verticesToPathD(SOURCE_LOWER_RIGHT_ANVIL),
      fractureOpacity,
      morphProgress: 0,
      showSeamStroke: false,
      useAnalyticPaths: false,
      recoilMagnitudePx: 0,
      kickAxisOffsetPx: 0,
    };
  }

  if (clampedT < 0.78) {
    const u = (clampedT - 0.42) / 0.36;
    const m = easeInOutCubic(u);
    const recoilMagnitudePx = ANVIL_SPLIT_RECOIL * Math.sin(Math.PI * Math.pow(u, 0.78));
    const kickAxisOffsetPx = recoilMagnitudePx * Math.SQRT1_2;

    const upperLeftVertices: Point2D[] = SOURCE_UPPER_LEFT_ANVIL.map(([ax, ay], i) => {
      const [px, py] = TARGET_LEFT_F[i];
      return [lerp(ax, px, m) - kickAxisOffsetPx, lerp(ay, py, m) - kickAxisOffsetPx];
    });

    const lowerRightVertices: Point2D[] = SOURCE_LOWER_RIGHT_ANVIL.map(([bx, by], i) => {
      const [qx, qy] = TARGET_RIGHT_F[i];
      return [lerp(bx, qx, m) + kickAxisOffsetPx, lerp(by, qy, m) + kickAxisOffsetPx];
    });

    return {
      upperLeftVertices,
      lowerRightVertices,
      leftPath: verticesToPathD(upperLeftVertices),
      rightPath: verticesToPathD(lowerRightVertices),
      fractureOpacity,
      morphProgress: m,
      showSeamStroke: false,
      useAnalyticPaths: false,
      recoilMagnitudePx,
      kickAxisOffsetPx,
    };
  }

  return {
    upperLeftVertices: TARGET_LEFT_F,
    lowerRightVertices: TARGET_RIGHT_F,
    leftPath: ANALYTIC_LEFT_F_PATH,
    rightPath: ANALYTIC_RIGHT_F_PATH,
    fractureOpacity,
    morphProgress: 1,
    showSeamStroke: false,
    useAnalyticPaths: true,
    recoilMagnitudePx: 0,
    kickAxisOffsetPx: 0,
  };
}

export function computeSparkState(t: number): SparkState {
  const clampedT = clamp01(t);

  if (clampedT < 0.36) {
    return {
      visible: false,
      cx: 500,
      cy: ANVIL_FACE_Y,
      radius: 0,
      coreRadius: 0,
      coreOpacity: 0,
      rippleRadius: 95,
      rippleStrokeWidth: 2.5,
      rippleOpacity: 0,
    };
  }

  const cy = ANVIL_FACE_Y + 30 * easeOutCubic(clamp01((clampedT - 0.36) / 0.26));

  let radius = RESTING_DOT_RADIUS;
  if (clampedT <= 0.45) {
    radius =
      SPARK_START_RADIUS +
      (SPARK_PEAK_RADIUS - SPARK_START_RADIUS) * easeOutCubic((clampedT - 0.36) / 0.09);
  } else if (clampedT <= 0.68) {
    radius =
      SPARK_PEAK_RADIUS +
      (RESTING_DOT_RADIUS - SPARK_PEAK_RADIUS) * easeInOutCubic((clampedT - 0.45) / 0.23);
  }

  const coreRadius = 0.46 * radius;
  const coreOpacity = clampedT <= 0.54 ? 0.75 * (1 - (clampedT - 0.36) / 0.18) : 0;

  let rippleRadius = clampedT < 0.365 ? 95 : 190;
  let rippleStrokeWidth = clampedT < 0.365 ? 2.5 : 1;
  let rippleOpacity = 0;

  if (clampedT >= 0.365 && clampedT <= 0.58) {
    const ru = (clampedT - 0.365) / 0.215;
    rippleRadius = 95 + 95 * easeOutCubic(ru);
    rippleStrokeWidth = 2.5 - 1.5 * ru;
    rippleOpacity = 0.55 * (1 - ru);
  }

  return {
    visible: true,
    cx: 500,
    cy,
    radius,
    coreRadius,
    coreOpacity,
    rippleRadius,
    rippleStrokeWidth,
    rippleOpacity,
  };
}

export interface ForgeSplashFrameSnapshot {
  hammer: HammerPose;
  morph: AnvilMorphFrame;
  spark: SparkState;
  upperPolygonPoints: string;
  lowerPolygonPoints: string;
}

const initialMorph = computeAnvilMorphFrame(0);

export const INITIAL_FRAME_0_POSE: ForgeSplashFrameSnapshot = {
  hammer: computeHammerPose(0),
  morph: initialMorph,
  spark: computeSparkState(0),
  upperPolygonPoints: verticesToPolygonPoints(initialMorph.upperLeftVertices),
  lowerPolygonPoints: verticesToPolygonPoints(initialMorph.lowerRightVertices),
};

export interface ShouldPlayForgeSplashInput {
  search?: string;
  pathname?: string;
  isStandalone?: boolean;
  isWebDriver?: boolean;
  prefersReducedMotion?: boolean;
  sessionSeen?: boolean;
}

export function shouldPlayForgeSplash(input: ShouldPlayForgeSplashInput): boolean {
  const rawSearch = typeof input.search === 'string' ? input.search : '';
  const queryString = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  const params = new URLSearchParams(queryString);
  const splashFlag = params.get('splash');

  if (splashFlag === '1') {
    return true;
  }
  if (splashFlag === '0') {
    return false;
  }

  const pathname = typeof input.pathname === 'string' ? input.pathname : '/';
  if (
    pathname === '/auth' ||
    pathname.startsWith('/auth/') ||
    pathname === '/api' ||
    pathname.startsWith('/api/')
  ) {
    return false;
  }

  if (input.prefersReducedMotion === true) {
    return false;
  }

  if (input.isWebDriver === true) {
    return false;
  }

  if (pathname === '/launch' || pathname.startsWith('/launch/')) {
    return true;
  }

  return !Boolean(input.sessionSeen);
}
