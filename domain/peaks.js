export function localMaxima(points, threshold, floor) {
    return points.map((point, index) => ({ point, index })).filter(({ point, index }) => {
        const value = Math.abs(point.score), left = Math.abs(points[index - 1]?.score ?? 0), right = Math.abs(points[index + 1]?.score ?? 0);
        return value >= threshold && Math.abs(point.gain) >= floor && value > left && value >= right;
    });
}
