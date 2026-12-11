import type { SaturationDomePoint } from '../types/simulation';

/**
 * R134a (1,1,1,2-四氟乙烷) 临界点参数（NIST / ASHRAE 标准数据，IIR 基准态：0°C 饱和液 h_f = 200 kJ/kg, s_f = 1.0 kJ/(kg·K)）
 */
export const R134A_CRITICAL_TEMP_C = 101.06;
export const R134A_CRITICAL_PRESSURE_KPA = 4059.28;
export const R134A_CRITICAL_ENTHALPY_KJ_KG = 389.64;

interface SaturationTableRow {
  tempC: number;
  pressureKpa: number;
  hfKjKg: number;
  hgKjKg: number;
  sgKjKgK: number;
}

/**
 * NIST / ASHRAE R134a 饱和物性基准表（-20°C ~ 101.06°C）
 */
const SATURATION_TABLE: readonly SaturationTableRow[] = [
  { tempC: -20, pressureKpa: 132.73, hfKjKg: 173.64, hgKjKg: 386.55, sgKjKgK: 1.7395 },
  { tempC: -15, pressureKpa: 163.94, hfKjKg: 180.19, hgKjKg: 389.60, sgKjKgK: 1.7364 },
  { tempC: -10, pressureKpa: 200.60, hfKjKg: 186.70, hgKjKg: 392.66, sgKjKgK: 1.7334 },
  { tempC: -5, pressureKpa: 243.34, hfKjKg: 193.32, hgKjKg: 395.66, sgKjKgK: 1.7302 },
  { tempC: 0, pressureKpa: 292.80, hfKjKg: 200.00, hgKjKg: 398.60, sgKjKgK: 1.7271 },
  { tempC: 5, pressureKpa: 349.66, hfKjKg: 206.75, hgKjKg: 401.49, sgKjKgK: 1.7244 },
  { tempC: 10, pressureKpa: 414.61, hfKjKg: 213.58, hgKjKg: 404.32, sgKjKgK: 1.7218 },
  { tempC: 15, pressureKpa: 488.37, hfKjKg: 220.49, hgKjKg: 407.07, sgKjKgK: 1.7193 },
  { tempC: 20, pressureKpa: 571.71, hfKjKg: 227.49, hgKjKg: 409.75, sgKjKgK: 1.7170 },
  { tempC: 25, pressureKpa: 665.38, hfKjKg: 234.59, hgKjKg: 412.33, sgKjKgK: 1.7147 },
  { tempC: 30, pressureKpa: 770.20, hfKjKg: 241.79, hgKjKg: 414.82, sgKjKgK: 1.7124 },
  { tempC: 35, pressureKpa: 886.98, hfKjKg: 249.10, hgKjKg: 417.19, sgKjKgK: 1.7100 },
  { tempC: 40, pressureKpa: 1016.61, hfKjKg: 256.54, hgKjKg: 419.43, sgKjKgK: 1.7075 },
  { tempC: 45, pressureKpa: 1159.92, hfKjKg: 264.11, hgKjKg: 421.52, sgKjKgK: 1.7048 },
  { tempC: 50, pressureKpa: 1317.90, hfKjKg: 271.83, hgKjKg: 423.44, sgKjKgK: 1.7017 },
  { tempC: 55, pressureKpa: 1491.52, hfKjKg: 279.72, hgKjKg: 425.15, sgKjKgK: 1.6983 },
  { tempC: 60, pressureKpa: 1681.76, hfKjKg: 287.79, hgKjKg: 426.63, sgKjKgK: 1.6945 },
  { tempC: 65, pressureKpa: 1889.76, hfKjKg: 296.09, hgKjKg: 427.82, sgKjKgK: 1.6901 },
  { tempC: 70, pressureKpa: 2116.82, hfKjKg: 304.64, hgKjKg: 428.65, sgKjKgK: 1.6850 },
  { tempC: 75, pressureKpa: 2364.31, hfKjKg: 313.51, hgKjKg: 429.03, sgKjKgK: 1.6789 },
  { tempC: 80, pressureKpa: 2633.17, hfKjKg: 322.79, hgKjKg: 428.81, sgKjKgK: 1.6716 },
  { tempC: 85, pressureKpa: 2925.81, hfKjKg: 332.65, hgKjKg: 427.76, sgKjKgK: 1.6625 },
  { tempC: 90, pressureKpa: 3244.20, hfKjKg: 343.37, hgKjKg: 425.49, sgKjKgK: 1.6508 },
  { tempC: 95, pressureKpa: 3591.21, hfKjKg: 355.61, hgKjKg: 421.15, sgKjKgK: 1.6345 },
  { tempC: 98, pressureKpa: 3814.60, hfKjKg: 364.61, hgKjKg: 416.52, sgKjKgK: 1.6195 },
  { tempC: 100, pressureKpa: 3972.40, hfKjKg: 373.30, hgKjKg: 410.50, sgKjKgK: 1.6015 },
  {
    tempC: R134A_CRITICAL_TEMP_C,
    pressureKpa: R134A_CRITICAL_PRESSURE_KPA,
    hfKjKg: R134A_CRITICAL_ENTHALPY_KJ_KG,
    hgKjKg: R134A_CRITICAL_ENTHALPY_KJ_KG,
    sgKjKgK: 1.5621,
  },
];

