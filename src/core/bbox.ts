/**
 * @author Yi Shen(https://github.com/pissang)
 */

import * as vec2 from './vector';
import * as curve from './curve';

const mathMin = Math.min;
const mathMax = Math.max;
const mathSin = Math.sin;
const mathCos = Math.cos;
const mathAtan2 = Math.atan2;
const mathAbs = Math.abs;
const PI = Math.PI;
const PI2 = PI * 2;

const start = vec2.create();
const end = vec2.create();
const extremity = vec2.create();

/**
 * 从顶点数组中计算出最小包围盒，写入`min`和`max`中
 */
export function fromPoints(points: ArrayLike<number>[], min: vec2.VectorArray, max: vec2.VectorArray) {
    if (points.length === 0) {
        return;
    }
    let p = points[0];
    let left = p[0];
    let right = p[0];
    let top = p[1];
    let bottom = p[1];

    for (let i = 1; i < points.length; i++) {
        p = points[i];
        left = mathMin(left, p[0]);
        right = mathMax(right, p[0]);
        top = mathMin(top, p[1]);
        bottom = mathMax(bottom, p[1]);
    }

    min[0] = left;
    min[1] = top;
    max[0] = right;
    max[1] = bottom;
}

export function fromLine(
    x0: number, y0: number, x1: number, y1: number,
    min: vec2.VectorArray, max: vec2.VectorArray
) {
    min[0] = mathMin(x0, x1);
    min[1] = mathMin(y0, y1);
    max[0] = mathMax(x0, x1);
    max[1] = mathMax(y0, y1);
}

const xDim: number[] = [];
const yDim: number[] = [];
/**
 * 从三阶贝塞尔曲线(p0, p1, p2, p3)中计算出最小包围盒，写入`min`和`max`中
 */
export function fromCubic(
    x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number,
    min: vec2.VectorArray, max: vec2.VectorArray
) {
    const cubicExtrema = curve.cubicExtrema;
    const cubicAt = curve.cubicAt;
    let n = cubicExtrema(x0, x1, x2, x3, xDim);
    min[0] = Infinity;
    min[1] = Infinity;
    max[0] = -Infinity;
    max[1] = -Infinity;

    for (let i = 0; i < n; i++) {
        const x = cubicAt(x0, x1, x2, x3, xDim[i]);
        min[0] = mathMin(x, min[0]);
        max[0] = mathMax(x, max[0]);
    }
    n = cubicExtrema(y0, y1, y2, y3, yDim);
    for (let i = 0; i < n; i++) {
        const y = cubicAt(y0, y1, y2, y3, yDim[i]);
        min[1] = mathMin(y, min[1]);
        max[1] = mathMax(y, max[1]);
    }

    min[0] = mathMin(x0, min[0]);
    max[0] = mathMax(x0, max[0]);
    min[0] = mathMin(x3, min[0]);
    max[0] = mathMax(x3, max[0]);

    min[1] = mathMin(y0, min[1]);
    max[1] = mathMax(y0, max[1]);
    min[1] = mathMin(y3, min[1]);
    max[1] = mathMax(y3, max[1]);
}

/**
 * 从二阶贝塞尔曲线(p0, p1, p2)中计算出最小包围盒，写入`min`和`max`中
 */
export function fromQuadratic(
    x0: number, y0: number, x1: number, y1: number, x2: number, y2: number,
    min: vec2.VectorArray, max: vec2.VectorArray
) {
    const quadraticExtremum = curve.quadraticExtremum;
    const quadraticAt = curve.quadraticAt;
    // Find extremities, where derivative in x dim or y dim is zero
    const tx =
        mathMax(
            mathMin(quadraticExtremum(x0, x1, x2), 1), 0
        );
    const ty =
        mathMax(
            mathMin(quadraticExtremum(y0, y1, y2), 1), 0
        );

    const x = quadraticAt(x0, x1, x2, tx);
    const y = quadraticAt(y0, y1, y2, ty);

    min[0] = mathMin(x0, x2, x);
    min[1] = mathMin(y0, y2, y);
    max[0] = mathMax(x0, x2, x);
    max[1] = mathMax(y0, y2, y);
}

/**
 * 从圆弧中计算出最小包围盒，写入`min`和`max`中
 *
 * @param psi 椭圆长轴相对 x 轴的倾斜角（弧度），为 0 时退化为轴对齐椭圆
 */
