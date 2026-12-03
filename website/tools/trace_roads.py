"""Trace each one-mile segment along the real road, using the locations of the crashes on it.

Crash points sit on the actual pavement, so the middle of the crash points along a segment
follows the road even where it curves or runs diagonally (Classen Blvd, Flood Ave). Segments with
too few crashes keep a straight line between their two grid roads.
"""
import math
import statistics

FT_PER_DEG_LAT = 364000
FT_PER_DEG_LON = FT_PER_DEG_LAT * math.cos(math.radians(35.22))
BINS = 12             # each bin is about 440 feet of road
MIN_POINTS_PER_BIN = 3
DIAGONAL_R2 = 0.8     # a road is drawn slanted only when its points clearly line up on a slant
MAX_OFFSET_FT = 450   # ignore crash points this far from the road's overall line (mislocated)


def trace_segment(north_south, low, high, station_lat, station_lon, crash_points):
    """Return the segment as a list of (lat, lon) points.

    north_south: True if the road runs north-south (then `low`/`high` are latitudes),
                 False if east-west (then `low`/`high` are longitudes).
    crash_points: list of (lat, lon) for the crashes matched to this segment.
    """
    if north_south:
        along = [lat for lat, lon in crash_points]
        cross = [lon for lat, lon in crash_points]
        cross_ft, default_cross = FT_PER_DEG_LON, station_lon
    else:
        along = [lon for lat, lon in crash_points]
        cross = [lat for lat, lon in crash_points]
        cross_ft, default_cross = FT_PER_DEG_LAT, station_lat

    pairs = [(a, c) for a, c in zip(along, cross) if low <= a <= high]
    # The road's overall line (it may run diagonally, like Classen Blvd). Fit it twice: the second
    # fit ignores the points the first one shows are far off the road.
    for _ in range(2):
        if len(pairs) < 5:
            break
        slope, intercept, _r2 = fit_line(pairs)
        pairs = [(a, c) for a, c in pairs if abs(c - (intercept + slope * a)) * cross_ft <= MAX_OFFSET_FT * 2.5] if _ == 0 else \
                [(a, c) for a, c in pairs if abs(c - (intercept + slope * a)) * cross_ft <= MAX_OFFSET_FT]

    # middle of the crash points in each stretch of road
    width = (high - low) / BINS
    centers, values = [], []
    for i in range(BINS):
        lo, hi = low + i * width, low + (i + 1) * width
        in_bin = [c for a, c in pairs if lo <= a < hi]
        if len(in_bin) >= MIN_POINTS_PER_BIN:
            centers.append((lo + hi) / 2)
            values.append(statistics.median(in_bin))

    if len(values) < 3:                          # not enough crashes for a shape
        if len(pairs) >= 5:                      # enough crashes to place the line, maybe on a diagonal
            slope, intercept, r2 = fit_line(pairs)
            if len(pairs) >= 15 and r2 >= DIAGONAL_R2:
                path = [(low, intercept + slope * low), (high, intercept + slope * high)]
            else:                                # scattered points: keep the road straight
                c = statistics.median(v for _, v in pairs)
                path = [(low, c), (high, c)]
        else:
            path = [(low, default_cross), (high, default_cross)]
    else:
        # smooth with a 3-point running median so single odd bins do not zig-zag
        smooth = [statistics.median(values[max(0, i - 1):i + 2]) for i in range(len(values))]
        # ends: continue the road's direction from the nearest traced point to the grid road
        slope, intercept, r2 = fit_line(list(zip(centers, smooth)))
        if r2 < DIAGONAL_R2:                     # not clearly diagonal: run straight to the grid roads
            slope = 0.0
        # extend the slope only across short gaps; a long gap has no crashes to show where the road goes
        start_slope = slope if centers[0] - low <= 2.5 * width else 0.0
        end_slope = slope if high - centers[-1] <= 2.5 * width else 0.0
        start = smooth[0] + start_slope * (low - centers[0])
        end = smooth[-1] + end_slope * (high - centers[-1])
        path = [(low, start)] + list(zip(centers, smooth)) + [(high, end)]

    if north_south:
        return [(round(a, 6), round(c, 6)) for a, c in path]
    return [(round(c, 6), round(a, 6)) for a, c in path]


def fit_line(pairs):
    """Least-squares line cross = intercept + slope * along, and how well it fits (r squared)."""
    n = len(pairs)
    mean_a = sum(a for a, _ in pairs) / n
    mean_c = sum(c for _, c in pairs) / n
    var_a = sum((a - mean_a) ** 2 for a, _ in pairs)
    var_c = sum((c - mean_c) ** 2 for _, c in pairs)
    if var_a == 0 or var_c == 0:
        return 0.0, mean_c, 0.0
    cov = sum((a - mean_a) * (c - mean_c) for a, c in pairs)
    slope = cov / var_a
    return slope, mean_c - slope * mean_a, cov * cov / (var_a * var_c)