const MIN_TABLE_TEMP_C = SATURATION_TABLE[0].tempC;
const MAX_TABLE_TEMP_C = SATURATION_TABLE[SATURATION_TABLE.length - 1].tempC;
const MIN_TABLE_PRESSURE_KPA = SATURATION_TABLE[0].pressureKpa;
const MAX_TABLE_PRESSURE_KPA = SATURATION_TABLE[SATURATION_TABLE.length - 1].pressureKpa;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * 查找 tempC 所在的区间索引 i，满足 table[i].tempC <= tempC <= table[i+1].tempC
 */
function findTempInterval(tempC: number): number {
  let lo = 0;
  let hi = SATURATION_TABLE.length - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tempC < SATURATION_TABLE[mid].tempC) {
      hi = mid - 1;
    } else if (tempC > SATURATION_TABLE[mid + 1].tempC) {
      lo = mid + 1;
    } else {
      return mid;
    }
  }
  return clamp(lo, 0, SATURATION_TABLE.length - 2);
}

/**
 * 在对数-倒数温度坐标 (1/T -> ln P) 下线性插值，遵循 Clausius-Clapeyron 物理关系，
 * 保证严格单调且区间内误差 < 0.05%。
 */
export function getSaturationPressureKpa(tempC: number): number {
  const tClamped = clamp(tempC, MIN_TABLE_TEMP_C, MAX_TABLE_TEMP_C);
  const idx = findTempInterval(tClamped);
  const a = SATURATION_TABLE[idx];
  const b = SATURATION_TABLE[idx + 1];

  if (tClamped <= a.tempC) return a.pressureKpa;
  if (tClamped >= b.tempC) return b.pressureKpa;

  const invT = 1 / (tClamped + 273.15);
  const invTa = 1 / (a.tempC + 273.15);
  const invTb = 1 / (b.tempC + 273.15);
  const frac = (invT - invTa) / (invTb - invTa);

  const lnP = Math.log(a.pressureKpa) + frac * (Math.log(b.pressureKpa) - Math.log(a.pressureKpa));
  return Math.exp(lnP);
}

/**
 * 由饱和绝对压力 (kPa) 精确反解饱和温度 (°C)，与 getSaturationPressureKpa 互为严格逆函数。
 */
export function getSaturationTempC(pressureKpa: number): number {
  const pClamped = clamp(pressureKpa, MIN_TABLE_PRESSURE_KPA, MAX_TABLE_PRESSURE_KPA);

  let lo = 0;
  let hi = SATURATION_TABLE.length - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pClamped < SATURATION_TABLE[mid].pressureKpa) {
      hi = mid - 1;
    } else if (pClamped > SATURATION_TABLE[mid + 1].pressureKpa) {
      lo = mid + 1;
    } else {
      lo = mid;
      break;
    }
  }

  const idx = clamp(lo, 0, SATURATION_TABLE.length - 2);
  const a = SATURATION_TABLE[idx];
  const b = SATURATION_TABLE[idx + 1];

  if (pClamped <= a.pressureKpa) return a.tempC;
  if (pClamped >= b.pressureKpa) return b.tempC;

  const frac =
    (Math.log(pClamped) - Math.log(a.pressureKpa)) /
    (Math.log(b.pressureKpa) - Math.log(a.pressureKpa));
  const invTa = 1 / (a.tempC + 273.15);
  const invTb = 1 / (b.tempC + 273.15);
  const invT = invTa + frac * (invTb - invTa);

  return 1 / invT - 273.15;
}

/**
 * 获取 R134a 在指定饱和温度下的饱和液比焓 (hf) 与饱和气比焓 (hg) [kJ/kg]
 */
