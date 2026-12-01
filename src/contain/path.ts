import PathProxy from '../core/PathProxy';
import * as line from './line';
import * as cubic from './cubic';
import * as quadratic from './quadratic';
import * as arc from './arc';
import * as curve from '../core/curve';
import windingLine from './windingLine';

const CMD = PathProxy.CMD;
const PI2 = Math.PI * 2;

const EPSILON = 1e-4;

function isAroundEqual(a: number, b: number) {
    return Math.abs(a - b) < EPSILON;
}

function normalizeRadian(angle: number) {
    let r = angle % PI2;
    if (r < 0) {
        r += PI2;
    }
    return r;
}

/**
 * 倾斜椭圆弧（椭圆自身带倾斜角 psi）填充区域的包含判断。
 *
 * 椭圆弧 + 闭合弦围成的是椭圆「弓形」。查询点先经椭圆局部坐标系的逆变换
 * （逆旋转 + 按半轴归一）映射到单位圆盘，随后：
 *   1. 落在单位圆盘外，直接判定不在区域内；
 *   2. 落在闭合弦上（长度比例容差内），判定在区域内；
 *   3. 落在弧按 sweep 方向扫过的扇形角区间外，判定不在区域内；
 *   4. 再用点相对闭合弦的位置，区分弓形（弧凸起一侧，保留）与扇形里被弦切去
 *      的圆心侧三角形（排除）。
 *
 * @param cx, cy 椭圆中心（世界坐标）
 * @param rx, ry 椭圆横/竖半轴
 * @param psi 椭圆长轴相对 x 轴的倾斜角（弧度）
 * @param t0 弧起始参数角
 * @param span 扫掠幅度（恒为非负）
 * @param anticlockwise 弧是否逆时针遍历
 * @param x, y 查询点（世界坐标）
 */
function containRotatedEllipseArc(
    cx: number, cy: number, rx: number, ry: number, psi: number,
    t0: number, span: number, anticlockwise: boolean,
    x: number, y: number
): boolean {
    // 逆旋转 + 按半轴归一，映射到单位圆盘局部坐标
    const dx = x - cx;
    const dy = y - cy;
    const cosPsi = Math.cos(psi);
    const sinPsi = Math.sin(psi);
    const lx = cosPsi * dx + sinPsi * dy;
    const ly = -sinPsi * dx + cosPsi * dy;
    const ux = lx / rx;
    const uy = ly / ry;

    // 单位圆盘外
    if (ux * ux + uy * uy > 1 + 1e-9) {
        return false;
    }

    const worldPoint = (t: number): [number, number] => {
        const ex = rx * Math.cos(t);
        const ey = ry * Math.sin(t);
        return [
            cx + cosPsi * ex - sinPsi * ey,
            cy + sinPsi * ex + cosPsi * ey
        ];
    };
    const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

    // 弧的终点参数与弧中点（凸起顶点）参数由 sweep 方向决定。
    // 存储约定：anticlockwise=false（SVG sweep=1）时弧沿参数递增方向扫
    // [t0, t0+span]；anticlockwise=true 时沿递减方向扫 [t0-span, t0]。
    const endT = anticlockwise ? t0 - span : t0 + span;
    const bulgeT = anticlockwise ? t0 - span / 2 : t0 + span / 2;
    const p0 = worldPoint(t0);
    const p1 = worldPoint(endT);
    const bulge = worldPoint(bulgeT);

    const chordX = p1[0] - p0[0];
    const chordY = p1[1] - p0[1];
    const chordLen = Math.hypot(chordX, chordY);
    const pointSide = cross(chordX, chordY, x - p0[0], y - p0[1]);

    // 落在闭合弦上的点属于区域。放在扇形判断之前，避免边界处角度归一的数值抖动。
    if (Math.abs(pointSide) <= 1e-6 * Math.max(1, chordLen)) {
        return true;
    }

    // 弧按 sweep 方向扫过的扇形角区间
    if (span < PI2 - 1e-4) {
        const pointAngle = normalizeRadian(Math.atan2(uy, ux));
        const inSector = anticlockwise
            ? normalizeRadian(t0 - pointAngle) <= span + 1e-9
            : normalizeRadian(pointAngle - t0) <= span + 1e-9;
        if (!inSector) {
            return false;
        }
    }

    // 只保留弦的弧凸起一侧（圆心侧的三角形被弦切去）
    const bulgeSide = cross(chordX, chordY, bulge[0] - p0[0], bulge[1] - p0[1]);
    return Math.sign(bulgeSide) === Math.sign(pointSide);
}

