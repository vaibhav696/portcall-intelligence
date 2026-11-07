from datetime import UTC, datetime, timedelta

from pyais.encode import encode_dict

from portcall.domain.eta import Fix, predict_eta
from portcall.domain.geo import destination, haversine_nm
from portcall.domain.planning import BerthSpec, Window, earliest_slot, recommend, risk_level
from portcall.ingest.sources import decode_sentences

T0 = datetime(2026, 11, 4, 4, 0, tzinfo=UTC)
PILOT = (24.60, 56.72)


def test_destination_round_trip():
    lat, lon = destination(*PILOT, 100, 50)
    assert abs(haversine_nm(*PILOT, lat, lon) - 50) < 0.01


def track(dist_nm: float, sog: float, n: int = 7) -> list[Fix]:
    """Fixes every 10 minutes for a vessel closing on the pilot point at constant speed."""
    out = []
    for i in range(n):
        d = dist_nm + sog * (n - 1 - i) * 10 / 60
        lat, lon = destination(*PILOT, 100, d)
        out.append(Fix(T0 + timedelta(minutes=10 * i), lat, lon, sog))
    return out


def test_eta_matches_distance_over_speed():
    fixes = track(dist_nm=24, sog=12)
    res = predict_eta(fixes, *PILOT)
    assert res and not res.arrived
    assert abs((res.eta - (fixes[-1].ts + timedelta(hours=2))).total_seconds()) < 60


def test_confidence_widens_with_distance():
    near, far = predict_eta(track(10, 12), *PILOT), predict_eta(track(100, 12), *PILOT)
    assert near.confidence_min < far.confidence_min


def test_arrived_inside_one_mile_or_at_anchor():
    assert predict_eta(track(0.5, 6), *PILOT).arrived
    lat, lon = destination(*PILOT, 100, 20)
    assert predict_eta([Fix(T0, lat, lon, 0.0, nav_status=1)], *PILOT).arrived


def test_no_prediction_when_stopped_at_sea():
    lat, lon = destination(*PILOT, 100, 30)
    assert predict_eta([Fix(T0, lat, lon, 0.1)], *PILOT) is None


def test_earliest_slot_skips_busy_windows():
    w = [Window(1, "B1", T0, T0 + timedelta(hours=6)), Window(2, "B1", T0 + timedelta(hours=7), T0 + timedelta(hours=9))]
    # a 2 h job asked for at T0+1h cannot fit before T0+9h
    assert earliest_slot(w, "B1", T0 + timedelta(hours=1), timedelta(hours=2)) == T0 + timedelta(hours=9)
    # a 1 h job fits in the gap
    assert earliest_slot(w, "B1", T0 + timedelta(hours=1), timedelta(hours=1)) == T0 + timedelta(hours=6)
    assert earliest_slot(w, "B2", T0, timedelta(hours=2)) == T0


def test_risk_levels():
    assert risk_level(0, 0, 120) == "low"
    assert risk_level(70, 0, 120) == "medium"
    assert risk_level(0, 45, 120) == "medium"
    assert risk_level(-130, 0, 120) == "high"
    assert risk_level(0, 180, 120) == "high"


def test_recommend_prefers_free_berth_and_skips_unfit_ones():
    berths = [
        BerthSpec("B1", 300, 14, ("container",)),
        BerthSpec("B3", 260, 12.5, ("container",)),
        BerthSpec("B4", 200, 11, ("container",)),  # too short
    ]
    windows = [Window(9, "B1", T0 - timedelta(hours=10), T0 + timedelta(hours=6))]
    opts = recommend(call_id=1, eta_pilot=T0, planned_berth="B1", ops=timedelta(hours=6), berths=berths,
                     windows=windows, loa_m=222, draught_m=11.5, cargo_type="container", marine_checked=True)
    keys = [o.key for o in opts]
    assert keys[0] == "berth:B3" and opts[0].recommended and opts[0].wait_min == 0
    assert "berth:B4" not in keys
    assert "window" in keys  # long hold for B1 offers an adjusted arrival window
    assert "Pilot and tug availability" in opts[0].checks


def test_pyais_round_trip():
    sentences = encode_dict({"type": 1, "mmsi": 461000101, "status": 0, "speed": 12.4, "lat": 24.65, "lon": 56.71,
                             "course": 150.0, "heading": 150}, talker_id="AI", sentence_type="VDM")
    pos = decode_sentences(sentences)
    assert pos["mmsi"] == 461000101 and abs(pos["lat"] - 24.65) < 1e-4 and pos["sog_kn"] == 12.4


def test_static_messages_are_not_positions():
    sentences = encode_dict({"type": 5, "mmsi": 461000101, "shipname": "SAMPLE"}, talker_id="AI", sentence_type="VDM")
    assert decode_sentences(sentences) is None
