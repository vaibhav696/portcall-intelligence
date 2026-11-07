import math

EARTH_NM = 3440.065

# searoute's network is coarse and adds large detours near the coast (a 115 nm
# approach came back as 181 nm in testing), so it is only used for ocean legs.
# Coastal approaches use the great circle until per-port approach routes exist.
SEAROUTE_MIN_NM = 300.0


def haversine_nm(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_NM * math.asin(math.sqrt(a))


def destination(lat: float, lon: float, bearing_deg: float, dist_nm: float) -> tuple[float, float]:
    """Point reached from (lat, lon) after dist_nm on an initial bearing."""
    d = dist_nm / EARTH_NM
    b = math.radians(bearing_deg)
    p1, l1 = math.radians(lat), math.radians(lon)
    p2 = math.asin(math.sin(p1) * math.cos(d) + math.cos(p1) * math.sin(d) * math.cos(b))
    l2 = l1 + math.atan2(math.sin(b) * math.sin(d) * math.cos(p1), math.cos(d) - math.sin(p1) * math.sin(p2))
    return math.degrees(p2), (math.degrees(l2) + 540) % 360 - 180


def sea_distance_nm(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance over water. Uses searoute for long legs, great circle for the approach."""
    direct = haversine_nm(lat1, lon1, lat2, lon2)
    if direct < SEAROUTE_MIN_NM:
        return direct
    try:
        import searoute

        route = searoute.searoute([lon1, lat1], [lon2, lat2], units="naut")
        return max(direct, float(route["properties"]["length"]))
    except Exception:
        return direct * 1.1