// 临时数组
const roots = [-1, -1, -1];
const extrema = [-1, -1];

function swapExtrema() {
    const tmp = extrema[0];
    extrema[0] = extrema[1];
    extrema[1] = tmp;
}

function windingCubic(
    x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number,
    x: number, y: number
): number {
    // Quick reject
    if (
        (y > y0 && y > y1 && y > y2 && y > y3)
        || (y < y0 && y < y1 && y < y2 && y < y3)
    ) {
        return 0;
    }
    const nRoots = curve.cubicRootAt(y0, y1, y2, y3, y, roots);
    if (nRoots === 0) {
        return 0;
    }
    else {
        let w = 0;
        let nExtrema = -1;
        let y0_;
        let y1_;
        for (let i = 0; i < nRoots; i++) {
            let t = roots[i];

            // Avoid winding error when intersection point is the connect point of two line of polygon
            let unit = (t === 0 || t === 1) ? 0.5 : 1;

            let x_ = curve.cubicAt(x0, x1, x2, x3, t);
            if (x_ < x) { // Quick reject
                continue;
            }
            if (nExtrema < 0) {
                nExtrema = curve.cubicExtrema(y0, y1, y2, y3, extrema);
                if (extrema[1] < extrema[0] && nExtrema > 1) {
                    swapExtrema();
                }
                y0_ = curve.cubicAt(y0, y1, y2, y3, extrema[0]);
                if (nExtrema > 1) {
                    y1_ = curve.cubicAt(y0, y1, y2, y3, extrema[1]);
                }
            }
            if (nExtrema === 2) {
                // 分成三段单调函数
                if (t < extrema[0]) {
                    w += y0_ < y0 ? unit : -unit;
                }
                else if (t < extrema[1]) {
                    w += y1_ < y0_ ? unit : -unit;
                }
                else {
                    w += y3 < y1_ ? unit : -unit;
                }
            }
            else {
                // 分成两段单调函数
                if (t < extrema[0]) {
                    w += y0_ < y0 ? unit : -unit;
                }
                else {
                    w += y3 < y0_ ? unit : -unit;
                }
            }
        }
        return w;
    }
}

function windingQuadratic(
    x0: number, y0: number, x1: number, y1: number, x2: number, y2: number,
    x: number, y: number
): number {
    // Quick reject
    if (
        (y > y0 && y > y1 && y > y2)
        || (y < y0 && y < y1 && y < y2)
    ) {
        return 0;
    }
    const nRoots = curve.quadraticRootAt(y0, y1, y2, y, roots);
    if (nRoots === 0) {
        return 0;
    }
    else {
        const t = curve.quadraticExtremum(y0, y1, y2);
        if (t >= 0 && t <= 1) {
            let w = 0;
            let y_ = curve.quadraticAt(y0, y1, y2, t);
            for (let i = 0; i < nRoots; i++) {
                // Remove one endpoint.
                let unit = (roots[i] === 0 || roots[i] === 1) ? 0.5 : 1;

                let x_ = curve.quadraticAt(x0, x1, x2, roots[i]);
                if (x_ < x) {   // Quick reject
                    continue;
                }
                if (roots[i] < t) {
                    w += y_ < y0 ? unit : -unit;
                }
                else {
                    w += y2 < y_ ? unit : -unit;
                }
            }
            return w;
        }
        else {
            // Remove one endpoint.
            const unit = (roots[0] === 0 || roots[0] === 1) ? 0.5 : 1;

            const x_ = curve.quadraticAt(x0, x1, x2, roots[0]);
            if (x_ < x) {   // Quick reject
                return 0;
            }
            return y2 < y0 ? unit : -unit;
        }
    }
}
// startAngle, endAngle has been normalized by normalizeArcAngles
function windingArc(
    cx: number, cy: number, r: number, startAngle: number, endAngle: number, anticlockwise: boolean,
    x: number, y: number
) {
    y -= cy;
    if (y > r || y < -r) {
        return 0;
    }
    const tmp = Math.sqrt(r * r - y * y);
    roots[0] = -tmp;
    roots[1] = tmp;

    const dTheta = Math.abs(startAngle - endAngle);
    if (dTheta < 1e-4) {
        return 0;
    }
    if (dTheta >= PI2 - 1e-4) {
        // Is a circle
        startAngle = 0;
        endAngle = PI2;
        const dir = anticlockwise ? 1 : -1;
        if (x >= roots[0] + cx && x <= roots[1] + cx) {
            return dir;
        }
        else {
            return 0;
        }
    }

    if (startAngle > endAngle) {
        // Swap, make sure startAngle is smaller than endAngle.
        const tmp = startAngle;
        startAngle = endAngle;
        endAngle = tmp;
    }
    // endAngle - startAngle is normalized to 0 - 2*PI.
    // So following will normalize them to 0 - 4*PI
    if (startAngle < 0) {
        startAngle += PI2;
        endAngle += PI2;
    }

    let w = 0;
    for (let i = 0; i < 2; i++) {
        const x_ = roots[i];
        if (x_ + cx > x) {
            let angle = Math.atan2(y, x_);
            let dir = anticlockwise ? 1 : -1;
            if (angle < 0) {
                angle = PI2 + angle;
            }
            if (
                (angle >= startAngle && angle <= endAngle)
                || (angle + PI2 >= startAngle && angle + PI2 <= endAngle)
            ) {
                if (angle > Math.PI / 2 && angle < Math.PI * 1.5) {
                    dir = -dir;
                }
                w += dir;
            }
        }
    }
    return w;
}


