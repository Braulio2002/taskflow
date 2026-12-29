import pytest

from support.logs import reports
from taskflow_worker.infrastructure.time_zones import find_time_zone


@pytest.mark.parametrize("name", ["America/Lima", "Europe/Madrid", "Asia/Kathmandu"])
def test_a_known_time_zone_is_used(name: str) -> None:
    assert find_time_zone(name).key == name


@pytest.mark.parametrize("name", ["Mars/Olympus", "America", "../../etc/passwd", "/etc/passwd", "Asia/Kathmandu\x00"])
def test_with_an_unknown_time_zone_the_dates_are_in_utc(name: str, caplog: pytest.LogCaptureFixture) -> None:
    zone = find_time_zone(name)

    [report] = reports(caplog, "unknown time zone: the report uses UTC")
    assert (zone.key, report["timeZone"], report["levelname"]) == ("UTC", name, "WARNING")
