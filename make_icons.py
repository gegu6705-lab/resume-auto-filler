"""生成扩展图标：纯标准库实现 PNG 编码，不依赖 Pillow。
图标语义：一份表单文档 + 右下角打勾 = 自动填写。
"""
import zlib, struct, os, math

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'icons')


def chunk(t, d):
    return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)


def write_png(path, w, h, rows):
    raw = b''.join(b'\x00' + bytes(v for px in row for v in px) for row in rows)
    data = (b'\x89PNG\r\n\x1a\n'
            + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9))
            + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(data)


def rounded_rect(x, y, w, h, r):
    """圆角矩形的带符号距离场（<0 在内部）。原点在左上角。"""
    dx = abs(x - w / 2) - (w / 2 - r)
    dy = abs(y - h / 2) - (h / 2 - r)
    outside = math.hypot(max(dx, 0.0), max(dy, 0.0))
    inside = min(max(dx, dy), 0.0)
    return outside + inside - r


def seg_dist(px, py, ax, ay, bx, by):
    vx, vy = bx - ax, by - ay
    wx, wy = px - ax, py - ay
    L = vx * vx + vy * vy
    t = 0.0 if L == 0 else max(0.0, min(1.0, (wx * vx + wy * vy) / L))
    return math.hypot(px - (ax + t * vx), py - (ay + t * vy))


def lerp(c1, c2, t):
    return tuple(int(round(a + (b - a) * t)) for a, b in zip(c1, c2))


BLUE = (37, 99, 235)
PURPLE = (124, 58, 237)
WHITE = (255, 255, 255)
GREEN = (22, 163, 74)
LINE = (203, 213, 225)


def render(size, ss=3):
    """在 size*ss 的超采样网格上绘制，再下采样，边缘更平滑"""
    N = size * ss
    acc = [[[0, 0, 0, 0] for _ in range(N)] for _ in range(N)]

    # 图层 1：背景圆角渐变方块
    DOC_X, DOC_Y, DOC_W, DOC_H = 0.19, 0.15, 0.51, 0.63
    BADGE_CX, BADGE_CY, BADGE_R = 0.705, 0.705, 0.155

    for j in range(N):
        for i in range(N):
            x = (i + 0.5) / N
            y = (j + 0.5) / N

            bg_d = rounded_rect(x, y, 1.0, 1.0, 0.22)
            if bg_d > 0:
                continue
            bg = lerp(BLUE, PURPLE, (x + y) / 2)
            alpha = 255 if bg_d < -0.008 else int(255 * max(0.0, min(1.0, -bg_d / 0.008)))
            acc[j][i] = [bg[0], bg[1], bg[2], alpha]

    # 图层 2：白色文档 + 内部文字线
    for j in range(N):
        for i in range(N):
            x = (i + 0.5) / N
            y = (j + 0.5) / N
            if acc[j][i][3] == 0:
                continue
            if rounded_rect(x - DOC_X, y - DOC_Y, DOC_W, DOC_H, 0.045) < 0:
                acc[j][i] = [255, 255, 255, 255]
                for ly in (0.28, 0.40, 0.52):
                    if abs(y - ly) < 0.018 and 0.27 < x < 0.60:
                        acc[j][i] = [LINE[0], LINE[1], LINE[2], 255]

    # 图层 3：绿色徽章 + 白色对勾（画在文档之上，整体可见）
    for j in range(N):
        for i in range(N):
            x = (i + 0.5) / N
            y = (j + 0.5) / N
            if acc[j][i][3] == 0:
                continue
            if math.hypot(x - BADGE_CX, y - BADGE_CY) < BADGE_R:
                acc[j][i] = [GREEN[0], GREEN[1], GREEN[2], 255]
                dchk = min(
                    seg_dist(x, y, 0.628, 0.712, 0.678, 0.762),
                    seg_dist(x, y, 0.678, 0.762, 0.778, 0.638),
                )
                if dchk < 0.030:
                    acc[j][i] = [255, 255, 255, 255]

    # 下采样
    rows = []
    for j in range(size):
        row = []
        for i in range(size):
            sr = sg = sb = sa = 0
            for dj in range(ss):
                for di in range(ss):
                    p = acc[j * ss + dj][i * ss + di]
                    sr += p[0]; sg += p[1]; sb += p[2]; sa += p[3]
            n = ss * ss
            row.append((sr // n, sg // n, sb // n, sa // n))
        rows.append(row)
    return rows


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for s in (16, 32, 48, 128):
        write_png(os.path.join(OUT, f'icon{s}.png'), s, s, render(s))
        print('icon%d.png ok' % s)