function containPath(
    path: PathProxy, lineWidth: number, isStroke: boolean, x: number, y: number
): boolean {
    const data = path.data;
    const len = path.len();
    let w = 0;
    let xi = 0;
    let yi = 0;
    let x0 = 0;
    let y0 = 0;
    let x1;
    let y1;
    // 当前子路径是否由带倾斜角的椭圆弧几何判定完整处理（弧+弦已在其中判定）。
    // 此类子路径不再额外累加闭合弦的绕数，避免重复计入。
    let rotatedArcSubpath = false;

    for (let i = 0; i < len;) {
        const cmd = data[i++];
        const isFirst = i === 1;
        // Begin a new subpath
        if (cmd === CMD.M && i > 1) {
            // Close previous subpath
            if (!isStroke && !rotatedArcSubpath) {
                w += windingLine(xi, yi, x0, y0, x, y);
            }
            rotatedArcSubpath = false;
            // 如果被任何一个 subpath 包含
            // if (w !== 0) {
            //     return true;
            // }
        }

        if (isFirst) {
            // 如果第一个命令是 L, C, Q
            // 则 previous point 同绘制命令的第一个 point
            //
            // 第一个命令为 Arc 的情况下会在后面特殊处理
            xi = data[i];
            yi = data[i + 1];

            x0 = xi;
            y0 = yi;
        }

        switch (cmd) {
            case CMD.M:
                // moveTo 命令重新创建一个新的 subpath, 并且更新新的起点
                // 在 closePath 的时候使用
                x0 = data[i++];
                y0 = data[i++];
                xi = x0;
                yi = y0;
                rotatedArcSubpath = false;
                break;
            case CMD.L:
                if (isStroke) {
                    if (line.containStroke(xi, yi, data[i], data[i + 1], lineWidth, x, y)) {
                        return true;
                    }
                }
                else {
                    // NOTE 在第一个命令为 L, C, Q 的时候会计算出 NaN
                    w += windingLine(xi, yi, data[i], data[i + 1], x, y) || 0;
                }
                xi = data[i++];
                yi = data[i++];
                break;
            case CMD.C:
                if (isStroke) {
                    if (cubic.containStroke(xi, yi,
                        data[i++], data[i++], data[i++], data[i++], data[i], data[i + 1],
                        lineWidth, x, y
                    )) {
                        return true;
                    }
                }
                else {
                    w += windingCubic(
                        xi, yi,
                        data[i++], data[i++], data[i++], data[i++], data[i], data[i + 1],
                        x, y
                    ) || 0;
                }
                xi = data[i++];
                yi = data[i++];
                break;
            case CMD.Q:
                if (isStroke) {
                    if (quadratic.containStroke(xi, yi,
                        data[i++], data[i++], data[i], data[i + 1],
                        lineWidth, x, y
                    )) {
                        return true;
                    }
                }
                else {
                    w += windingQuadratic(
                        xi, yi,
                        data[i++], data[i++], data[i], data[i + 1],
                        x, y
                    ) || 0;
                }
                xi = data[i++];
                yi = data[i++];
                break;
            case CMD.A:
                // TODO Arc 判断的开销比较大
                const cx = data[i++];
                const cy = data[i++];
                const rx = data[i++];
                const ry = data[i++];
                const theta = data[i++];
                const dTheta = data[i++];
                const psi = data[i++];
                const anticlockwise = !!(1 - data[i++]);
                const cosPsi = Math.cos(psi);
                const sinPsi = Math.sin(psi);
                // 椭圆弧端点（考虑椭圆自身的倾斜角 psi）
                const ellipsePoint = (angle: number) => {
                    const lx = Math.cos(angle) * rx;
                    const ly = Math.sin(angle) * ry;
                    return [
                        cx + cosPsi * lx - sinPsi * ly,
                        cy + sinPsi * lx + cosPsi * ly
                    ] as [number, number];
                };
                const startPoint = ellipsePoint(theta);
                x1 = startPoint[0];
                y1 = startPoint[1];
                // 不是直接使用 arc 命令
                if (!isFirst) {
                    w += windingLine(xi, yi, x1, y1, x, y);
                }
                else {
                    // 第一个命令起点还未定义
                    x0 = x1;
                    y0 = y1;
                }
                if (isStroke) {
                    // zr 使用scale来模拟椭圆, 这里也对x做一定的缩放（描边路径暂不处理椭圆倾斜）
                    const _x = (x - cx) * ry / rx + cx;
                    if (arc.containStroke(
                        cx, cy, ry, theta, theta + dTheta, anticlockwise,
                        lineWidth, _x, y
                    )) {
                        return true;
                    }
                }
                else if (psi) {
                    // 带倾斜角的椭圆弧：用几何弓形判定，直接决定点是否落在填充区域内。
                    // 该判定已包含闭合弦，标记本子路径跳过后续的闭合弦绕数。
                    rotatedArcSubpath = true;
                    if (containRotatedEllipseArc(
                        cx, cy, rx, ry, psi, theta, dTheta, anticlockwise, x, y
                    )) {
                        return true;
                    }
                }
                else {
                    // 不倾斜：沿用既有的圆/椭圆绕数判定
                    // zr 使用scale来模拟椭圆, 这里也对x做一定的缩放
                    const _x = (x - cx) * ry / rx + cx;
                    w += windingArc(
                        cx, cy, ry, theta, theta + dTheta, anticlockwise,
                        _x, y
                    );
                }
                const endPoint = ellipsePoint(theta + dTheta);
                xi = endPoint[0];
                yi = endPoint[1];
                break;
            case CMD.R:
                x0 = xi = data[i++];
                y0 = yi = data[i++];
                const width = data[i++];
                const height = data[i++];
                x1 = x0 + width;
                y1 = y0 + height;
                if (isStroke) {
                    if (line.containStroke(x0, y0, x1, y0, lineWidth, x, y)
                        || line.containStroke(x1, y0, x1, y1, lineWidth, x, y)
                        || line.containStroke(x1, y1, x0, y1, lineWidth, x, y)
                        || line.containStroke(x0, y1, x0, y0, lineWidth, x, y)
                    ) {
                        return true;
                    }
                }
                else {
                    // FIXME Clockwise ?
                    w += windingLine(x1, y0, x1, y1, x, y);
                    w += windingLine(x0, y1, x0, y0, x, y);
                }
                break;
            case CMD.Z:
                if (isStroke) {
                    if (line.containStroke(
                        xi, yi, x0, y0, lineWidth, x, y
                    )) {
                        return true;
                    }
                }
                else {
                    // Close a subpath
                    // 倾斜椭圆弧子路径的闭合弦已在几何判定中处理，不再重复计入
                    if (!rotatedArcSubpath) {
                        w += windingLine(xi, yi, x0, y0, x, y);
                    }
                    // 如果被任何一个 subpath 包含
                    // FIXME subpaths may overlap
                    // if (w !== 0) {
                    //     return true;
                    // }
                }
                xi = x0;
                yi = y0;
                rotatedArcSubpath = false;
                break;
        }
    }
    if (!isStroke && !isAroundEqual(yi, y0) && !rotatedArcSubpath) {
        w += windingLine(xi, yi, x0, y0, x, y) || 0;
    }
    return w !== 0;
}

export function contain(pathProxy: PathProxy, x: number, y: number): boolean {
    return containPath(pathProxy, 0, false, x, y);
}

export function containStroke(pathProxy: PathProxy, lineWidth: number, x: number, y: number): boolean {
    return containPath(pathProxy, lineWidth, true, x, y);
}