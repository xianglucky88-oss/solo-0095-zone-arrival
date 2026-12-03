export function estimate(points, index) {
    const point = points[index];
    if (index === 0 || index === points.length - 1)
        return point.lag;
    const l = Math.abs(points[index - 1].score), c = Math.abs(point.score), r = Math.abs(points[index + 1].score), curvature = l - 2 * c + r;
    if (curvature >= -1e-9)
        return point.lag;
    return point.lag + Math.max(-.5, Math.min(.5, (l - r) / (2 * curvature)));
}
