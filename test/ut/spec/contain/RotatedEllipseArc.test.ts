import {path} from '../zrender';

// 倾斜椭圆弧（SVG A 命令带 x-axis-rotation）的对位框与点选回归测试。
// 这三者——红墨（渲染）、对位框（boundingRect）、点选（contain）——必须共用
// 同一份椭圆倾斜角，保证父级变换下拉时始终对齐到同一块形状。
describe('Rotated ellipse arc', function () {

    // 侧幕第二幕：起笔 (20,50)，收笔 (100,50)，横半径 40、竖半径 16、倾斜 40 度，纯填充。
    const rotatedD = 'M20 50 A40 16 40 0 1 100 50 Z';
    // 旁边不倾斜的一道，参数相同，倾斜 0。
    const flatD = 'M20 50 A40 16 0 0 1 100 50 Z';

    it('tilted arch bounding rect matches the rotated ink', function () {
        const el = path.createFromString(rotatedD, {});
        const rect = el.getBoundingRect();

        // 倾斜椭圆弧的真实轴对齐包围盒（含 psi 投影后的极值）
        expect(rect.x).toBeCloseTo(2.46, 1);
        expect(rect.y).toBeCloseTo(-0.71, 1);
        expect(rect.width).toBeCloseTo(97.54, 1);
        expect(rect.height).toBeCloseTo(50.71, 1);
    });

    it('tilted arch hit test follows the red ink, not the old box', function () {
        const el = path.createFromString(rotatedD, {});

        // (60,20) 落在纯红的拱内，旧实现因忽略 psi 而点选落空
        expect(el.contain(60, 20)).toBe(true);
        // (80,24) 在拱外的白幕上，旧实现却误判点中
        expect(el.contain(80, 24)).toBe(false);
        // 弦下方的白幕不命中
        expect(el.contain(60, 55)).toBe(false);
        // 拱与弦之间的区域命中
        expect(el.contain(60, 45)).toBe(true);
    });

    it('parent horizontal scale keeps ink, box and hit test consistent', function () {
        const el = path.createFromString(rotatedD, {});
        const rect = el.getBoundingRect();

        // 父级横拉 2 倍、竖不动：对位框只对 x/width 乘 2，高度随红墨保持不变的前提
        // 是局部框已经按倾斜椭圆算对。这里验证缩放后框与局部点选（世界坐标除 2）一致。
        const scaledX = rect.x * 2;
        const scaledWidth = rect.width * 2;
        expect(scaledX).toBeCloseTo(4.92, 1);
        expect(scaledWidth).toBeCloseTo(195.08, 1);
        // 世界点 (120,20) 经父级逆变换映射到局部 (60,20)，应命中红墨
        expect(el.contain(120 / 2, 20)).toBe(true);
    });

    it('non-tilted arch keeps its original numbers and hit test', function () {
        const el = path.createFromString(flatD, {});
        const rect = el.getBoundingRect();

        expect(rect.x).toBe(20);
        expect(rect.y).toBe(34);
        expect(rect.width).toBe(80);
        expect(rect.height).toBeCloseTo(16, 5);

        expect(el.contain(60, 42)).toBe(true);
        expect(el.contain(60, 55)).toBe(false);

        // 横拉 2 倍后的框：x 40、宽 160，y/高不变
        expect(rect.x * 2).toBe(40);
        expect(rect.width * 2).toBe(160);
    });

    it('handles both sweep directions of a tilted arch', function () {
        const cw = path.createFromString('M20 50 A40 16 40 0 1 100 50 Z', {});
        const ccw = path.createFromString('M20 50 A40 16 40 0 0 100 50 Z', {});

        // 两道拱凸起方向相反，同一点的点选结果互补（一个在拱内则另一个在拱外）
        expect(cw.contain(60, 20)).toBe(true);
        expect(ccw.contain(60, 20)).toBe(false);
        expect(cw.contain(60, 55)).toBe(false);
        expect(ccw.contain(60, 55)).toBe(true);

        // 包围盒随凸起方向不同而不同，但都应是有限且覆盖各自红墨的矩形
        const r1 = cw.getBoundingRect();
        const r2 = ccw.getBoundingRect();
        expect(Number.isFinite(r1.x + r1.y + r1.width + r1.height)).toBe(true);
        expect(Number.isFinite(r2.x + r2.y + r2.width + r2.height)).toBe(true);
        expect(r1.y).not.toBeCloseTo(r2.y, 1);
    });
});