export function getSaturationEnthalpy(tempC: number): { hfKjKg: number; hgKjKg: number } {
  const tClamped = clamp(tempC, MIN_TABLE_TEMP_C, MAX_TABLE_TEMP_C);
  const idx = findTempInterval(tClamped);
  const a = SATURATION_TABLE[idx];
  const b = SATURATION_TABLE[idx + 1];

  if (tClamped <= a.tempC) {
    return { hfKjKg: a.hfKjKg, hgKjKg: a.hgKjKg };
  }
  if (tClamped >= b.tempC) {
    return { hfKjKg: b.hfKjKg, hgKjKg: b.hgKjKg };
  }

  // 接近临界点区间 (100°C ~ 101.06°C) 使用平方根缩放以贴合临界拱顶物理形态
  if (b.tempC === R134A_CRITICAL_TEMP_C) {
    const dtTotal = R134A_CRITICAL_TEMP_C - a.tempC;
    const ratio = Math.sqrt(Math.max(0, R134A_CRITICAL_TEMP_C - tClamped) / dtTotal);
    const hfKjKg = R134A_CRITICAL_ENTHALPY_KJ_KG - (R134A_CRITICAL_ENTHALPY_KJ_KG - a.hfKjKg) * ratio;
    const hgKjKg = R134A_CRITICAL_ENTHALPY_KJ_KG + (a.hgKjKg - R134A_CRITICAL_ENTHALPY_KJ_KG) * ratio;
    return { hfKjKg, hgKjKg };
  }

  const frac = (tClamped - a.tempC) / (b.tempC - a.tempC);
  return {
    hfKjKg: a.hfKjKg + frac * (b.hfKjKg - a.hfKjKg),
    hgKjKg: a.hgKjKg + frac * (b.hgKjKg - a.hgKjKg),
  };
}

/**
 * 获取饱和气比熵 s_g [kJ/(kg·K)]（用于等熵压缩计算）
 */
export function getSaturationVaporEntropy(tempC: number): number {
  const tClamped = clamp(tempC, MIN_TABLE_TEMP_C, MAX_TABLE_TEMP_C);
  const idx = findTempInterval(tClamped);
  const a = SATURATION_TABLE[idx];
  const b = SATURATION_TABLE[idx + 1];

  if (tClamped <= a.tempC) return a.sgKjKgK;
  if (tClamped >= b.tempC) return b.sgKjKgK;

  const frac = (tClamped - a.tempC) / (b.tempC - a.tempC);
  return a.sgKjKgK + frac * (b.sgKjKgK - a.sgKjKgK);
}

/**
 * R134a 过热蒸汽定压比热容 c_p,v [kJ/(kg·K)] 经验拟合（适用于 -15°C ~ 70°C 饱和压力区间）
 */
export function getVaporSpecificHeatCp(satTempC: number): number {
  const t = clamp(satTempC, -20, 75);
  return clamp(0.89 + 0.0045 * t + 0.000055 * t * t, 0.82, 1.65);
}

/**
 * 计算过热蒸汽比焓 [kJ/kg]
 */
export function getSuperheatedVaporEnthalpy(satTempC: number, superheatC: number): number {
  const { hgKjKg } = getSaturationEnthalpy(satTempC);
  const sh = Math.max(0, superheatC);
  return hgKjKg + getVaporSpecificHeatCp(satTempC) * sh;
}

/**
 * 计算过冷液体比焓 [kJ/kg]（不可压缩液体比焓近似等于对应温度下的饱和液比焓）
 */
export function getSubcooledLiquidEnthalpy(satTempC: number, subcoolingC: number): number {
  const sc = Math.max(0, subcoolingC);
  return getSaturationEnthalpy(satTempC - sc).hfKjKg;
}

/**
 * 计算从吸气态 (evapTempC + superheatC) 等熵压缩至冷凝压力 (condTempC) 的排气比焓 h_2s [kJ/kg]
 */
export function getIsentropicDischargeEnthalpy(
  evapTempC: number,
  superheatC: number,
  condTempC: number,
): number {
  const h1 = getSuperheatedVaporEnthalpy(evapTempC, superheatC);
  if (condTempC <= evapTempC + 0.01) {
    return h1;
  }

  const cpEvap = getVaporSpecificHeatCp(evapTempC);
  const cpCond = getVaporSpecificHeatCp(condTempC);
  const tEvapK = evapTempC + 273.15;
  const t1K = evapTempC + Math.max(0, superheatC) + 273.15;
  const tCondK = condTempC + 273.15;

  const s1 = getSaturationVaporEntropy(evapTempC) + cpEvap * Math.log(t1K / tEvapK);
  const sgCond = getSaturationVaporEntropy(condTempC);
  const { hgKjKg: hgCond } = getSaturationEnthalpy(condTempC);

  const deltaS = Math.max(0, s1 - sgCond);
  const t2sK = tCondK * Math.exp(deltaS / cpCond);
  const h2s = hgCond + cpCond * (t2sK - tCondK);

  return Math.max(h1, h2s);
}

/**
 * 生成 -15°C 至临界点 (101.06°C) 的饱和拱采样点，供压焓图 (P-h) 平滑绘制
 */
export function getSaturationDomePoints(): SaturationDomePoint[] {
  const temps: number[] = [];
  for (let t = -15; t <= 95; t += 2.5) {
    temps.push(t);
  }
  temps.push(96.5, 98.0, 99.0, 99.8, 100.4, 100.8, R134A_CRITICAL_TEMP_C);

  return temps.map((tempC) => {
    const pressureKpa = getSaturationPressureKpa(tempC);
    const { hfKjKg, hgKjKg } = getSaturationEnthalpy(tempC);
    return {
      tempC,
      pressureKpa,
      hfKjKg,
      hgKjKg,
    };
  });
}