export function fromArc(
    x: number, y: number, rx: number, ry: number, startAngle: number, endAngle: number, anticlockwise: boolean,
    min: vec2.VectorArray, max: vec2.VectorArray, psi?: number
) {
    const vec2Min = vec2.min;
    const vec2Max = vec2.max;

    const diff = Math.abs(startAngle - endAngle);


    if (diff % PI2 < 1e-4 && diff > 1e-4) {
        // Is a circle
        if (psi) {
            // 倾斜椭圆整圆：包围盒由两个半轴在世界坐标轴上的投影决定
            const cosPsi = mathCos(psi);
            const sinPsi = mathSin(psi);
            const halfW = mathAbs(rx * cosPsi) + mathAbs(ry * sinPsi);
            const halfH = mathAbs(rx * sinPsi) + mathAbs(ry * cosPsi);
            min[0] = x - halfW;
            min[1] = y - halfH;
            max[0] = x + halfW;
            max[1] = y + halfH;
            return;
        }
        min[0] = x - rx;
        min[1] = y - ry;
        max[0] = x + rx;
        max[1] = y + ry;
        return;
    }

    if (psi) {
        // 倾斜椭圆弧：在椭圆局部坐标系下求极值参数，再经 R(psi) 变换到世界坐标。
        // 世界坐标 P(t) = center + R(psi) * (rx cos t, ry sin t)，即
        //   x(t) = x + A cos t + B sin t,  A = rx cos psi, B = -ry sin psi
        //   y(t) = y + C cos t + D sin t,  C = rx sin psi, D =  ry cos psi
        const cosPsi = mathCos(psi);
        const sinPsi = mathSin(psi);
        const A = rx * cosPsi;
        const B = -ry * sinPsi;
        const C = rx * sinPsi;
        const D = ry * cosPsi;

        const rotatedPoint = (t: number) => {
            const cosT = mathCos(t);
            const sinT = mathSin(t);
            extremity[0] = x + A * cosT + B * sinT;
            extremity[1] = y + C * cosT + D * sinT;
        };
        const includePoint = () => {
            min[0] = mathMin(min[0], extremity[0]);
            min[1] = mathMin(min[1], extremity[1]);
            max[0] = mathMax(max[0], extremity[0]);
            max[1] = mathMax(max[1], extremity[1]);
        };

        rotatedPoint(startAngle);
        includePoint();
        rotatedPoint(endAngle);
        includePoint();

        // x(t) 取极值时 tan t = B / A；y(t) 取极值时 tan t = D / C
        const candidateAngles: number[] = [];
        if (isFinite(B) && isFinite(A)) {
            const tx = mathAtan2(B, A);
            candidateAngles.push(tx, tx + PI);
        }
        if (isFinite(D) && isFinite(C)) {
            const ty = mathAtan2(D, C);
            candidateAngles.push(ty, ty + PI);
        }

        // 把候选参数归一到与弧相同的角度遍历区间内再判断归属
        let rangeStart = startAngle;
        let rangeEnd = endAngle;
        if (anticlockwise) {
            rangeStart = endAngle;
            rangeEnd = startAngle;
        }
        if (rangeStart > rangeEnd) {
            rangeEnd += PI2;
        }
        for (let k = 0; k < candidateAngles.length; k++) {
            let t = candidateAngles[k];
            while (t < rangeStart) {
                t += PI2;
            }
            if (t <= rangeEnd) {
                rotatedPoint(t);
                includePoint();
            }
        }
        return;
    }

    start[0] = mathCos(startAngle) * rx + x;
    start[1] = mathSin(startAngle) * ry + y;

    end[0] = mathCos(endAngle) * rx + x;
    end[1] = mathSin(endAngle) * ry + y;

    vec2Min(min, start, end);
    vec2Max(max, start, end);

    // Thresh to [0, Math.PI * 2]
    startAngle = startAngle % (PI2);
    if (startAngle < 0) {
        startAngle = startAngle + PI2;
    }
    endAngle = endAngle % (PI2);
    if (endAngle < 0) {
        endAngle = endAngle + PI2;
    }

    if (startAngle > endAngle && !anticlockwise) {
        endAngle += PI2;
    }
    else if (startAngle < endAngle && anticlockwise) {
        startAngle += PI2;
    }
    if (anticlockwise) {
        const tmp = endAngle;
        endAngle = startAngle;
        startAngle = tmp;
    }

    // const number = 0;
    // const step = (anticlockwise ? -Math.PI : Math.PI) / 2;
    for (let angle = 0; angle < endAngle; angle += Math.PI / 2) {
        if (angle > startAngle) {
            extremity[0] = mathCos(angle) * rx + x;
            extremity[1] = mathSin(angle) * ry + y;

            vec2Min(min, extremity, min);
            vec2Max(max, extremity, max);
        }
    }
}
