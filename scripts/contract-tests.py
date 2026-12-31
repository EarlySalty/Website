#!/usr/bin/env python3
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parent
RED_EXIT = 101


class Outcome:
    def __init__(self) -> None:
        self.passed = 0
        self.skipped = 0
        self.failed: list[str] = []

    def pytest_runtest_logreport(self, report: pytest.TestReport) -> None:
        if report.failed:
            self.failed.append(report.nodeid)
        elif report.skipped:
            self.skipped += 1
        elif report.when == "call":
            self.passed += 1

    def pytest_collectreport(self, report: pytest.CollectReport) -> None:
        if report.failed:
            self.failed.append(report.nodeid)


def main() -> int:
    files = sorted({*SCRIPTS.glob("test-*.py"), *SCRIPTS.glob("test_*.py")})
    outcome = Outcome()
    options = ["-q", "--import-mode=importlib", "-p", "no:cacheprovider", f"--rootdir={SCRIPTS.parent}"]
    code = pytest.main([*options, *map(str, files)], plugins=[outcome])
    failed = sorted({nodeid.replace(" ", "_") for nodeid in outcome.failed})
    for nodeid in failed:
        print(f"test {nodeid} ... FAILED")
    red = code != pytest.ExitCode.OK
    verdict = "FAILED" if red else "ok"
    print(f"test result: {verdict}. {outcome.passed} passed; {len(failed)} failed; {outcome.skipped} ignored")
    return RED_EXIT if red else 0


if __name__ == "__main__":
    sys.exit(main())
